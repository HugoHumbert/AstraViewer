import type { PlanetParams } from './planet.ts';

/**
 * Une lune d'une planète : une planète complète (`params`) et sa place autour d'elle.
 * Distances et tailles en rayons de la planète (planète = 1).
 */
export interface Moon {
  name: string;
  /** Diamètre de la lune / diamètre de la planète (la Lune pour la Terre : 0,27). */
  size: number;
  /** Distance au centre de la planète, en rayons de la planète (rapprochée pour le cadrage). */
  distance: number;
  /** Position sur l'orbite, en degrés (0 = à droite de la planète vue de face, 90 = derrière). */
  orbit: number;
  /** Rotation propre : face de la lune tournée vers la planète, en degrés. */
  spin: number;
  params: PlanetParams;
}

export const MAX_MOONS = 5;

/** Curseurs d'une lune (libellés traduits par `moon.field.<clé>`). */
export const MOON_FIELDS = [
  { key: 'size', min: 0.02, max: 0.6, step: 0.01 },
  { key: 'distance', min: 1.3, max: 15, step: 0.05 },
  { key: 'orbit', min: -180, max: 180, step: 1 },
  { key: 'spin', min: -180, max: 180, step: 1 },
] as const;

export type MoonStyle = 'barren' | 'rocky' | 'icy' | 'rust' | 'sulfur';

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fiche d'une lune à partir d'une planète par défaut : un monde sans air, sans eau ni nuages.
 * Par défaut (`barren`) : désert de poussière grise et beige, criblé de cratères.
 */
export function moonParams(base: PlanetParams, style: MoonStyle, seed: number, radiusKm: number): PlanetParams {
  const p = structuredClone(base);
  p.kind = 'terrestrial';
  p.seed = seed;
  p.radiusKm = Math.max(200, Math.round(radiusKm / 100) * 100);
  p.ocean.level = 0;
  p.clouds.coverage = 0;
  p.atmosphere.enabled = false;
  p.ice.caps = 0;
  p.cities.amount = 0;
  p.lava.amount = 0;
  p.rings.enabled = false;
  p.moons = [];
  p.orientation = { tilt: 4, spin: 0.03 };
  p.terrain = { ...p.terrain, size: 1.4, mountains: 0.25, ridges: 0.3, craters: 0.7, craterSize: 1, relief: 1.2 };
  const land = (lowland: string, dry: string, highland: string, rock: string) => {
    p.land = { ...p.land, lowland, dry, highland, rock, moisture: 0.15, snowLine: 1 };
  };
  switch (style) {
    case 'barren':
      land('#7a7166', '#a3977f', '#b4ab9a', '#6b645b');
      break;
    case 'rocky':
      land('#5d5a56', '#8a8580', '#a39e98', '#6f6b66');
      break;
    case 'icy':
      // Europe : glace claire, fissures brunes (crêtes), peu de cratères.
      land('#d9d4c8', '#c9b69a', '#efece6', '#a8876a');
      p.terrain = { ...p.terrain, craters: 0.15, ridges: 0.9, mountains: 0.1, warp: 1.4, relief: 0.6 };
      break;
    case 'rust':
      land('#6b4a36', '#8f6446', '#a57c5b', '#5a4236');
      p.terrain = { ...p.terrain, craters: 0.6, craterSize: 1.6 };
      break;
    case 'sulfur':
      // Io : soufre jaune, plaines orangées, quelques volcans actifs.
      land('#c9a640', '#d8c063', '#b88a3a', '#7d5a2e');
      p.terrain = { ...p.terrain, craters: 0.05, mountains: 0.35 };
      p.lava = { ...p.lava, amount: 0.04, color: '#ff7a1a', intensity: 2 };
      break;
  }
  return p;
}

/** Bord extérieur des anneaux (ou de la planète), en rayons de la planète. */
const ringEdge = (p: PlanetParams) => (p.rings.enabled ? Math.max(p.rings.outer, p.rings.inner + 0.05) : 1);

/** Positions proposées aux lunes ajoutées : sur les côtés, légèrement en arrière (visibles de face). */
const ORBITS = [25, 155, 50, 130, 5];

/**
 * Nouvelle lune : au-delà des anneaux et des lunes existantes, sur un côté libre.
 * `base` est la fiche par défaut d'une planète (fournie par l'appelant).
 */
export function newMoon(planet: PlanetParams, base: PlanetParams, name: string, seed: number): Moon {
  const existing = planet.moons;
  const size = existing.length ? Math.max(0.06, existing[existing.length - 1].size * 0.7) : 0.27;
  const outer = existing.reduce((m, x) => Math.max(m, x.distance + x.size / 2), ringEdge(planet));
  const distance = Math.min(15, existing.length ? outer * 1.25 + size / 2 + 0.2 : Math.max(3, outer + size / 2 + 0.6));
  return {
    name,
    size,
    distance: +distance.toFixed(2),
    orbit: ORBITS[existing.length % ORBITS.length],
    spin: 0,
    params: moonParams(base, 'barren', seed, planet.radiusKm * size),
  };
}

/** Rayon et position d'une lune dans le repère de l'équateur de la planète (y = axe de rotation). */
export function moonPlacement(m: Moon): { radius: number; position: [number, number, number] } {
  const radius = m.size / 2;
  // Jamais dans la planète, quelle que soit la distance demandée.
  const d = Math.max(m.distance, 1 + radius + 0.02);
  const a = (m.orbit * Math.PI) / 180;
  return { radius, position: [Math.cos(a) * d, 0, -Math.sin(a) * d] };
}

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/**
 * Validation de la liste des lunes. Les paramètres de chaque lune sont validés par la
 * spécification des planètes (`sanitizePlanet`) ; une lune n'a pas de lunes.
 */
export function sanitizeMoons(input: unknown, sanitizePlanet: (v: unknown) => PlanetParams): Moon[] {
  if (!Array.isArray(input)) return [];
  const field = (k: (typeof MOON_FIELDS)[number]['key']) => MOON_FIELDS.find((f) => f.key === k)!;
  return input.slice(0, MAX_MOONS).map((raw, i) => {
    const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const src = (m.params && typeof m.params === 'object' ? m.params : {}) as Record<string, unknown>;
    const params = sanitizePlanet({ ...src, moons: [] });
    const f = (k: (typeof MOON_FIELDS)[number]['key'], d: number) => num(m[k], field(k).min, field(k).max, d);
    return {
      name: typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 80) : `${i + 1}`,
      size: f('size', 0.27),
      distance: f('distance', 3),
      orbit: f('orbit', 25),
      spin: f('spin', 0),
      params,
    };
  });
}

/**
 * Ancien format (groupe de curseurs `moons` : nombre, taille, distance, aspect…) : converti en liste,
 * avec des lunes proches de celles qu'il produisait.
 */
export function migrateMoonGroup(old: Record<string, unknown>, planet: { seed: number; radiusKm: number }, base: PlanetParams): Moon[] {
  const count = Math.min(MAX_MOONS, Math.max(0, Math.round(Number(old.count) || 0)));
  const rand = random(planet.seed * 7919 + 17);
  const styles: MoonStyle[] = ['rocky', 'icy', 'rust', 'sulfur'];
  const size = Number(old.size) || 0.27;
  const out: Moon[] = [];
  let distance = Number(old.distance) || 3.5;
  for (let i = 0; i < count; i++) {
    const s = i === 0 ? size : size * (1 - (Number(old.variety) || 0.5) * (0.35 + 0.5 * rand()));
    if (i > 0) distance = Math.max(distance * (1.2 + 0.2 * rand()), out[i - 1].distance + out[i - 1].size / 2 + s / 2 + 0.2);
    const style = old.style === 'mixed' || !styles.includes(old.style as MoonStyle) ? styles[Math.floor(rand() * 4)] : (old.style as MoonStyle);
    out.push({
      name: `${i + 1}`,
      size: +s.toFixed(3),
      distance: +Math.min(15, distance).toFixed(2),
      orbit: ORBITS[i],
      spin: 0,
      params: moonParams(base, style, Math.floor(rand() * 100000), planet.radiusKm * s),
    });
  }
  return out;
}
