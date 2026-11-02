import { describe, expect, it } from 'vitest';
import { defaults, jsonSchema, sanitize } from '../shared/spec.ts';
import { planetSpec, type PlanetParams } from '../shared/planet.ts';
import { MAX_MOONS, moonName, moonPlacement, moonRatio, moonsFromRequest, newMoon } from '../shared/moons.ts';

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
    expect(m).toMatchObject({ name: 'Lune 1', spin: 0 });
    expect(moonRatio(m, p.radiusKm)).toBeCloseTo(0.27, 2); // la Lune pour la Terre
    expect(m.params).toMatchObject({ kind: 'terrestrial', ocean: { level: 0 }, atmosphere: { enabled: false }, moons: [] });
    // Sans eau, pas d'érosion (la planète, elle, en a par défaut).
    expect(m.params.terrain.erosion).toBe(0);
    expect(p.terrain.erosion).toBeGreaterThan(0);
    expect(m.distance - moonRatio(m, p.radiusKm)).toBeGreaterThan(p.rings.outer);
  });

  it('les lunes ajoutées une à une ne se chevauchent pas et alternent les côtés', () => {
    const p = withMoons(MAX_MOONS);
    for (let i = 1; i < p.moons.length; i++) {
      const [a, b] = [p.moons[i - 1], p.moons[i]];
      expect(b.distance - moonRatio(b, p.radiusKm)).toBeGreaterThan(a.distance + moonRatio(a, p.radiusKm));
    }
    const sides = p.moons.slice(0, 2).map((m) => Math.sign(moonPlacement(m, p.radiusKm).position[0]));
    expect(sides).toEqual([1, -1]);
  });

  it('position sur l’orbite : 0 = à droite, 90 = derrière ; jamais dans la planète', () => {
    const m = withMoons(1).moons[0];
    expect(moonPlacement({ ...m, orbit: 0, distance: 3 }, 6371).position[0]).toBeCloseTo(3);
    expect(moonPlacement({ ...m, orbit: 90, distance: 3 }, 6371).position[2]).toBeCloseTo(-3);
    const big = { ...m, distance: 1.3, params: { ...m.params, radiusKm: 4000 } };
    expect(Math.hypot(...moonPlacement(big, 6371).position)).toBeGreaterThan(1 + 4000 / 6371);
  });

  it('la taille à l’écran suit les vrais rayons : agrandir la planète rapetisse sa lune', () => {
    const [m] = withMoons(1).moons;
    const small = moonPlacement(m, 6371).radius;
    expect(moonPlacement(m, 6371 * 4).radius).toBeCloseTo(small / 4);
    // Jamais plus grosse que la planète à l'écran.
    expect(moonPlacement(m, 300).radius).toBe(1);
  });

  it('validation : au plus 5, valeurs bornées, pas de lune de lune', () => {
    const p = withMoons(1);
    const raw = { ...p, moons: [...Array(8)].map(() => ({ ...p.moons[0], distance: 99, params: { ...p.moons[0].params, moons: p.moons } })) };
    const s = sanitize(planetSpec, raw) as unknown as PlanetParams;
    expect(s.moons).toHaveLength(MAX_MOONS);
    expect(s.moons[0].distance).toBe(15);
    expect(s.moons[0].params.moons).toEqual([]);
  });

  it('ancien format (groupe de curseurs) converti en liste', () => {
    const s = sanitize(planetSpec, { ...base(), moons: { count: 2, size: 0.3, variety: 0.5, distance: 4, style: 'icy' } }) as unknown as PlanetParams;
    expect(s.moons).toHaveLength(2);
    expect(s.moons[0].distance).toBe(4);
    expect(moonRatio(s.moons[0], s.radiusKm)).toBeCloseTo(0.3, 2);
  });

  it('ancien champ « size » (rapport des diamètres) converti en rayon de la lune', () => {
    const [m] = withMoons(1).moons;
    const s = sanitize(planetSpec, { ...base(), radiusKm: 10000, moons: [{ ...m, size: 0.1 }] }) as unknown as PlanetParams;
    expect(s.moons[0].params.radiusKm).toBe(1000);
  });
});

describe('lunes demandées par prompt', () => {
  const seed = () => 7;
  it('nom d’une nouvelle lune : la planète et le premier numéro romain libre', () => {
    expect(moonName('Veyra', [])).toBe('Veyra I');
    expect(moonName('Veyra', ['veyra i', 'Veyra III'])).toBe('Veyra II');
  });
  it('ajoute les nouvelles lunes avec l’aspect et le rayon demandés, sans chevauchement', () => {
    const p = base();
    const moons = moonsFromRequest(p, base(), [{ name: 'A', style: 'sulfur', radiusKm: 1820 }, { name: 'B', style: 'rust', radiusKm: 400 }], seed);
    expect(moons).toHaveLength(2);
    expect(moons[0]).toMatchObject({ name: 'A', style: 'sulfur', params: { radiusKm: 1820 } });
    expect(moons[0].params.lava.amount).toBeGreaterThan(0);
    expect(moons[1].distance - moonRatio(moons[1], p.radiusKm)).toBeGreaterThan(moons[0].distance + moonRatio(moons[0], p.radiusKm));
  });

  it('garde une lune existante (place et fiche) si son nom, son aspect et son rayon restent ; la change sinon', () => {
    const p = withMoons(2);
    p.moons[0].distance = 4.4;
    p.moons[0].params.terrain.craters = 0.12; // retouche manuelle
    const same = moonsFromRequest(p, base(), [{ name: 'lune 1', style: 'barren', radiusKm: p.moons[0].params.radiusKm }], seed);
    expect(same).toEqual([p.moons[0]]);
    const icy = moonsFromRequest(p, base(), [{ name: 'Lune 1', style: 'icy', radiusKm: p.moons[0].params.radiusKm }], seed);
    expect(icy[0]).toMatchObject({ distance: 4.4, style: 'icy', params: { seed: p.moons[0].params.seed } });
    expect(moonsFromRequest(p, base(), [], seed)).toEqual([]);
  });
});
