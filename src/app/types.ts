import type { LibraryItem } from '../../shared/registry.ts';
import type { Params } from '../../shared/spec.ts';
import type { Editor } from '../editors/types.ts';
import type { Viewer } from '../render/viewer.ts';
import type { Undo } from './undo.ts';

export interface HistoryEntry {
  prompt: string;
  result: string;
  error: boolean;
  /** Prompt défait (Ctrl+Z) : grisé, et plus envoyé à l'IA comme contexte. */
  undone?: boolean;
}

/** Objet en cours dans un onglet (un par type). */
export interface State {
  id: string | null;
  name: string;
  params: Params;
  dirty: boolean;
  /** Tout juste tiré au hasard (dé), sans retouche depuis : un nouveau tirage ne demande pas confirmation. */
  rolled?: boolean;
  history: HistoryEntry[];
}

/**
 * Le cœur de l'application (`main.ts`) tel que le voient les modules de `src/app/` : onglet affiché,
 * objet de chaque onglet, et les opérations qui les changent. Chaque module reçoit cet objet et
 * n'appelle que lui (pas les autres modules directement), sauf mention contraire.
 */
export interface App {
  readonly viewer: Viewer;
  readonly editors: Record<string, Editor>;
  /** Objet en cours de chaque onglet ; une entrée peut être remplacée (édition d'un enfant). */
  readonly states: Record<string, State>;
  /** Éditeur de l'onglet affiché. */
  readonly editor: Editor;
  /** Objet de l'onglet affiché. */
  state(): State;
  /** Affiche un objet dans l'onglet courant (fiche validée, réglages, rendu, bibliothèque). */
  setObject(id: string | null, name: string, params: Params, dirty: boolean): void;
  /** Fait tout de suite le calcul du rendu en attente de l'image suivante (avant une capture). */
  flushBake(): void;
  markDirty(on?: boolean): void;
  /** Vrai si l'on peut quitter l'objet affiché (rien à perdre, ou l'utilisateur accepte). */
  confirmDiscard(type?: string): boolean;
  switchEditor(type: string): void;
  /** Affiche un objet lu dans la bibliothèque (historique vidé ; une vue reprend ses originaux). */
  load(item: LibraryItem): void;
  /** Vide l'historique des prompts de l'objet affiché (nouvel objet). */
  resetHistory(): void;
  renderHistory(): void;
  /** Un objet de la bibliothèque a été enregistré (`params`) ou supprimé (`null`). */
  libraryChanged(type: string, id: string, params: Params | null): void;
  refreshLibrary(): Promise<void>;
  /** Enregistre l'objet affiché ; vrai si c'est fait. */
  save(): Promise<boolean>;
  /** Annuler / rétablir (`undo.ts`) : étapes de l'objet `s`, prompts, reprises automatiques. */
  readonly undo: Undo;
}
