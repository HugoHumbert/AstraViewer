import type { StarParams } from './star.ts';
import type { BlackholeParams } from './blackhole.ts';

/**
 * Compagnon d'une étoile (système double ou triple) : une étoile ou un trou noir complet (`params`)
 * en orbite. Distances en rayons de l'étoile principale (étoile = 1), rapprochées pour le cadrage.
 */
export type Companion =
  | (CompanionOrbit & { kind: 'star'; params: StarParams })
  | (CompanionOrbit & { kind: 'blackhole'; params: BlackholeParams; size: number });

export interface CompanionOrbit {
  name: string;
  /** Distance au centre de l'étoile principale, en rayons de celle-ci. */
  distance: number;
  /** Position de départ sur l'orbite, en degrés (0 = à droite vu de face, 90 = derrière). */
  orbit: number;
  /** Inclinaison du plan de l'orbite, en degrés (0 = vu par la tranche). */
  inclination: number;
  /** Vitesse sur l'orbite (1 = vitesse naturelle, 0 = immobile, négatif = sens inverse). */
  speed: number;
}

export type CompanionKind = Companion['kind'];

/** Deux compagnons au plus : systèmes de deux ou trois astres. */
export const MAX_COMPANIONS = 2;

/** Curseurs de l'orbite d'un compagnon (libellés traduits par `companion.field.<clé>`). */
export const COMPANION_FIELDS = [
  { key: 'distance', min: 1.5, max: 25, step: 0.05 },
  { key: 'orbit', min: -180, max: 180, step: 1 },
  { key: 'inclination', min: -80, max: 80, step: 1 },
  { key: 'speed', min: -3, max: 3, step: 0.05 },
] as const;

/** Taille d'un trou noir compagnon : rayon extérieur de son disque, en rayons de l'étoile principale. */
export const BLACKHOLE_SIZE = { min: 0.1, max: 4, step: 0.01 } as const;

/**
 * Rayon d'un compagnon (étoile principale = 1). Étoile : vrais rayons, au plus celui de la principale.
 * Trou noir : son vrai horizon serait invisible (30 km pour 10 soleils) ; on règle la taille de son disque.
 */
export function companionRadius(c: Companion, main: StarParams): number {
  if (c.kind === 'blackhole') return c.size;
  return Math.min(1, Math.max(0.02, c.params.radiusSolar / Math.max(0.05, main.radiusSolar)));
}

/**
 * Masse approchée (en soleils), pour placer le centre de masse : une étoile d'après sa température
 * (séquence principale, M ≈ (T / 5800)²) corrigée pour les géantes, un trou noir d'après sa fiche.
 */
export function bodyMass(kind: CompanionKind, p: StarParams | BlackholeParams): number {
  if (kind === 'blackhole') return 10 ** (p as BlackholeParams).massLog10;
  const s = p as StarParams;
  return (s.temperature / 5800) ** 2 * Math.max(1, s.radiusSolar) ** 0.4;
}

/** Période d'un compagnon à 4 rayons, à la vitesse 1 (secondes) ; plus loin, plus lent (Kepler). */
const BASE_PERIOD = 40;

/** Vitesse angulaire (rad/s) d'un compagnon : troisième loi de Kepler sur la distance. */
export function angularSpeed(c: Companion): number {
  return ((2 * Math.PI) / BASE_PERIOD) * c.speed * (4 / Math.max(1.5, c.distance)) ** 1.5;
}

/** Distance effective : jamais l'un dans l'autre, quelle que soit la distance demandée. */
export function companionDistance(c: Companion, main: StarParams): number {
  return Math.max(c.distance, 1 + companionRadius(c, main) + 0.15);
}

type Vec3 = [number, number, number];

/**
 * Positions à l'instant `t` (secondes) dans le repère du système, centre de masse à l'origine.
 * Chaque compagnon tourne autour de l'étoile principale ; tout est ensuite décalé pour que le
 * centre de masse reste immobile (l'étoile principale décrit donc elle aussi une petite orbite).
 */
export function systemPositions(main: StarParams, companions: Companion[], t: number): { main: Vec3; companions: Vec3[] } {
  const rel = companions.map((c): Vec3 => {
    const a = (c.orbit * Math.PI) / 180 + angularSpeed(c) * t;
    const i = (c.inclination * Math.PI) / 180;
    const d = companionDistance(c, main);
    const x = Math.cos(a) * d;
    const z = -Math.sin(a) * d;
    // Plan de l'orbite incliné autour de l'axe gauche-droite.
    return [x, -z * Math.sin(i), z * Math.cos(i)];
  });
  const mMain = bodyMass('star', main);
  const masses = companions.map((c) => bodyMass(c.kind, c.params));
  const total = mMain + masses.reduce((s, m) => s + m, 0);
  const shift = [0, 1, 2].map((k) => -rel.reduce((s, r, j) => s + r[k] * masses[j], 0) / total) as Vec3;
  const add = (r: Vec3): Vec3 => [r[0] + shift[0], r[1] + shift[1], r[2] + shift[2]];
  return { main: shift, companions: rel.map(add) };
}

/** Rayon englobant du système (étoile principale = 1), toutes positions de l'orbite comprises. */
export function systemExtent(main: StarParams, companions: Companion[]): number {
  return companions.reduce((m, c) => Math.max(m, companionDistance(c, main) + companionRadius(c, main)), 1);
}

/** Positions proposées aux compagnons ajoutés : l'un à droite, l'autre à gauche, un peu en arrière. */
const ORBITS = [20, 160];

/**
 * Nouveau compagnon, au-delà des compagnons existants. Étoile : une naine orange, puis une naine
 * rouge, plus petites que l'étoile principale. Trou noir : stellaire (10 soleils), disque doré.
 * `base` est la fiche par défaut du type (fournie par l'appelant).
 */
export function newCompanion(main: StarParams & { companions: Companion[] }, kind: 'star', base: StarParams, name: string, seed: number): Companion;
export function newCompanion(main: StarParams & { companions: Companion[] }, kind: 'blackhole', base: BlackholeParams, name: string, seed: number): Companion;
export function newCompanion(main: StarParams & { companions: Companion[] }, kind: CompanionKind, base: StarParams | BlackholeParams, name: string, seed: number): Companion {
  const n = main.companions.length;
  const outer = main.companions.reduce((m, c) => Math.max(m, companionDistance(c, main) + companionRadius(c, main)), 1);
  const orbit: CompanionOrbit = { name, distance: 0, orbit: ORBITS[n % ORBITS.length], inclination: 12, speed: 1 };
  let c: Companion;
  if (kind === 'star') {
    const p = structuredClone(base) as StarParams & { companions?: Companion[] };
    p.seed = seed;
    p.temperature = n === 0 ? 4400 : 3200;
    p.radiusSolar = +Math.max(0.05, main.radiusSolar * (n === 0 ? 0.55 : 0.35)).toFixed(2);
    p.surface = { ...p.surface, spots: n === 0 ? 0.4 : 0.6 };
    p.companions = [];
    c = { ...orbit, kind, params: p };
  } else {
    const p = structuredClone(base) as BlackholeParams;
    p.seed = seed;
    c = { ...orbit, kind, params: p, size: 1.5 };
  }
  const r = companionRadius(c, main);
  c.distance = +Math.min(25, n === 0 ? Math.max(4, outer + r + 2) : outer * 1.6 + r + 1).toFixed(2);
  return c;
}

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/**
 * Validation de la liste des compagnons. Les fiches sont validées par la spécification de leur type
 * (`sanitizeStar`, `sanitizeBlackhole`) ; un compagnon n'a pas de compagnons.
 */
export function sanitizeCompanions(
  input: unknown,
  sanitizeStar: (v: unknown) => StarParams,
  sanitizeBlackhole: (v: unknown) => BlackholeParams,
): Companion[] {
  if (!Array.isArray(input)) return [];
  const field = (k: (typeof COMPANION_FIELDS)[number]['key']) => COMPANION_FIELDS.find((f) => f.key === k)!;
  return input.slice(0, MAX_COMPANIONS).map((raw, i): Companion => {
    const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const src = (m.params && typeof m.params === 'object' ? m.params : {}) as Record<string, unknown>;
    const f = (k: (typeof COMPANION_FIELDS)[number]['key'], d: number) => num(m[k], field(k).min, field(k).max, d);
    const orbit: CompanionOrbit = {
      name: typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 80) : `${i + 1}`,
      distance: f('distance', 5),
      orbit: f('orbit', ORBITS[i % ORBITS.length]),
      inclination: f('inclination', 12),
      speed: f('speed', 1),
    };
    if (m.kind === 'blackhole') {
      return { ...orbit, kind: 'blackhole', params: sanitizeBlackhole(src), size: num(m.size, BLACKHOLE_SIZE.min, BLACKHOLE_SIZE.max, 1.5) };
    }
    return { ...orbit, kind: 'star', params: sanitizeStar({ ...src, companions: [] }) };
  });
}
