import { describe, expect, it } from 'vitest';
import { defaults, sanitize } from '../shared/spec.ts';
import { planetSpec, type PlanetParams } from '../shared/planet.ts';
import { moonLayout, moonParams, moonPosition } from '../shared/moons.ts';

const planet = (moons: Partial<PlanetParams['moons']>, rings = false): PlanetParams => {
  const p = defaults(planetSpec) as unknown as PlanetParams;
  p.moons = { ...p.moons, ...moons };
  p.rings.enabled = rings;
  return p;
};

describe('lunes intégrées aux planètes', () => {
  it('aucune lune par défaut, y compris pour les planètes enregistrées avant', () => {
    expect(moonLayout(defaults(planetSpec) as unknown as PlanetParams)).toEqual([]);
    expect((sanitize(planetSpec, { kind: 'gas' }) as any).moons.count).toBe(0);
  });

  it('même graine, mêmes lunes', () => {
    expect(moonLayout(planet({ count: 3 }))).toEqual(moonLayout(planet({ count: 3 })));
  });

  it('la première est la plus grande, à la taille demandée ; orbites sans chevauchement', () => {
    const moons = moonLayout(planet({ count: 4, size: 0.3, variety: 0.8 }));
    expect(moons).toHaveLength(4);
    expect(moons[0].radius).toBeCloseTo(0.15);
    for (let i = 1; i < moons.length; i++) {
      expect(moons[i].radius).toBeLessThanOrEqual(moons[0].radius);
      expect(moons[i].orbit - moons[i].radius).toBeGreaterThan(moons[i - 1].orbit + moons[i - 1].radius);
    }
  });

  it('jamais dans les anneaux ni contre la planète', () => {
    const p = planet({ count: 1, distance: 1.5, size: 0.4 }, true);
    const [m] = moonLayout(p);
    expect(m.orbit - m.radius).toBeGreaterThan(p.rings.outer);
  });

  it('plutôt sur les côtés et en arrière : pas entre la caméra (+z) et la planète', () => {
    for (let seed = 0; seed < 50; seed++) {
      const p = planet({ count: 2 });
      p.seed = seed;
      for (const m of moonLayout(p)) expect(moonPosition(m)[2]).toBeLessThan(m.orbit * 0.5);
    }
  });

  it('une lune est un monde sans air ni eau ; « variées » mélange les aspects', () => {
    const m = moonParams('icy', 42, 1500);
    expect(m).toMatchObject({ kind: 'terrestrial', ocean: { level: 0 }, atmosphere: { enabled: false }, moons: { count: 0 }, rings: { enabled: false } });
    const looks = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      const p = planet({ count: 4, style: 'mixed' });
      p.seed = seed;
      for (const x of moonLayout(p)) looks.add(x.params.land.lowland);
    }
    expect(looks.size).toBeGreaterThan(2);
  });
});
