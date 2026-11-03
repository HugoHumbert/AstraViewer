import { afterEach, describe, expect, it } from 'vitest';
import { fr } from '../src/i18n/fr.ts';
import { locales, setLocale, specLabel, t } from '../src/i18n/index.ts';
import { specs } from '../shared/registry.ts';

/** Tous les chemins de libellés des spécifications : type.champ, type.groupe, type.groupe.champ, choix. */
function specPaths(): string[] {
  const paths: string[] = [];
  for (const s of Object.values(specs)) {
    const field = (path: string, f: (typeof s.root)[number]) => {
      paths.push(path);
      if (f.type === 'enum') for (const o of f.options) paths.push(`${path}.${o.value}`);
    };
    for (const f of s.root) field(`${s.type}.${f.key}`, f);
    for (const c of s.categories ?? []) paths.push(`${s.type}.category.${c.key}`);
    for (const g of s.groups) {
      paths.push(`${s.type}.${g.key}`);
      if (g.altLabel) paths.push(`${s.type}.${g.key}.${g.altLabel.key}`);
      for (const f of g.fields) field(`${s.type}.${g.key}.${f.key}`, f);
    }
  }
  return paths;
}

afterEach(() => setLocale('fr', false));

describe.each(Object.entries(locales))('langue %s', (_code, def) => {
  it('traduit tous les textes de l’interface', () => {
    for (const key of Object.keys(fr)) expect(def.messages[key as keyof typeof fr], key).toBeTruthy();
  });

  it('garde les mêmes variables {x} que le français', () => {
    for (const [key, text] of Object.entries(fr)) {
      const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      expect(vars(def.messages[key as keyof typeof fr]), key).toEqual(vars(text));
    }
  });

  it('traduit tous les libellés de paramètres (sauf la langue source)', () => {
    if (!def.spec) return;
    const missing = specPaths().filter((p) => !def.spec![p]);
    expect(missing).toEqual([]);
    const extra = Object.keys(def.spec).filter((p) => !specPaths().includes(p));
    expect(extra).toEqual([]);
  });
});

describe('t et specLabel', () => {
  it('remplace les variables', () => {
    setLocale('en', false);
    expect(t('library.saved', { name: 'Terra' })).toBe('“Terra” saved');
    setLocale('fr', false);
    expect(t('library.saved', { name: 'Terra' })).toBe('« Terra » enregistré');
  });

  it('les libellés de paramètres suivent la langue, avec repli sur le français', () => {
    setLocale('en', false);
    expect(specLabel('planet.terrain.size', 'Taille des continents')).toBe('Continent size');
    setLocale('fr', false);
    expect(specLabel('planet.terrain.size', 'Taille des continents')).toBe('Taille des continents');
  });
});
