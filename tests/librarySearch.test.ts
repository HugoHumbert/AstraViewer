import { describe, expect, it } from 'vitest';
import { filterByName, toggleSelection } from '../src/ui/librarySearch.ts';

const entries = ['Géante violette', 'Lune grise', 'Soleil de Tatooine', 'Planète océan'].map((name, i) => ({ id: `o${i}`, name }));
const names = (q: string) => filterByName(entries, q).map((e) => e.name);

describe('recherche dans la bibliothèque', () => {
  it('trouve un nom par n’importe quelle partie, sans accents ni majuscules', () => {
    expect(names('')).toHaveLength(4);
    expect(names('GEANTE')).toEqual(['Géante violette']);
    expect(names('ocean')).toEqual(['Planète océan']);
    expect(names('oleil')).toEqual(['Soleil de Tatooine']);
    expect(names('zzz')).toEqual([]);
  });

  it('plusieurs mots : tous doivent y être, dans n’importe quel ordre', () => {
    expect(names('tatooine soleil')).toEqual(['Soleil de Tatooine']);
    expect(names('lune violette')).toEqual([]);
  });
});

describe('sélection multiple', () => {
  const visible = ['a', 'b', 'c', 'd', 'e'];
  it('un clic coche puis décoche', () => {
    const one = toggleSelection(new Set(), visible, 'b', null, false);
    expect([...one]).toEqual(['b']);
    expect([...toggleSelection(one, visible, 'b', 'b', false)]).toEqual([]);
  });

  it('Maj+clic coche toute la plage depuis le dernier clic, dans les deux sens', () => {
    expect([...toggleSelection(new Set(['b']), visible, 'd', 'b', true)].sort()).toEqual(['b', 'c', 'd']);
    expect([...toggleSelection(new Set(), visible, 'a', 'c', true)].sort()).toEqual(['a', 'b', 'c']);
    // Sans point de départ (ou hors de la liste filtrée), Maj+clic coche seulement l'objet.
    expect([...toggleSelection(new Set(), visible, 'c', 'zz', true)]).toEqual(['c']);
  });
});
