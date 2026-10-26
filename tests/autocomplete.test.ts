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

  it('sans « @ » : à partir de 3 lettres en début de nom ou de mot', () => {
    expect(names('la skybox Nébu')).toEqual(['Nébuleuse rouge']);
    expect(names('une ta')).toBeNull();
    expect(names('une tat')).toEqual(['Tata', 'Soleil de Tatooine']);
  });

  it('noms en plusieurs mots : la plus longue suite qui correspond', () => {
    const c = findCompletion('à droite la Géante Vio', 22, lib)!;
    expect(c.items.map((i) => i.name)).toEqual(['Géante Violette']);
    expect('à droite la Géante Vio'.slice(c.start, c.end)).toBe('Géante Vio');
  });

  it('rien si le mot n’est pas en cours d’écriture, ou déjà complet', () => {
    expect(names('la planète', 3)).toBeNull();
    expect(names('avec Tata')).toBeNull();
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
