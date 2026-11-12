import { describe, expect, it } from 'vitest';
import { randomize } from '../shared/randomize.ts';
import { defaults, jsonSchema, sanitize } from '../shared/spec.ts';
import { specs } from '../shared/registry.ts';
import { CITY_PATTERNS, type PlanetParams } from '../shared/planet.ts';
import { MOON_STYLES, newMoon } from '../shared/moons.ts';

describe.each(Object.values(specs))('spécification $type', (spec) => {
  it('les valeurs par défaut sont valides', () => {
    const d = defaults(spec);
    expect(sanitize(spec, d)).toEqual(d);
  });

  it('chaque champ a un libellé, une doc et des bornes cohérentes', () => {
    for (const f of [...spec.root, ...spec.groups.flatMap((g) => g.fields)]) {
      expect(f.label, f.key).toBeTruthy();
      expect(f.doc, f.key).toBeTruthy();
      if (f.type === 'number' || f.type === 'int') {
        expect(f.min, f.key).toBeLessThan(f.max);
        expect(f.default, f.key).toBeGreaterThanOrEqual(f.min);
        expect(f.default, f.key).toBeLessThanOrEqual(f.max);
      }
      if (f.type === 'color') expect(f.default, f.key).toMatch(/^#[0-9a-f]{6}$/);
      if (f.type === 'enum') expect(f.options.map((o) => o.value), f.key).toContain(f.default);
    }
    const groupKeys = spec.groups.map((g) => g.key);
    expect(new Set(groupKeys).size).toBe(groupKeys.length);
  });

  it('le JSON Schema exige tous les champs', () => {
    const s = jsonSchema(spec) as { required: string[]; properties: Record<string, { required?: string[] }> };
    expect(s.required).toEqual([...spec.root.map((f) => f.key), ...spec.groups.map((g) => g.key)]);
    for (const g of spec.groups) expect(s.properties[g.key].required).toEqual(g.fields.map((f) => f.key));
  });
});

describe('sanitize', () => {
  const spec = specs.planet;
  const d = defaults(spec) as any;

  it('complète une fiche vide avec les valeurs par défaut', () => {
    expect(sanitize(spec, {})).toEqual(d);
    expect(sanitize(spec, null)).toEqual(d);
  });

  it('borne les nombres et arrondit les entiers', () => {
    const p = sanitize(spec, { seed: 12.7, terrain: { size: 99, detail: -3 } }) as any;
    expect(p.seed).toBe(13);
    expect(p.terrain.size).toBe(4);
    expect(p.terrain.detail).toBe(2);
  });

  it('accepte les nombres écrits en texte', () => {
    expect((sanitize(spec, { terrain: { warp: '1.5' } }) as any).terrain.warp).toBe(1.5);
  });

  it('normalise les couleurs et rejette les invalides', () => {
    const p = sanitize(spec, { ocean: { deep: '#ABC', shallow: 'bleu' } }) as any;
    expect(p.ocean.deep).toBe('#aabbcc');
    expect(p.ocean.shallow).toBe(d.ocean.shallow);
  });

  it('rejette les valeurs hors énumération et ignore les champs inconnus', () => {
    const p = sanitize(spec, { kind: 'cube', bogus: 1, rings: { enabled: 'true', extra: 3 } }) as any;
    expect(p.kind).toBe('terrestrial');
    expect(p.bogus).toBeUndefined();
    expect(p.rings.enabled).toBe(true);
    expect(p.rings.extra).toBeUndefined();
  });
});

describe('migration des fiches anciennes', () => {
  it('planète : les tempêtes gazeuses d’avant la version 5 sont reprises', () => {
    const p = sanitize(specs.planet, { kind: 'gas', gas: { bands: 20, storms: 0, storm: '#3355aa' } }) as any;
    expect(p.gasStorms.count).toBe(0);
    expect(p.gasStorms.great).toBe(0);
    expect(p.gasStorms.color).toBe('#3355aa');
    expect(p.gas.bands).toBe(20);
    const q = sanitize(specs.planet, { kind: 'gas', gas: { storms: 4 } }) as any;
    expect(q.gasStorms.count).toBe(4);
    expect(q.gasStorms.great).toBeGreaterThan(0);
  });

  it('une fiche récente n’est pas modifiée par la migration', () => {
    const p = sanitize(specs.planet, {});
    expect(sanitize(specs.planet, JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});

describe('orientation des planètes', () => {
  it('une planète enregistrée avant la direction de l’inclinaison garde son axe (0°), bornée à 0-360', () => {
    const old = sanitize(specs.planet, { orientation: { tilt: 25, spin: 0.2 } }) as { orientation: { tilt: number; azimuth: number } };
    expect(old.orientation).toMatchObject({ tilt: 25, azimuth: 0 });
    const p = sanitize(specs.planet, { orientation: { azimuth: 500 } }) as { orientation: { azimuth: number } };
    expect(p.orientation.azimuth).toBe(360);
  });
});

describe('perturbations du disque d’un trou noir', () => {
  it('un trou noir enregistré avant les perturbations garde un disque lisse', () => {
    const old = sanitize(specs.blackhole, { disk: { tilt: 12 } }) as { disk: Record<string, number> };
    expect(old.disk).toMatchObject({ perturbation: 0, perturbationSize: 1, perturbationExtent: 1, perturbationAngle: 0, perturbationDistance: 0.5 });
  });
});

describe('bascule du disque d’un trou noir', () => {
  it('un trou noir enregistré avant la bascule garde son disque (0°), bornée à ±90°', () => {
    const old = sanitize(specs.blackhole, { disk: { tilt: 12 } }) as { disk: { tilt: number; pitch: number } };
    expect(old.disk).toMatchObject({ tilt: 12, pitch: 0 });
    const p = sanitize(specs.blackhole, { disk: { pitch: 120 } }) as { disk: { pitch: number } };
    expect(p.disk.pitch).toBe(90);
  });
});

describe.each(Object.values(specs).filter((s) => s.categories))('catégories $type', (spec) => {
  it('chaque groupe est rangé dans une catégorie connue, chaque catégorie sert', () => {
    const keys = spec.categories!.map((c) => c.key);
    for (const g of spec.groups) expect(keys, g.key).toContain(g.category);
    for (const c of spec.categories!) expect(c.extra || spec.groups.some((g) => g.category === c.key), c.key).toBe(true);
  });
});

describe('nuages en couches', () => {
  it('une planète enregistrée avant les voiles d’altitude n’en reçoit pas ; une nouvelle en a', () => {
    const old = sanitize(specs.planet, { clouds: { coverage: 0.5 } }) as { clouds: { cirrus: number; thickness: number; shadows: number } };
    expect(old.clouds.cirrus).toBe(0);
    expect(old.clouds.thickness).toBe(0.5);
    const fresh = sanitize(specs.planet, {}) as { clouds: { cirrus: number } };
    expect(fresh.clouds.cirrus).toBeGreaterThan(0);
  });
});

describe('forêts', () => {
  it('une planète enregistrée avant les forêts n’en reçoit pas ; une nouvelle en a, les lunes non', () => {
    const old = sanitize(specs.planet, { land: { lowland: '#7a3fa0' } }) as unknown as PlanetParams;
    expect(old.land.forests).toBe(0);
    expect(old.land.lowland).toBe('#7a3fa0');
    const fresh = sanitize(specs.planet, {}) as unknown as PlanetParams;
    expect(fresh.land.forests).toBeGreaterThan(0);
    const base = defaults(specs.planet) as unknown as PlanetParams;
    for (const style of MOON_STYLES) expect(newMoon(base, base, 'Lune', 1, { style, radiusKm: 1700 }).params.land.forests).toBe(0);
  });
});

describe('transition autour des calottes', () => {
  it('une planète enregistrée avant garde le bord franc ; une nouvelle a une transition', () => {
    const old = sanitize(specs.planet, { ice: { caps: 0.3 } }) as unknown as PlanetParams;
    expect([old.ice.caps, old.ice.transition]).toEqual([0.3, 0]);
    expect((sanitize(specs.planet, {}) as unknown as PlanetParams).ice.transition).toBeGreaterThan(0);
  });
});

describe('plan des rues', () => {
  it('une planète sans plan garde le quadrillage ; un plan inconnu est refusé ; chaque plan a son rang dans le shader', () => {
    const old = sanitize(specs.planet, { cities: { amount: 0.3 } }) as { cities: { pattern: string } };
    expect(old.cities.pattern).toBe('grid');
    const bad = sanitize(specs.planet, { cities: { pattern: 'triangles' } }) as { cities: { pattern: string } };
    expect(bad.cities.pattern).toBe('grid');
    const field = specs.planet.groups.find((g) => g.key === 'cities')!.fields.find((f) => f.key === 'pattern')!;
    expect(field.type === 'enum' && field.options.map((o) => o.value)).toEqual([...CITY_PATTERNS]);
  });
});

describe('nuages volumétriques', () => {
  it('désactivés par défaut et jamais tirés par le dé (coûteux)', () => {
    expect((sanitize(specs.planet, {}) as { clouds: { volumetric: boolean } }).clouds.volumetric).toBe(false);
    for (let i = 0; i < 200; i++) expect((randomize(specs.planet) as { clouds: { volumetric: boolean } }).clouds.volumetric).toBe(false);
  });
});

describe('valeur lisible d’une puissance de dix', () => {
  it('nombre simple sous 1000, puis puissance de dix arrondie à un chiffre après la virgule', async () => {
    const { powerOfTen } = await import('../src/ui/format.ts');
    expect(powerOfTen(0.5, 'fr')).toBe('3,2');
    expect(powerOfTen(1, 'fr')).toBe('10');
    expect(powerOfTen(2.5, 'en')).toBe('316');
    expect(powerOfTen(6, 'fr')).toBe('10⁶');
    expect(powerOfTen(6.6, 'fr')).toBe('4 × 10⁶');
    expect(powerOfTen(9.8, 'en')).toBe('6.3 × 10⁹');
    expect(powerOfTen(10.499, 'fr')).toBe('3,2 × 10¹⁰');
    expect(powerOfTen(3.99999, 'fr')).toBe('10⁴');
  });
});

describe('effets de lentille des étoiles', () => {
  it('une étoile enregistrée avec halo, aigrettes et traînée (retirés) se charge, sans eux', () => {
    const old = sanitize(specs.star, { temperature: 4000, flare: { glow: 1.2, spikes: 6, streak: 0.5 } }) as Record<string, unknown>;
    expect(old.temperature).toBe(4000);
    expect(old.flare).toBeUndefined();
  });
});
