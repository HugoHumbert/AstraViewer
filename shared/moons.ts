import type { PlanetParams } from './planet.ts';

/**
 * Une lune d'une planète : une planète complète (`params`) et sa place autour d'elle.
 * Sa taille vient des vrais rayons (`params.radiusKm` / rayon de la planète) : agrandir la
 * planète rapetisse ses lunes à l'écran. Distances en rayons de la planète (planète = 1).
 */
export interface Moon {
  name: string;
  /** Distance au centre de la planète, en rayons de la planète (rapprochée pour le cadrage). */
  distance: number;
  /** Position sur l'orbite, en degrés (0 = à droite de la planète vue de face, 90 = derrière). */
  orbit: number;
  /** Rotation propre : face de la lune tournée vers la planète, en degrés. */
  spin: number;
  /** Aspect choisi à la création (sert à savoir si une retouche par prompt change la lune). */
  style?: MoonStyle;
  params: PlanetParams;
}

export const MAX_MOONS = 5;

/** Curseurs d'une lune (libellés traduits par `moon.field.<clé>`). */
export const MOON_FIELDS = [
  { key: 'distance', min: 1.3, max: 15, step: 0.05 },
  { key: 'orbit', min: -180, max: 180, step: 1 },
  { key: 'spin', min: -180, max: 180, step: 1 },
] as const;

export type MoonStyle = 'barren' | 'rocky' | 'icy' | 'rust' | 'sulfur';
export const MOON_STYLES: readonly MoonStyle[] = ['barren', 'rocky', 'icy', 'rust', 'sulfur'];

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
function moonParams(base: PlanetParams, style: MoonStyle, seed: number, radiusKm: number): PlanetParams {
  const p = structuredClone(base);
  p.kind = 'terrestrial';
  p.seed = seed;
  p.radiusKm = Math.max(200, Math.round(radiusKm / 10) * 10);
  p.ocean.level = 0;
  p.clouds.coverage = 0;
  p.atmosphere.enabled = false;
  p.ice.caps = 0;
  p.cities.amount = 0;
  p.lava.amount = 0;
  p.rings.enabled = false;
  p.moons = [];
  p.orientation = { tilt: 4, azimuth: 0, spin: 0.03 };
  p.terrain = { ...p.terrain, size: 1.4, mountains: 0.25, ridges: 0.3, craters: 0.7, craterSize: 1, relief: 1.2, tectonics: 0, erosion: 0 };
  const land = (lowland: string, dry: string, highland: string, rock: string) => {
    p.land = { ...p.land, lowland, dry, highland, rock, moisture: 0.15, snowLine: 1, forests: 0 };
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

/** Rapport des rayons lune / planète (au plus 1 : une lune n'est pas plus grosse que sa planète à l'écran). */
export function moonRatio(moon: Moon, planetRadiusKm: number): number {
  return Math.min(1, moon.params.radiusKm / Math.max(1, planetRadiusKm));
}

/** Rayon d'une lune en km pour un rapport de diamètres donné (arrondi à 10 km). */
const radiusFor = (planetRadiusKm: number, ratio: number) => Math.max(200, Math.round((planetRadiusKm * ratio) / 10) * 10);

/** Bord extérieur des anneaux (ou de la planète), en rayons de la planète. */
const ringEdge = (p: PlanetParams) => (p.rings.enabled ? Math.max(p.rings.outer, p.rings.inner + 0.05) : 1);

/** Positions proposées aux lunes ajoutées : sur les côtés, légèrement en arrière (visibles de face). */
const ORBITS = [25, 155, 50, 130, 5];

/**
 * Nouvelle lune : au-delà des anneaux et des lunes existantes, sur un côté libre.
 * `base` est la fiche par défaut d'une planète (fournie par l'appelant) ; `look` impose l'aspect et le
 * rayon (lunes demandées par prompt).
 */
export function newMoon(planet: PlanetParams, base: PlanetParams, name: string, seed: number, look?: { style: MoonStyle; radiusKm: number }): Moon {
  const existing = planet.moons;
  const R = planet.radiusKm;
  // La première a la proportion de la Lune pour la Terre (0,27) ; les suivantes sont plus petites.
  const ratio = look
    ? Math.min(1, look.radiusKm / Math.max(1, R))
    : existing.length ? Math.max(0.03, moonRatio(existing[existing.length - 1], R) * 0.7) : 0.27;
  const outer = existing.reduce((m, x) => Math.max(m, x.distance + moonRatio(x, R)), ringEdge(planet));
  const distance = Math.min(15, existing.length ? outer * 1.25 + ratio + 0.2 : Math.max(3, outer + ratio + 0.6));
  return {
    name,
    distance: +distance.toFixed(2),
    orbit: ORBITS[existing.length % ORBITS.length],
    spin: 0,
    style: look?.style ?? 'barren',
    params: moonParams(base, look?.style ?? 'barren', seed, look ? look.radiusKm : radiusFor(R, ratio)),
  };
}

/** Lune décrite par l'IA : nom, aspect, rayon. */
export interface MoonRequest {
  name: string;
  style: MoonStyle;
  radiusKm: number;
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/** Nom d'une nouvelle lune : celui de la planète suivi du premier numéro romain libre (demande d'Hugo). */
export function moonName(planetName: string, taken: string[]): string {
  const base = planetName.trim() || '?';
  const names = ROMAN.map((r) => `${base} ${r}`);
  return names.find((n) => !taken.some((t) => sameName(t, n))) ?? `${base} ${taken.length + 1}`;
}

/**
 * Nouvelle liste de lunes demandée par prompt. Une lune déjà là (même nom) garde sa place, et toute sa
 * fiche si son aspect et son rayon ne changent pas (retouches manuelles comprises) ; les autres sont
 * ajoutées au-delà, comme avec « Ajouter ». `seed` tire la graine d'une nouvelle lune ; `rename` donne
 * son nom (d'après les noms déjà pris et celui proposé).
 */
export function moonsFromRequest(
  planet: PlanetParams,
  base: PlanetParams,
  list: MoonRequest[],
  seed: () => number,
  rename: (taken: string[], asked: string) => string = (_taken, asked) => asked,
): Moon[] {
  const out: Moon[] = [];
  const kept = list.filter((r) => planet.moons.some((m) => sameName(m.name, r.name))).map((r) => r.name);
  for (const req of list.slice(0, MAX_MOONS)) {
    let name = req.name.trim().slice(0, 80) || `${out.length + 1}`;
    const style = MOON_STYLES.includes(req.style) ? req.style : 'barren';
    const radiusKm = Math.max(200, Math.min(planet.radiusKm, Math.round((Number(req.radiusKm) || 1737) / 10) * 10));
    const old = planet.moons.find((m) => sameName(m.name, name) && !out.includes(m));
    if (!old) {
      name = rename([...kept, ...out.map((m) => m.name)], name);
      out.push(newMoon({ ...planet, moons: out }, base, name, seed(), { style, radiusKm }));
    } else if ((old.style ?? 'barren') === style && Math.abs(old.params.radiusKm - radiusKm) <= 0.15 * old.params.radiusKm) {
      out.push(old);
    } else {
      out.push({ ...old, style, params: moonParams(base, style, old.params.seed, radiusKm) });
    }
  }
  return out;
}

/**
 * Rayon (planète = 1) et position d'une lune dans le repère de l'équateur de la planète
 * (y = axe de rotation).
 */
export function moonPlacement(m: Moon, planetRadiusKm: number): { radius: number; position: [number, number, number] } {
  const radius = moonRatio(m, planetRadiusKm);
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
export function sanitizeMoons(input: unknown, sanitizePlanet: (v: unknown) => PlanetParams, planetRadiusKm = 6371): Moon[] {
  if (!Array.isArray(input)) return [];
  const field = (k: (typeof MOON_FIELDS)[number]['key']) => MOON_FIELDS.find((f) => f.key === k)!;
  return input.slice(0, MAX_MOONS).map((raw, i) => {
    const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const src = (m.params && typeof m.params === 'object' ? m.params : {}) as Record<string, unknown>;
    // Ancien champ « size » (rapport des diamètres) : converti en rayon de la lune.
    const fromSize = typeof m.size === 'number' && Number.isFinite(m.size) ? { radiusKm: radiusFor(planetRadiusKm, m.size) } : {};
    const params = sanitizePlanet({ ...src, ...fromSize, moons: [] });
    const f = (k: (typeof MOON_FIELDS)[number]['key'], d: number) => num(m[k], field(k).min, field(k).max, d);
    return {
      name: typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 80) : `${i + 1}`,
      distance: f('distance', 3),
      orbit: f('orbit', 25),
      spin: f('spin', 0),
      ...(MOON_STYLES.includes(m.style as MoonStyle) ? { style: m.style as MoonStyle } : {}),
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
    if (i > 0) distance = Math.max(distance * (1.2 + 0.2 * rand()), out[i - 1].distance + moonRatio(out[i - 1], planet.radiusKm) + s + 0.2);
    const style = old.style === 'mixed' || !styles.includes(old.style as MoonStyle) ? styles[Math.floor(rand() * 4)] : (old.style as MoonStyle);
    out.push({
      name: `${i + 1}`,
      distance: +Math.min(15, distance).toFixed(2),
      orbit: ORBITS[i],
      spin: 0,
      style,
      params: moonParams(base, style, Math.floor(rand() * 100000), radiusFor(planet.radiusKm, s)),
    });
  }
  return out;
}
