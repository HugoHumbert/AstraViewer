import { describe, expect, it } from 'vitest';
import { seaThreshold, seedVector } from '../src/render/planet/bake.ts';

describe('planète', () => {
  it('le seuil des océans croît avec la couverture et gère les extrêmes', () => {
    const levels = [0.05, 0.2, 0.5, 0.8, 0.95].map(seaThreshold);
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThan(levels[i - 1]);
    expect(seaThreshold(0.5)).toBeCloseTo(0);
    expect(seaThreshold(0)).toBeLessThan(-1);
    expect(seaThreshold(1)).toBeGreaterThan(1);
  });

  it('la graine donne un décalage déterministe et borné', () => {
    expect(seedVector(7).toArray()).toEqual(seedVector(7).toArray());
    expect(seedVector(7).toArray()).not.toEqual(seedVector(8).toArray());
    for (const s of [0, 1, 99999]) for (const v of seedVector(s).toArray()) expect(v >= 0 && v < 60).toBe(true);
  });
});
