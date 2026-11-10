import type { Params } from '../../shared/spec.ts';
import type { HistoryEntry, State } from './types.ts';

/** Ce qui fait qu'un objet est lui-même, échangé quand on traverse un tirage du dé (nouvel objet). */
interface Identity {
  id: string | null;
  rolled: boolean;
  history: HistoryEntry[];
  savedAt: number | null;
}

interface Step {
  /** Nom et fiche de l'autre côté de l'étape (JSON), et le numéro de cet état. */
  key: string;
  at: number;
  /** Étape due à un prompt : son entrée d'historique est marquée « annulée » tant qu'elle est défaite. */
  prompt?: HistoryEntry;
  /** Étape qui change d'objet (dé) : l'identité de l'objet de l'autre côté. */
  object?: Identity;
}

interface Stack {
  /** État de référence : le dernier validé (les retouches en cours s'y comparent). */
  base: string;
  /** Numéro de l'état de référence ; chaque nouvel état en reçoit un. */
  at: number;
  next: number;
  /** Numéro de l'état enregistré dans la bibliothèque (ou de l'objet neuf, pas encore retouché). */
  savedAt: number | null;
  undo: Step[];
  redo: Step[];
}

/** Objet tel qu'il était (comparaison avant / après) ; `prompt` : le prompt qui l'a changé depuis. */
export interface Reference {
  name: string;
  params: Params;
  prompt?: string;
}

export interface UndoOptions {
  /** Affiche un état rétabli dans l'objet `s` (l'onglet affiché), `dirty` = diffère de l'enregistré. */
  apply(s: State, name: string, params: Params, dirty: boolean): void;
  /** Les possibilités d'annuler ou de rétablir, ou les entrées d'historique annulées, ont changé. */
  changed?(): void;
  /** Pause (ms) après laquelle une série de retouches devient une étape. */
  delay?: number;
  /** Nombre d'étapes gardées par objet. */
  limit?: number;
}

const keyOf = (s: State) => JSON.stringify([s.name, s.params]);
const parse = (key: string) => {
  const [name, params] = JSON.parse(key) as [string, Params];
  return { name, params };
};

/**
 * Annuler / rétablir (Ctrl+Z), par objet. Une étape = l'état (nom et fiche) d'avant un changement.
 *
 * - **Sans rien demander à ceux qui modifient l'objet** : tout passe déjà par `markDirty`, qui appelle
 *   `touched`. L'état est comparé au dernier validé après une courte pause (un glissement de curseur ou
 *   un nom tapé = une étape) ; `commit` valide tout de suite (curseur relâché, avant et après un prompt).
 * - **La pile suit l'objet** : elle est rangée sous son tableau `history`, remplacé à chaque changement
 *   d'objet (nouveau, chargement, import, lune ouverte…). Un autre objet a donc une autre pile, et
 *   celle du parent revient quand on referme une lune. Seul le dé garde la pile (`replace`) : Ctrl+Z
 *   rend l'objet d'avant le tirage, tel quel.
 * - **Enregistré ou non** : chaque état a un numéro ; on est « non enregistré » dès que le numéro
 *   courant n'est pas celui de l'état enregistré.
 */
export class Undo {
  private readonly stacks = new WeakMap<HistoryEntry[], Stack>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Objet dont des retouches attendent d'être validées en une étape. */
  private pending: State | null = null;
  /** Pendant qu'on affiche un état rétabli ou une reprise automatique : rien n'est suivi. */
  private muted = false;
  private readonly delay: number;
  private readonly limit: number;

  constructor(private readonly opts: UndoOptions) {
    this.delay = opts.delay ?? 500;
    this.limit = opts.limit ?? 50;
  }

  private stack(s: State): Stack {
    let stack = this.stacks.get(s.history);
    if (!stack) {
      stack = { base: keyOf(s), at: 0, next: 1, savedAt: s.dirty ? null : 0, undo: [], redo: [] };
      this.stacks.set(s.history, stack);
    }
    return stack;
  }

  private push(stack: Stack, step: Step) {
    stack.undo.push(step);
    if (stack.undo.length > this.limit) stack.undo.shift();
    stack.redo.length = 0;
  }

  /** L'objet vient d'être modifié, affiché ou enregistré (appelé par `markDirty`). */
  touched(s: State) {
    if (this.muted) return;
    // Retouches en attente sur un autre objet (autre onglet) : validées avant de suivre celui-ci.
    if (this.pending && this.pending !== s) this.commit(this.pending);
    if (!this.stacks.has(s.history)) {
      this.stack(s);
      this.opts.changed?.();
      return;
    }
    if (!s.dirty) {
      // Enregistré (ou affiché sans retouche) : l'état actuel est celui de la bibliothèque.
      this.commit(s);
      this.stack(s).savedAt = this.stack(s).at;
      return;
    }
    this.pending = s;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.commit(s), this.delay);
  }

  /**
   * Valide les retouches en cours en une étape (rien si l'objet n'a pas changé). `prompt` : l'étape est
   * celle de ce prompt. Renvoie vrai si une étape a été créée.
   */
  commit(s: State, extra: { prompt?: HistoryEntry } = {}): boolean {
    if (this.pending === s) {
      clearTimeout(this.timer);
      this.pending = null;
    }
    const stack = this.stack(s);
    const key = keyOf(s);
    if (key === stack.base) return false;
    this.push(stack, { key: stack.base, at: stack.at, ...extra });
    stack.base = key;
    stack.at = stack.next++;
    this.opts.changed?.();
    return true;
  }

  /**
   * Changement qui n'est pas une retouche de l'utilisateur (reprise automatique d'un original dans une
   * vue) : l'état obtenu devient la référence, sans étape, et ce qui était annulé reste rétablissable.
   */
  untracked(s: State, change: () => void) {
    this.commit(s);
    const stack = this.stack(s);
    this.muted = true;
    try {
      change();
    } finally {
      this.muted = false;
    }
    if (this.stacks.get(s.history) === stack) stack.base = keyOf(s);
    else this.stack(s);
  }

  /**
   * `change` remplace l'objet de `s` par un nouvel objet (dé : nouveau tableau `history`, nouvel
   * identifiant) : la pile passe au nouvel objet, et l'étape garde l'identité de l'ancien. Annuler le
   * rend tel qu'il était (identifiant, historique des prompts, enregistré ou non).
   */
  replace(s: State, change: () => void) {
    this.commit(s);
    const stack = this.stack(s);
    const step: Step = { key: stack.base, at: stack.at, object: { id: s.id, rolled: !!s.rolled, history: s.history, savedAt: stack.savedAt } };
    this.muted = true;
    try {
      change();
    } finally {
      this.muted = false;
    }
    this.stacks.set(s.history, stack);
    this.push(stack, step);
    stack.base = keyOf(s);
    stack.at = stack.next++;
    stack.savedAt = s.dirty ? null : stack.at;
    this.opts.changed?.();
  }

  canUndo(s: State) {
    return !!this.stacks.get(s.history)?.undo.length;
  }

  canRedo(s: State) {
    return !!this.stacks.get(s.history)?.redo.length;
  }

  /** Le prompt de cette entrée d'historique peut être défait (son étape est encore dans la pile). */
  has(s: State, entry: HistoryEntry) {
    return !!this.stacks.get(s.history)?.undo.some((step) => step.prompt === entry);
  }

  /**
   * Annule la dernière étape ; avec `upTo`, toutes les étapes jusqu'à celle de ce prompt comprise
   * (« revenir avant ce prompt »), en une fois. Renvoie vrai si quelque chose a été annulé.
   */
  undo(s: State, upTo?: HistoryEntry): boolean {
    this.commit(s);
    const stack = this.stack(s);
    if (!stack.undo.length || (upTo && !this.has(s, upTo))) return false;
    let rolled: boolean | undefined;
    let step: Step;
    do {
      step = stack.undo.pop()!;
      rolled = this.cross(s, stack, step, stack.redo, true) ?? rolled;
    } while (upTo && step.prompt !== upTo);
    this.show(s, stack, rolled);
    return true;
  }

  /** Rétablit la dernière étape annulée (rien si l'objet a été retouché depuis). */
  redo(s: State): boolean {
    this.commit(s);
    const stack = this.stack(s);
    const step = stack.redo.pop();
    if (!step) return false;
    const rolled = this.cross(s, stack, step, stack.undo, false);
    this.show(s, stack, rolled);
    return true;
  }

  /**
   * Traverse une étape : l'état courant part dans l'autre pile, celui de l'étape devient la référence.
   * Renvoie l'indicateur « tout juste tiré » de l'objet retrouvé si l'étape change d'objet.
   */
  private cross(s: State, stack: Stack, step: Step, other: Step[], undoing: boolean): boolean | undefined {
    const back: Step = { key: stack.base, at: stack.at };
    if (step.prompt) {
      back.prompt = step.prompt;
      if (undoing) step.prompt.undone = true;
      else delete step.prompt.undone;
    }
    if (step.object) {
      back.object = { id: s.id, rolled: !!s.rolled, history: s.history, savedAt: stack.savedAt };
      s.id = step.object.id;
      s.history = step.object.history;
      stack.savedAt = step.object.savedAt;
      this.stacks.set(s.history, stack);
    }
    other.push(back);
    stack.base = step.key;
    stack.at = step.at;
    return step.object?.rolled;
  }

  private show(s: State, stack: Stack, rolled: boolean | undefined) {
    const { name, params } = parse(stack.base);
    this.muted = true;
    try {
      this.opts.apply(s, name, params, stack.at !== stack.savedAt);
    } finally {
      this.muted = false;
    }
    if (rolled !== undefined) s.rolled = rolled;
    // La fiche affichée (revalidée) fait foi pour les retouches suivantes.
    stack.base = keyOf(s);
    this.opts.changed?.();
  }

  /** Étape de référence de la comparaison : voir `reference`. */
  private referenceStep(s: State): Step | null {
    const steps = this.stacks.get(s.history)?.undo ?? [];
    let oldest: Step | null = null;
    for (let i = steps.length - 1; i >= 0; i--) {
      // Au-delà d'un tirage du dé, c'était un autre objet.
      if (steps[i].object) break;
      if (steps[i].prompt) return steps[i];
      oldest = steps[i];
    }
    return oldest;
  }

  /** Il y a un « avant » à montrer (sans valider les retouches en cours : pour l'état d'un bouton). */
  canCompare(s: State) {
    return !!this.referenceStep(s);
  }

  /**
   * L'objet avant le dernier prompt encore appliqué ; sans prompt, avant la plus ancienne retouche
   * connue. Null s'il n'a pas changé.
   */
  reference(s: State): Reference | null {
    this.commit(s);
    const step = this.referenceStep(s);
    return step && { ...parse(step.key), ...(step.prompt ? { prompt: step.prompt.prompt } : {}) };
  }
}
