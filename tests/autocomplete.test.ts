import { describe, expect, it } from 'vitest';
import { applyCompletion, findCompletion, type Suggestion } from '../src/ui/autocomplete.ts';

const lib: Suggestion[] = [
  { id: 'gv', type: 'planet', name: 'Géante Violette', thumb: null },
  { id: 'tata', type: 'planet', name: 'Tata', thumb: null },
  { id: 'neb', type: 'skybox', name: 'Nébuleuse rouge', thumb: null },
  { id: 'sol', type: 'star', name: 'Soleil de Tatooine', thumb: null },
];
const names = (text: string, caret = text.length) => findCompletion(text, caret, lib)?.items.map((i) => i.name) ?? null;

describe('autocomplétion du prompt', () => {
  it('« @ » ouvre toute la bibliothèque, puis filtre', () => {
    expect(names('la vue avec @')).toHaveLength(4);
    expect(names('la vue avec @gé')).toEqual(['Géante Violette']);
    expect(names('avec @neb')).toEqual(['Nébuleuse rouge']);
  });

  it('accents et majuscules ignorés, et un mot à l’intérieur du nom suffit', () => {
    expect(names('@GEANTE')).toEqual(['Géante Violette']);
    expect(names('@viol')).toEqual(['Géante Violette']);
  });

  it('sans « @ » : aucune suggestion, même en écrivant un nom connu', () => {
    expect(names('la skybox Nébu')).toBeNull();
    expect(names('à droite la Géante Vio')).toBeNull();
  });

  it('noms en plusieurs mots après « @ »', () => {
    const c = findCompletion('à droite @Géante Vio', 20, lib)!;
    expect(c.items.map((i) => i.name)).toEqual(['Géante Violette']);
  });

  it('rien si le mot n’est pas en cours d’écriture, ou déjà complet', () => {
    expect(names('@tata', 2)).toEqual(['Tata', 'Soleil de Tatooine']);
    expect(names('avec @Tata')).toBeNull(); // déjà écrit en entier
    expect(names('avec « Tata » ')).toBeNull();
  });

  it('insertion entre guillemets, avec une espace si besoin', () => {
    const text = 'la vue avec @gé et le reste';
    const c = findCompletion(text, 15, lib)!;
    const r = applyCompletion(text, c, 'Géante Violette', ['« ', ' »']);
    expect(r.text).toBe('la vue avec « Géante Violette » et le reste');
    expect(r.text.slice(0, r.caret)).toBe('la vue avec « Géante Violette »');
  });
});
