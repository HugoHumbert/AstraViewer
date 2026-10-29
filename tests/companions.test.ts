import { describe, expect, it } from 'vitest';
import { sanitize, defaults } from '../shared/spec.ts';
import { starSpec, type StarParams } from '../shared/star.ts';
import { blackholeSpec, type BlackholeParams } from '../shared/blackhole.ts';
import {
  bodyMass,
  companionDistance,
  companionRadius,
  MAX_COMPANIONS,
  newCompanion,
  systemExtent,
  systemPositions,
  type Companion,
} from '../shared/companions.ts';

const star = () => sanitize(starSpec, {}) as unknown as StarParams;
const starBase = () => defaults(starSpec) as unknown as StarParams;
const bhBase = () => defaults(blackholeSpec) as unknown as BlackholeParams;

describe('compagnons d’une étoile', () => {
  it('ajoutés un à un : plus petits, de plus en plus loin, sans chevauchement', () => {
    const main = star();
    const a = newCompanion(main, 'star', starBase(), 'B', 1);
    main.companions.push(a);
    const b = newCompanion(main, 'blackhole', bhBase(), 'C', 2);
    main.companions.push(b);
    expect(companionRadius(a, main)).toBeLessThan(1);
    expect(a.distance).toBeGreaterThan(1 + companionRadius(a, main));
    expect(b.distance - companionRadius(b, main)).toBeGreaterThan(a.distance + companionRadius(a, main));
    expect(a.kind === 'star' && a.params.companions).toEqual([]);
  });

  it('la validation garde deux compagnons au plus, retire les compagnons des compagnons et borne les valeurs', () => {
    const inner = { kind: 'star', name: 'x', distance: 4, orbit: 0, inclination: 0, speed: 1, params: {} };
    const p = sanitize(starSpec, {
      companions: [
        { kind: 'star', name: 'B', distance: 999, orbit: 30, inclination: 0, speed: 9, params: { temperature: 3000, companions: [inner] } },
        { kind: 'blackhole', name: 'C', size: 50, params: { massLog10: 1 } },
        { kind: 'star', name: 'D' },
      ],
    }) as unknown as StarParams;
    expect(p.companions).toHaveLength(MAX_COMPANIONS);
    const [b, c] = p.companions;
    expect(b.distance).toBe(25);
    expect(b.speed).toBe(3);
    expect(b.kind === 'star' && b.params.companions).toEqual([]);
    expect(b.kind === 'star' && b.params.temperature).toBe(3000);
    expect(c.kind).toBe('blackhole');
    expect(c.kind === 'blackhole' && c.size).toBe(4);
    // Une fiche sans compagnons reste valide (anciennes étoiles).
    expect(sanitize(starSpec, { temperature: 4000 }).companions).toEqual([]);
  });

  it('le centre de masse reste à l’origine et les orbites tournent', () => {
    const main = star();
    main.companions.push(newCompanion(main, 'star', starBase(), 'B', 1));
    main.companions.push(newCompanion(main, 'star', starBase(), 'C', 2));
    const masses = [bodyMass('star', main), ...main.companions.map((c) => bodyMass(c.kind, c.params))];
    for (const t of [0, 7.5, 33]) {
      const pos = systemPositions(main, main.companions, t);
      const all = [pos.main, ...pos.companions];
      for (let k = 0; k < 3; k++) expect(all.reduce((s, r, j) => s + r[k] * masses[j], 0)).toBeCloseTo(0, 6);
    }
    const p0 = systemPositions(main, main.companions, 0).companions[0];
    const p1 = systemPositions(main, main.companions, 5).companions[0];
    expect(Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])).toBeGreaterThan(0.1);
    // Le plus proche tourne plus vite (Kepler).
    const [near, far] = main.companions;
    expect(Math.abs(near.speed)).toBe(Math.abs(far.speed));
    const turn = (c: Companion) => {
      const a = systemPositions(main, [c], 0).companions[0];
      const b = systemPositions(main, [c], 1).companions[0];
      return Math.hypot(b[0] - a[0], b[2] - a[2]) / companionDistance(c, main);
    };
    expect(turn(near)).toBeGreaterThan(turn(far));
  });

  it('vitesse 0 : immobile ; un trou noir massif garde le centre de masse près de lui', () => {
    const main = star();
    const bh = newCompanion(main, 'blackhole', bhBase(), 'C', 2);
    bh.speed = 0;
    if (bh.kind === 'blackhole') bh.params.massLog10 = 6;
    const a = systemPositions(main, [bh], 0);
    const b = systemPositions(main, [bh], 20);
    expect(a).toEqual(b);
    expect(Math.hypot(...a.companions[0])).toBeLessThan(0.01);
    expect(systemExtent(main, [bh])).toBeGreaterThan(bh.distance);
  });
});
