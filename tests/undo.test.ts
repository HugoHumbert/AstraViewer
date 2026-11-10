import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Undo } from '../src/app/undo.ts';
import type { HistoryEntry, State } from '../src/app/types.ts';
import type { Params } from '../shared/spec.ts';

// Annuler / rétablir : la pile seule, avec un « setObject » et un « markDirty » réduits à l'essentiel.
let s: State;
let undo: Undo;
let changes = 0;

/** Comme `markDirty` de main.ts. */
function markDirty(on = true) {
  s.dirty = on;
  s.rolled = false;
  undo.touched(s);
}
/** Comme `setObject` de main.ts. */
function setObject(id: string | null, name: string, params: Params, dirty: boolean) {
  s.id = id;
  s.name = name;
  s.params = structuredClone(params);
  markDirty(dirty);
}
/** Retouche d'un curseur, validée tout de suite (curseur relâché). */
function slide(value: number) {
  s.params = { ...s.params, size: value };
  markDirty();
  undo.commit(s);
}
const size = () => s.params.size;

beforeEach(() => {
  vi.useFakeTimers();
  changes = 0;
  undo = new Undo({ apply: (_s, name, params, dirty) => setObject(s.id, name, params, dirty), changed: () => changes++ });
  s = { id: 'p1', name: 'Tata', params: { size: 1 }, dirty: false, history: [] };
  markDirty(false);
});
afterEach(() => vi.useRealTimers());

describe('annuler / rétablir', () => {
  it('annule et rétablit des retouches, dans l’ordre', () => {
    slide(2);
    slide(3);
    expect(undo.canUndo(s)).toBe(true);
    expect(undo.canRedo(s)).toBe(false);
    undo.undo(s);
    expect(size()).toBe(2);
    undo.undo(s);
    expect(size()).toBe(1);
    expect(undo.undo(s)).toBe(false);
    undo.redo(s);
    undo.redo(s);
    expect(size()).toBe(3);
    expect(undo.redo(s)).toBe(false);
    expect(changes).toBeGreaterThan(0);
  });

  it('une série de retouches rapprochées (glissement, nom tapé) = une étape', () => {
    for (const v of [1.1, 1.2, 1.3, 1.4]) {
      s.params = { ...s.params, size: v };
      markDirty();
      vi.advanceTimersByTime(100);
    }
    vi.advanceTimersByTime(600);
    s.name = 'Toto';
    markDirty();
    vi.advanceTimersByTime(600);
    undo.undo(s);
    expect([s.name, size()]).toEqual(['Tata', 1.4]);
    undo.undo(s);
    expect(size()).toBe(1);
    expect(undo.canUndo(s)).toBe(false);
  });

  it('Ctrl+Z valide d’abord les retouches en cours (pas encore une étape)', () => {
    s.params = { ...s.params, size: 5 };
    markDirty();
    undo.undo(s);
    expect(size()).toBe(1);
    undo.redo(s);
    expect(size()).toBe(5);
  });

  it('une nouvelle retouche après une annulation efface ce qui était à rétablir', () => {
    slide(2);
    undo.undo(s);
    slide(7);
    expect(undo.canRedo(s)).toBe(false);
    undo.undo(s);
    expect(size()).toBe(1);
  });

  it('« non enregistré » suit l’état enregistré, dans les deux sens', () => {
    slide(2);
    expect(s.dirty).toBe(true);
    undo.undo(s);
    expect(s.dirty).toBe(false);
    undo.redo(s);
    expect(s.dirty).toBe(true);
    // Enregistré à 2 : revenir à 1 est une différence, revenir à 2 n'en est plus une.
    markDirty(false);
    undo.undo(s);
    expect(s.dirty).toBe(true);
    undo.redo(s);
    expect(s.dirty).toBe(false);
  });

  it('chaque objet a sa pile (clé : son tableau history)', () => {
    slide(2);
    const first = s.history;
    s.history = [];
    setObject(null, 'Autre', { size: 9 }, false);
    expect(undo.canUndo(s)).toBe(false);
    slide(10);
    // Retour au premier objet (lune refermée) : sa pile revient.
    s.history = first;
    setObject('p1', 'Tata', { size: 2 }, true);
    undo.undo(s);
    expect(size()).toBe(1);
  });

  it('au plus 50 étapes', () => {
    for (let i = 2; i < 80; i++) slide(i);
    let n = 0;
    while (undo.undo(s)) n++;
    expect(n).toBe(50);
    expect(size()).toBe(29);
  });
});

describe('prompts', () => {
  /** Un prompt réussi, comme `Prompt.run`. */
  function prompt(text: string, value: number): HistoryEntry {
    undo.commit(s);
    const entry: HistoryEntry = { prompt: text, result: '→', error: false };
    s.history.push(entry);
    setObject(s.id, s.name, { ...s.params, size: value }, true);
    undo.commit(s, { prompt: entry });
    return entry;
  }

  it('annuler un prompt le marque « annulé » ; rétablir l’efface', () => {
    const p = prompt('plus grande', 4);
    expect(undo.has(s, p)).toBe(true);
    undo.undo(s);
    expect(size()).toBe(1);
    expect(p.undone).toBe(true);
    undo.redo(s);
    expect(size()).toBe(4);
    expect(p.undone).toBeUndefined();
  });

  it('« revenir avant ce prompt » défait aussi ce qui a suivi, en une fois, et se rétablit', () => {
    slide(2);
    const a = prompt('a', 3);
    slide(3.5);
    const b = prompt('b', 6);
    undo.undo(s, a);
    expect(size()).toBe(2);
    expect([a.undone, b.undone]).toEqual([true, true]);
    expect(undo.has(s, a)).toBe(false);
    undo.redo(s);
    expect(size()).toBe(3);
    expect(a.undone).toBeUndefined();
    expect(b.undone).toBe(true);
    // Un prompt qui n'est plus dans la pile : rien.
    expect(undo.undo(s, b)).toBe(false);
  });

  it('comparaison : l’objet d’avant le dernier prompt encore appliqué', () => {
    expect(undo.canCompare(s)).toBe(false);
    expect(undo.reference(s)).toBeNull();
    slide(2);
    // Sans prompt : avant la plus ancienne retouche.
    expect(undo.reference(s)).toEqual({ name: 'Tata', params: { size: 1 } });
    prompt('a', 3);
    slide(3.5);
    expect(undo.reference(s)).toEqual({ name: 'Tata', params: { size: 2 }, prompt: 'a' });
    const b = prompt('b', 6);
    expect(undo.reference(s)?.params.size).toBe(3.5);
    undo.undo(s, b);
    expect(undo.reference(s)?.prompt).toBe('a');
    // La comparaison ne change ni l'objet ni la pile.
    expect(size()).toBe(3.5);
    expect(undo.canRedo(s)).toBe(true);
  });
});

describe('dé et reprises automatiques', () => {
  /** Tirage du dé, comme dans main.ts : nouvel objet (historique et identifiant neufs). */
  function roll(value: number) {
    undo.replace(s, () => {
      s.history = [];
      setObject(null, 'Nouvelle planète', { size: value }, true);
      s.rolled = true;
    });
  }

  it('Ctrl+Z après un tirage rend l’objet d’avant tel quel ; rétablir rend le tirage', () => {
    const entry: HistoryEntry = { prompt: 'p', result: '→', error: false };
    s.history.push(entry);
    const before = s.history;
    roll(42);
    expect([s.id, s.history.length, s.rolled]).toEqual([null, 0, true]);
    expect(undo.canCompare(s)).toBe(false);
    undo.undo(s);
    expect([s.id, s.name, size(), s.dirty]).toEqual(['p1', 'Tata', 1, false]);
    expect(s.history).toBe(before);
    undo.redo(s);
    expect([s.id, s.name, size(), s.dirty, s.rolled]).toEqual([null, 'Nouvelle planète', 42, true, true]);
    // Deux tirages de suite : on revient de l'un à l'autre, puis à l'objet du départ.
    roll(43);
    undo.undo(s);
    expect(size()).toBe(42);
    undo.undo(s);
    expect(s.id).toBe('p1');
  });

  it('une reprise automatique n’est pas une étape et garde ce qui est à rétablir', () => {
    slide(2);
    undo.undo(s);
    undo.untracked(s, () => setObject(s.id, s.name, { ...s.params, linked: true }, s.dirty));
    expect(undo.canUndo(s)).toBe(false);
    expect(undo.canRedo(s)).toBe(true);
    // Toucher l'objet (l'afficher de nouveau) ne crée pas d'étape non plus.
    markDirty(s.dirty);
    vi.advanceTimersByTime(600);
    expect(undo.canUndo(s)).toBe(false);
  });
});
