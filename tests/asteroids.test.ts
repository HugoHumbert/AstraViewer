import { describe, expect, it } from 'vitest';
import { defaults } from '../shared/spec.ts';
import { asteroidsSpec, type AsteroidsParams } from '../shared/asteroids.ts';
import { blockOf, makeVariants, placeRocks, rockGeometry, rockSize, variantKinds, coverOf, coverMask, VARIANTS } from '../src/render/asteroids/generate.ts';

const base = (patch: Partial<AsteroidsParams> = {}) => ({ ...(defaults(asteroidsSpec) as unknown as AsteroidsParams), ...patch });

/** Distance moyenne au plus proche voisin, en tenant compte de la répétition du bloc. */
function meanNearest(p: AsteroidsParams) {
  const block = blockOf(p);
  const rocks = placeRocks(p, block).slice(0, 600).map((r) => r.position);
  let sum = 0;
  for (const a of rocks) {
    let best = Infinity;
    for (const b of placeRocks(p, block).map((r) => r.position)) {
      if (a === b) continue;
      const d = a.clone().sub(b);
      // Copie la plus proche sur les axes répétés.
      d.x -= block.wrap.x * block.size.x * Math.round(d.x / block.size.x);
      d.y -= block.wrap.y * block.size.y * Math.round(d.y / block.size.y);
      d.z -= block.wrap.z * block.size.z * Math.round(d.z / block.size.z);
      const l = d.length();
      if (l > 1e-9 && l < best) best = l;
    }
    sum += best;
  }
  return sum / rocks.length;
}

describe('astéroïdes', () => {
  it('la même graine redonne exactement le même décor', () => {
    const p = base();
    const a = placeRocks(p, blockOf(p));
    const b = placeRocks(p, blockOf(p));
    expect(a.map((r) => r.position.toArray())).toEqual(b.map((r) => r.position.toArray()));
    const other = placeRocks(base({ seed: 7 }), blockOf(p));
    expect(other[0].position.toArray()).not.toEqual(a[0].position.toArray());
  });

  it('l’espacement règle réellement la distance entre rochers', () => {
    const field = (spacing: number) => base({ shape: 'field', space: { spacing, depth: 10, clumping: 0 } });
    const near = meanNearest(field(6));
    const far = meanNearest(field(12));
    // Ordre de grandeur de l'espacement (le plus proche voisin d'un nuage aléatoire vaut ~0,55 × l'espacement).
    expect(near).toBeGreaterThan(6 * 0.35);
    expect(near).toBeLessThan(6 * 0.9);
    expect(far / near).toBeGreaterThan(1.6);
  }, 30000);

  it('pas de rocher sur la caméra au départ', () => {
    for (const shape of ['field', 'belt', 'cluster'] as const) {
      const p = base({ shape });
      const minDist = Math.min(...placeRocks(p, blockOf(p)).map((r) => r.position.length() - r.scale));
      expect(minDist, shape).toBeGreaterThan(0);
    }
  });

  it('la ceinture est une couche : rochers dans l’épaisseur, répétée seulement à l’horizontale', () => {
    const p = base({ shape: 'belt' });
    const block = blockOf(p);
    expect(block.wrap.toArray()).toEqual([1, 0, 1]);
    for (const r of placeRocks(p, block)) expect(Math.abs(r.position.y)).toBeLessThanOrEqual(p.belt.thickness);
  });

  it('limiter le nombre de rochers réduit la profondeur, pas la densité', () => {
    const p = base({ shape: 'field' });
    const full = blockOf(p);
    const capped = blockOf(p, 1000);
    expect(capped.count).toBeLessThanOrEqual(1001);
    expect(capped.size.x).toBeLessThan(full.size.x);
    const densityOf = (b: typeof full) => b.count / (b.size.x * b.size.y * b.size.z);
    expect(densityOf(capped) / densityOf(full)).toBeCloseTo(1, 1);
  });

  it('l’amas est fini et non répété', () => {
    const p = base({ shape: 'cluster' });
    const block = blockOf(p);
    expect(block.wrap.toArray()).toEqual([0, 0, 0]);
    for (const r of placeRocks(p, block)) expect(r.position.length()).toBeLessThanOrEqual(p.cluster.radius * 1.001);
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
    const kinds = makeVariants(base({ material: { ...base().material, ice: 0.5, metal: 0.25 } })).map((v) => v.kind);
    expect(kinds.filter((k) => k === 'ice')).toHaveLength(VARIANTS * 0.5);
    expect(kinds.filter((k) => k === 'metal')).toHaveLength(VARIANTS * 0.25);
  });

  it('recouvrement : du rocher à peine touché à l’entièrement recouvert, part exacte de la surface', () => {
    const covers = [0, 1, 2, 3].map((r) => coverOf(0.6, r, 4));
    expect(Math.min(...covers)).toBeLessThan(0.3);
    expect(Math.max(...covers)).toBe(1);
    expect(coverOf(0, 0, 4)).toBeGreaterThan(0);
    const patch = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i * 12.9898) * 0.5 + 0.5);
    for (const c of [0.1, 0.5, 0.9]) {
      const m = coverMask(patch, c);
      const covered = m.reduce((s, x) => s + x, 0) / m.length;
      expect(covered).toBeGreaterThan(c - 0.06);
      expect(covered).toBeLessThan(c + 0.06);
    }
    expect(coverMask(patch, 1).every((x) => x === 1)).toBe(true);
    // Roche nue : aucun dépôt ; rocher glacé : attribut « cover » présent.
    const p = base({ material: { ...base().material, ice: 0.5, metal: 0 } });
    const vs = makeVariants(p);
    expect(vs.filter((v) => v.kind === 'rock').every((v) => v.cover === 0)).toBe(true);
    const icy = vs.find((v) => v.kind === 'ice')!;
    expect(rockGeometry(p, icy, 2).getAttribute('cover')).toBeTruthy();
  });

  it('glace et métal ne touchent pas les mêmes rochers, et dépendent de la graine', () => {
    const set = (kinds: string[], k: string) => kinds.flatMap((x, i) => (x === k ? [i] : []));
    const a = variantKinds(7, 0.25, 0.25);
    // Plus de glace : le métal reste sur les mêmes formes (et inversement).
    expect(set(variantKinds(7, 0.5, 0.25), 'metal')).toEqual(set(a, 'metal'));
    expect(set(variantKinds(7, 0.25, 0.5), 'ice')).toEqual(set(a, 'ice'));
    // Plus de glace : les formes de glace d'avant le restent.
    expect(set(variantKinds(7, 0.5, 0.25), 'ice')).toEqual(expect.arrayContaining(set(a, 'ice')));
    // Autre graine : d'autres formes.
    const others = [1, 2, 3, 4, 5].map((s) => set(variantKinds(s, 0.25, 0.25), 'ice').join());
    expect(new Set(others).size).toBeGreaterThan(1);
  });

  it('une forme de rocher est de rayon maximal 1, avec normales et couleurs valides', () => {
    const p = base();
    const geo = rockGeometry(p, makeVariants(p)[0], 3);
    const pos = geo.attributes.position;
    let max = 0;
    for (let i = 0; i < pos.count; i++) max = Math.max(max, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)));
    expect(max).toBeCloseTo(1, 5);
    expect(geo.attributes.normal.count).toBe(pos.count);
    for (const v of geo.attributes.color.array) expect(Number.isFinite(v) && v >= 0).toBe(true);
  });
});
