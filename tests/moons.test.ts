import { describe, expect, it } from 'vitest';
import { defaults, jsonSchema, sanitize } from '../shared/spec.ts';
import { planetSpec, type PlanetParams } from '../shared/planet.ts';
import { MAX_MOONS, moonPlacement, newMoon } from '../shared/moons.ts';

const base = () => defaults(planetSpec) as unknown as PlanetParams;
const withMoons = (n: number, rings = false) => {
  const p = base();
  p.rings.enabled = rings;
  for (let i = 0; i < n; i++) p.moons.push(newMoon(p, base(), `Lune ${i + 1}`, 100 + i));
  return p;
};

describe('lunes : une liste de planètes autour de la planète', () => {
  it('aucune lune par défaut ; la liste n’est pas proposée à l’IA (pas dans le schéma)', () => {
    expect(base().moons).toEqual([]);
    expect(Object.keys((jsonSchema(planetSpec) as any).properties)).not.toContain('moons');
  });

  it('une nouvelle lune est un désert sans air ni eau, de taille lunaire, hors des anneaux', () => {
    const p = withMoons(1, true);
    const [m] = p.moons;
    expect(m).toMatchObject({ name: 'Lune 1', size: 0.27, spin: 0 });
    expect(m.params).toMatchObject({ kind: 'terrestrial', ocean: { level: 0 }, atmosphere: { enabled: false }, moons: [] });
    expect(m.distance - m.size / 2).toBeGreaterThan(p.rings.outer);
  });

  it('les lunes ajoutées une à une ne se chevauchent pas et alternent les côtés', () => {
    const p = withMoons(MAX_MOONS);
    for (let i = 1; i < p.moons.length; i++) {
      const [a, b] = [p.moons[i - 1], p.moons[i]];
      expect(b.distance - b.size / 2).toBeGreaterThan(a.distance + a.size / 2);
    }
    const sides = p.moons.slice(0, 2).map((m) => Math.sign(moonPlacement(m).position[0]));
    expect(sides).toEqual([1, -1]);
  });

  it('position sur l’orbite : 0 = à droite, 90 = derrière ; jamais dans la planète', () => {
    const m = withMoons(1).moons[0];
    expect(moonPlacement({ ...m, orbit: 0, distance: 3 }).position[0]).toBeCloseTo(3);
    expect(moonPlacement({ ...m, orbit: 90, distance: 3 }).position[2]).toBeCloseTo(-3);
    expect(Math.hypot(...moonPlacement({ ...m, distance: 1.3, size: 0.6 }).position)).toBeGreaterThan(1.3);
  });

  it('validation : au plus 5, valeurs bornées, pas de lune de lune', () => {
    const p = withMoons(1);
    const raw = { ...p, moons: [...Array(8)].map(() => ({ ...p.moons[0], size: 9, params: { ...p.moons[0].params, moons: p.moons } })) };
    const s = sanitize(planetSpec, raw) as unknown as PlanetParams;
    expect(s.moons).toHaveLength(MAX_MOONS);
    expect(s.moons[0].size).toBe(0.6);
    expect(s.moons[0].params.moons).toEqual([]);
  });

  it('ancien format (groupe de curseurs) converti en liste', () => {
    const s = sanitize(planetSpec, { ...base(), moons: { count: 2, size: 0.3, variety: 0.5, distance: 4, style: 'icy' } }) as unknown as PlanetParams;
    expect(s.moons).toHaveLength(2);
    expect(s.moons[0]).toMatchObject({ size: 0.3, distance: 4 });
  });
});
