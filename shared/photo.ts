import { blackbody } from './star.ts';

/**
 * Réglages photographiques de l'image (panneau « Photo ») : objectif (focale, ouverture, mise au point,
 * forme du flou) et rendu (balance des blancs, vignetage, aberration chromatique, grain, halo lumineux).
 * Communs à tous les onglets et mémorisés, ou propres à une vue (`ViewScene.photo`) ; appliqués à l'affichage
 * comme aux exports d'image. Partagé : le serveur valide ceux d'une vue (`photoSettings`).
 */
export interface PhotoSettings {
  /** Focale en mm (équivalent plein format 24 × 36), null = champ de vision par défaut de l'onglet. */
  focal: number | null;
  /** Profondeur de champ (flou de ce qui est hors de la zone de netteté). */
  dof: boolean;
  /** Nombre d'ouverture f/N : petit = pupille large, zone de netteté étroite. */
  aperture: number;
  /** Mise au point automatique sur un point de l'image, ou à une distance donnée. */
  focus: 'auto' | 'manual';
  /** Point de netteté (0 à 1, x vers la droite, y vers le haut). */
  focusPoint: [number, number];
  /** Distance de mise au point manuelle, en unités de scène (mètres, voir SCENE_UNIT_MM). */
  focusDistance: number;
  /** Lamelles du diaphragme : 0 = flou rond, sinon un polygone (5 à 9 côtés). */
  blades: number;
  /** Balance des blancs (K), comme sur un appareil : 6500 = neutre, plus bas = image plus froide. */
  temperature: number;
  /** Assombrissement des bords (0 à 1). */
  vignette: number;
  /** Franges colorées vers les bords (0 à 1). */
  aberration: number;
  /** Grain (0 à 1). */
  grain: number;
  /** Halo lumineux autour des sources brillantes (bloom), 0 à 2. */
  bloom: number;
}

/** Hauteur du capteur plein format (mm) : focale et champ de vision vertical en découlent. */
export const SENSOR_HEIGHT_MM = 24;
/**
 * Échelle de la scène pour l'objectif : 1 unité = 1 m. Une planète de rayon 1 est donc une maquette de
 * 2 m : à l'échelle réelle (des milliers de km), aucune ouverture ne donnerait le moindre flou.
 */
export const SCENE_UNIT_MM = 1000;

export const FOCAL_RANGE = { min: 12, max: 400 };
export const FOCUS_RANGE = { min: 0.05, max: 1000 };
/** Ouvertures proposées (tiers de diaphragme usuels). */
export const F_STOPS = [1, 1.2, 1.4, 1.8, 2, 2.5, 2.8, 3.5, 4, 4.5, 5.6, 6.3, 8, 9, 11, 13, 16, 22];
export const BLADES = [0, 5, 6, 7, 8, 9];
/** Flou le plus large, en part de la hauteur de l'image (au-delà, le calcul serait trop lourd). */
export const MAX_COC = 0.03;

export const DEFAULT_PHOTO: PhotoSettings = {
  focal: null,
  dof: false,
  aperture: 2.8,
  focus: 'auto',
  focusPoint: [0.5, 0.5],
  focusDistance: 3,
  blades: 0,
  temperature: 6500,
  vignette: 0,
  aberration: 0,
  grain: 0,
  bloom: 0.5,
};

/** Champ de vision vertical (degrés) d'une focale (mm). */
export function fovFromFocal(mm: number): number {
  return (2 * Math.atan(SENSOR_HEIGHT_MM / 2 / mm) * 180) / Math.PI;
}

/** Focale (mm) d'un champ de vision vertical (degrés). */
export function focalFromFov(deg: number): number {
  return SENSOR_HEIGHT_MM / 2 / Math.tan((deg * Math.PI) / 360);
}

const num = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const nearest = (list: number[], v: number) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

/** Réglages valides à partir de ce qui a été mémorisé (champs manquants ou faux : valeurs par défaut). */
export function photoSettings(input: unknown): PhotoSettings {
  const s = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_PHOTO;
  const point = Array.isArray(s.focusPoint) ? s.focusPoint : d.focusPoint;
  return {
    focal: s.focal === null || s.focal === undefined ? null : num(s.focal, 50, FOCAL_RANGE.min, FOCAL_RANGE.max),
    dof: typeof s.dof === 'boolean' ? s.dof : d.dof,
    aperture: nearest(F_STOPS, num(s.aperture, d.aperture, 1, 22)),
    focus: s.focus === 'manual' ? 'manual' : 'auto',
    focusPoint: [num(point[0], 0.5, 0, 1), num(point[1], 0.5, 0, 1)],
    focusDistance: num(s.focusDistance, d.focusDistance, FOCUS_RANGE.min, FOCUS_RANGE.max),
    blades: nearest(BLADES, num(s.blades, d.blades, 0, 9)),
    temperature: num(s.temperature, d.temperature, 2500, 12000),
    vignette: num(s.vignette, d.vignette, 0, 1),
    aberration: num(s.aberration, d.aberration, 0, 1),
    grain: num(s.grain, d.grain, 0, 1),
    bloom: num(s.bloom, d.bloom, 0, 2),
  };
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/**
 * Multiplicateurs (linéaires) de la balance des blancs : une lumière de `kelvin` devient neutre, comme
 * sur un appareil (3200 K rend bleutée une scène éclairée en blanc). Luminance conservée ; 6500 K ≈ neutre.
 */
export function whiteBalance(kelvin: number): [number, number, number] {
  const ref = blackbody(6500).map(toLinear);
  const light = blackbody(kelvin).map(toLinear);
  const m = ref.map((r, i) => r / Math.max(light[i], 1e-3));
  const lum = 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];
  return [m[0] / lum, m[1] / lum, m[2] / lum];
}

/**
 * Diamètre du cercle de flou (en pixels d'une image de `heightPx` de haut) d'un point à `distance` (unités
 * de scène, Infinity permis) quand la mise au point est à `focus` : optique mince, signé (positif derrière
 * le plan de netteté), borné à MAX_COC. Même formule que le shader (DofPass).
 */
export function cocPixels(distance: number, focus: number, focalMm: number, aperture: number, heightPx: number): number {
  const f = focalMm;
  const invZ = 1 / (distance * SCENE_UNIT_MM);
  const invF = Math.min(1 / (focus * SCENE_UNIT_MM), 0.5 / f);
  const coc = ((f / aperture) * f * (invF - invZ)) / (1 - f * invF);
  const max = MAX_COC * heightPx;
  return Math.min(max, Math.max(-max, (coc / SENSOR_HEIGHT_MM) * heightPx));
}
