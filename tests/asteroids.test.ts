import { describe, expect, it } from 'vitest';
import { defaults } from '../shared/spec.ts';
import { asteroidsSpec, type AsteroidsParams } from '../shared/asteroids.ts';
import { extentOf, makeVariants, placeRocks, rockGeometry, rockSize, VARIANTS } from '../src/render/asteroids/generate.ts';

const base = () => defaults(asteroidsSpec) as unknown as AsteroidsParams;

describe('astéroïdes', () => {
  it('la même graine redonne exactement le même champ', () => {
    const a = placeRocks(base(), 200);
    const b = placeRocks(base(), 200);
    expect(a.map((r) => r.position.toArray())).toEqual(b.map((r) => r.position.toArray()));
    const other = placeRocks({ ...base(), seed: 7 }, 200);
    expect(other[0].position.toArray()).not.toEqual(a[0].position.toArray());
  });

  it('les rochers d’une ceinture restent dans l’anneau et dans l’épaisseur', () => {
    const p = base();
    for (const r of placeRocks(p, 2000)) {
      const radius = Math.hypot(r.position.x, r.position.z);
      expect(radius).toBeGreaterThan(p.belt.inner * 0.8);
      expect(radius).toBeLessThan(p.belt.outer * 1.2);
      expect(Math.abs(r.position.y)).toBeLessThan(p.belt.thickness * 3);
    }
  });

  it('les tailles respectent les bornes, avec beaucoup de petits rochers', () => {
    const p = base();
    const sizes = Array.from({ length: 1000 }, (_, i) => rockSize(p, i / 999));
    expect(Math.min(...sizes)).toBeCloseTo(p.rocks.sizeMin);
    expect(Math.max(...sizes)).toBeCloseTo(p.rocks.sizeMax);
    const median = [...sizes].sort((a, b) => a - b)[500];
    expect(median).toBeLessThan((p.rocks.sizeMin + p.rocks.sizeMax) / 4);
  });

  it('les parts de glace et de métal se retrouvent dans les formes', () => {
    const kinds = makeVariants({ ...base(), material: { ...base().material, ice: 0.5, metal: 0.25 } }).map((v) => v.kind);
    expect(kinds.filter((k) => k === 'ice')).toHaveLength(VARIANTS * 0.5);
    expect(kinds.filter((k) => k === 'metal')).toHaveLength(VARIANTS * 0.25);
  });

  it('une forme de rocher est fermée, de rayon maximal 1, avec normales et couleurs', () => {
    const p = base();
    const geo = rockGeometry(p, makeVariants(p)[0], 3);
    const pos = geo.attributes.position;
    let max = 0;
    for (let i = 0; i < pos.count; i++) max = Math.max(max, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)));
    expect(max).toBeCloseTo(1, 5);
    expect(geo.attributes.normal.count).toBe(pos.count);
    expect(geo.attributes.color.count).toBe(pos.count);
    for (const v of geo.attributes.color.array) expect(Number.isFinite(v) && v >= 0).toBe(true);
  });

  it('l’étendue englobe la ceinture ou l’amas', () => {
    const p = base();
    expect(extentOf(p)).toBeGreaterThanOrEqual(p.belt.outer);
    expect(extentOf({ ...p, shape: 'cluster' })).toBeGreaterThan(p.cluster.size * 0.5);
  });
});
