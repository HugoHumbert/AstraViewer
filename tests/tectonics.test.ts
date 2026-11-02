import { describe, expect, it } from 'vitest';
import { MAX_PLATES, tectonicPlates } from '../shared/tectonics';
import { planetSpec, type PlanetParams } from '../shared/planet';
import { defaults, sanitize } from '../shared/spec';

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('plaques tectoniques', () => {
  it('donne le nombre de plaques demandé (borné), centres unitaires et bien répartis', () => {
    expect(tectonicPlates(1, 99, 0.5)).toHaveLength(MAX_PLATES);
    const plates = tectonicPlates(7, 12, 0.45);
    expect(plates).toHaveLength(12);
    for (const p of plates) expect(Math.hypot(...p.center)).toBeCloseTo(1, 6);
    // Pas de plaque minuscule : deux centres jamais à moins de ~20°.
    for (let i = 0; i < plates.length; i++)
      for (let j = i + 1; j < plates.length; j++) expect(dot(plates[i].center, plates[j].center)).toBeLessThan(Math.cos(0.35));
  });

  it('autant de continents que la part de terres, ajoutés sans redistribuer les autres', () => {
    const few = tectonicPlates(3, 12, 0.25);
    const many = tectonicPlates(3, 12, 0.5);
    expect(few.filter((p) => p.continental)).toHaveLength(3);
    expect(many.filter((p) => p.continental)).toHaveLength(6);
    few.forEach((p, i) => { if (p.continental) expect(many[i].continental).toBe(true); });
    expect(many.map((p) => p.center)).toEqual(few.map((p) => p.center));
    expect(tectonicPlates(3, 12, 0).some((p) => p.continental)).toBe(false);
    expect(tectonicPlates(3, 12, 1).some((p) => !p.continental)).toBe(true);
  });

  it('même graine, mêmes plaques', () => {
    expect(tectonicPlates(42, 10, 0.4)).toEqual(tectonicPlates(42, 10, 0.4));
    expect(tectonicPlates(43, 10, 0.4)).not.toEqual(tectonicPlates(42, 10, 0.4));
  });

  it('une planète enregistrée avant la tectonique garde son relief ; une nouvelle a la tectonique', () => {
    const old = { ...defaults(planetSpec), terrain: { size: 1, detail: 7 } };
    expect((sanitize(planetSpec, old) as unknown as PlanetParams).terrain.tectonics).toBe(0);
    expect((defaults(planetSpec) as unknown as PlanetParams).terrain.tectonics).toBe(1);
    expect((sanitize(planetSpec, {}) as unknown as PlanetParams).terrain.tectonics).toBe(1);
  });
});
