// Adaptation à la configuration : niveau de qualité d'affichage, capacités d'export et
// résolution dynamique. Logique pure (sans WebGL) pour pouvoir la tester.

export type QualityLevel = 'low' | 'medium' | 'high';
export const QUALITY_LEVELS: QualityLevel[] = ['low', 'medium', 'high'];

/** Réglages d'affichage. Changent avec le niveau choisi (automatique ou forcé). */
export interface DisplayProfile {
  level: QualityLevel;
  /** Densité de pixels maximale (les écrans plus denses sont rendus à cette densité). */
  maxPixelRatio: number;
  /** Échantillons d'anticrénelage MSAA (0 = aucun). */
  msaa: number;
  shadowMapSize: number;
  /** Largeur des textures de planète en aperçu, et pendant un glissement de curseur. */
  planetPreview: number;
  planetDraft: number;
  /** Paliers des textures de la planète affichée selon sa taille à l'écran (`planetLodWidth`). */
  planetMin: number;
  planetMax: number;
  /** Ciel calculé à chaque image (net) plutôt que lu dans un panorama précalculé. */
  skyLive: boolean;
  /** Largeur du panorama précalculé quand le ciel n'est pas calculé en direct. */
  skyPanorama: number;
  /** Trou noir : nombre maximal d'étapes par rayon et taille des faces de la cubemap du ciel. */
  blackholeSteps: number;
  blackholeCube: number;
  /** Trou noir : relief des disques perturbés allégé (moins d'octaves, pas plus longs). */
  blackholeReliefLite: boolean;
  /** Planètes : nuages volumétriques allégés (moins de pas, moins d'octaves). */
  cloudVolumeLite: boolean;
  /** Astéroïdes : rochers affichés au plus ; détail (icosphère 1 à 5) des gros, moyens et petits rochers. */
  asteroidMax: number;
  asteroidDetail: [number, number, number];
  /** Galaxie : taille de la carte vue de dessus et pas du lancer de rayons. */
  galaxyMap: number;
  galaxySteps: number;
  /** Résolution du halo lumineux (bloom) affiché, par rapport à l'image. */
  bloomScale: number;
}

/** Capacités d'export : dépendent de la machine (mémoire, limites GPU), pas du niveau d'affichage. */
export interface ExportProfile {
  planetTextures: number;
  /** Échantillons MSAA des captures d'image. */
  msaa: number;
  imageSupersample: number;
  skyPanorama: number;
}

export const DISPLAY_PROFILES: Record<QualityLevel, DisplayProfile> = {
  low: {
    level: 'low', maxPixelRatio: 1, msaa: 0, shadowMapSize: 1024,
    planetPreview: 1024, planetDraft: 512, planetMin: 1024, planetMax: 2048, skyLive: false, skyPanorama: 2048,
    blackholeSteps: 200, blackholeCube: 1024, blackholeReliefLite: true, cloudVolumeLite: true,
    asteroidMax: 3000, asteroidDetail: [3, 2, 1],
    galaxyMap: 1024, galaxySteps: 48, bloomScale: 0.5,
  },
  medium: {
    level: 'medium', maxPixelRatio: 1.5, msaa: 2, shadowMapSize: 2048,
    planetPreview: 2048, planetDraft: 512, planetMin: 1024, planetMax: 4096, skyLive: false, skyPanorama: 4096,
    blackholeSteps: 320, blackholeCube: 1536, blackholeReliefLite: false, cloudVolumeLite: false,
    asteroidMax: 8000, asteroidDetail: [4, 3, 1],
    galaxyMap: 2048, galaxySteps: 80, bloomScale: 0.5,
  },
  high: {
    level: 'high', maxPixelRatio: 2, msaa: 4, shadowMapSize: 2048,
    planetPreview: 4096, planetDraft: 1024, planetMin: 1024, planetMax: 8192, skyLive: true, skyPanorama: 4096,
    blackholeSteps: 500, blackholeCube: 2048, blackholeReliefLite: false, cloudVolumeLite: false,
    asteroidMax: 20000, asteroidDetail: [5, 4, 2],
    galaxyMap: 2048, galaxySteps: 128, bloomScale: 1,
  },
};

const EXPORT_PROFILES: Record<QualityLevel, ExportProfile> = {
  // Les panoramas sont rendus par bandes : même une petite machine peut sortir du 8K.
  low: { planetTextures: 4096, msaa: 2, imageSupersample: 1, skyPanorama: 8192 },
  medium: { planetTextures: 8192, msaa: 4, imageSupersample: 2, skyPanorama: 8192 },
  high: { planetTextures: 8192, msaa: 4, imageSupersample: 2, skyPanorama: 8192 },
};

export interface DeviceInfo {
  /** Nom de la carte graphique donné par le navigateur (peut être vide ou générique). */
  gpu: string;
  maxTextureSize: number;
  /** Écran tactile ou petit écran. */
  mobile: boolean;
  /** Mémoire de l'appareil en Go (navigator.deviceMemory, Chrome seulement ; plafonné à 8). */
  deviceMemory?: number;
}

/**
 * Cartes dédiées et puces Apple puissantes. Firefox remplace le vrai nom par un modèle générique
 * d'une petite liste (« GeForce GTX 980 », « Radeon R9 200 Series ») : on les compte comme dédiées.
 */
const STRONG = /\b(rtx|gtx \d{3,4}|quadro|radeon rx|radeon pro|radeon r9|arc a[3-9]|apple m\d (pro|max|ultra))\b/i;
/** Cartes NVIDIA d'entrée de gamme (MX, GT) : pas de niveau haut. */
const WEAK_NVIDIA = /\b(mx\s?\d{3}|gt \d{3,4})\b/i;
/** Rendu logiciel : inutilisable pour ce genre de shaders. */
const SOFTWARE = /swiftshader|llvmpipe|software|microsoft basic render/i;
/** Puces intégrées de PC portables. */
const INTEGRATED = /intel|\buhd\b|iris|radeon\(tm\) graphics|vega \d+ graphics|radeon graphics/i;
/** GPU mobiles récents capables du niveau moyen. */
const STRONG_MOBILE = /apple gpu|apple a1[5-9]|adreno \(tm\) (6[5-9]\d|7\d\d|8\d\d)|adreno (6[5-9]\d|7\d\d|8\d\d)|immortalis|mali-g7[1-9]|mali-g[6-9]\d\d/i;

/** Le nom de carte permet-il de conclure ? (vide, générique ou masqué par le navigateur : non) */
export function gpuNameRecognized(gpu: string): boolean {
  return SOFTWARE.test(gpu) || STRONG.test(gpu) || WEAK_NVIDIA.test(gpu) || INTEGRATED.test(gpu) || STRONG_MOBILE.test(gpu) || /apple m\d|mali|adreno|powervr/i.test(gpu);
}

/**
 * Niveau d'après la mesure de `benchmarkGpu` (ms par passe). Repères : RTX 5080 ≈ 0,2 ms,
 * rendu logiciel ≈ 26 ms ; Iris Xe ≈ 5 ms et UHD 620 ≈ 20 ms d'après leur puissance théorique.
 */
function levelFromBenchmark(ms: number): QualityLevel {
  if (ms < 1.5) return 'high';
  if (ms < 8) return 'medium';
  return 'low';
}

/** Nom lisible de la carte : « NVIDIA GeForce RTX 5080 » plutôt que la chaîne ANGLE complète. */
export function gpuLabel(gpu: string): string {
  const angle = /^ANGLE \(([^,]*),\s*([^,(]*?)(\s*\(0x[0-9a-f]+\))?\s*(Direct3D|OpenGL|Vulkan|Metal|,|\))/i.exec(gpu);
  return (angle ? angle[2] : gpu).trim();
}

/**
 * Niveau d'affichage recommandé. Quand le nom de la carte ne permet pas de conclure, la mesure
 * de performance `benchMs` (si fournie) décide.
 */
export function resolveLevel(d: DeviceInfo, benchMs?: number): QualityLevel {
  if (benchMs !== undefined && !gpuNameRecognized(d.gpu)) {
    const measured = levelFromBenchmark(benchMs);
    // La mémoire et le mobile restent des plafonds.
    const cap = detectLevel({ ...d, gpu: 'NVIDIA GeForce RTX' });
    return QUALITY_LEVELS[Math.min(QUALITY_LEVELS.indexOf(measured), QUALITY_LEVELS.indexOf(cap))];
  }
  return detectLevel(d);
}

/** Niveau d'affichage recommandé d'après le seul nom de la carte et les limites de l'appareil. */
export function detectLevel(d: DeviceInfo): QualityLevel {
  if (SOFTWARE.test(d.gpu) || d.maxTextureSize < 8192) return 'low';
  if (d.deviceMemory !== undefined && d.deviceMemory < 4) return 'low';
  if (d.mobile) return STRONG_MOBILE.test(d.gpu) ? 'medium' : 'low';
  if (WEAK_NVIDIA.test(d.gpu)) return 'medium';
  if (STRONG.test(d.gpu)) return 'high';
  if (/apple m\d/i.test(d.gpu)) return 'medium';
  if (INTEGRATED.test(d.gpu)) return /iris\(r\) xe|iris xe|arc/i.test(d.gpu) ? 'medium' : 'low';
  // Carte inconnue sur ordinateur : prudence raisonnable.
  return 'medium';
}

/** Capacités d'export de la machine (indépendantes du niveau forcé à l'écran). */
export function exportProfile(d: DeviceInfo, level: QualityLevel = detectLevel(d)): ExportProfile {
  const p = { ...EXPORT_PROFILES[level] };
  // Les textures d'export ne peuvent pas dépasser la limite du GPU.
  p.planetTextures = Math.min(p.planetTextures, d.maxTextureSize);
  p.skyPanorama = Math.min(p.skyPanorama, d.maxTextureSize);
  return p;
}

/**
 * Niveau de détail des textures d'une planète, comme dans les jeux vidéo : la largeur (puissance de 2,
 * entre `min` et `max`) suit le diamètre de la planète à l'écran (pixels réels), environ un texel par pixel
 * au centre du disque (la face visible couvre la moitié de la largeur). Hystérésis : on monte dès que le
 * palier ne suffit plus, on ne redescend que bien en deçà (moins de 40 %), pour ne pas recalculer sans cesse
 * autour d'un seuil.
 */
export function planetLodWidth(diameterPx: number, current: number, min: number, max: number): number {
  const needed = 2 * Math.max(diameterPx, 1);
  const tier = 2 ** Math.ceil(Math.log2(needed));
  let width = current;
  if (needed > current || needed < current * 0.4) width = tier;
  return Math.min(max, Math.max(min, width));
}

/**
 * Résolution dynamique : réduit l'échelle de rendu quand les images ralentissent, la remonte
 * quand il y a de la marge. Décisions espacées pour ne pas osciller.
 */
export class DynamicResolution {
  scale = 1;
  private avg = 1000 / 60;
  private sinceChange = 0;
  private fastFor = 0;

  constructor(
    private readonly opts = { minScale: 0.5, slowMs: 1000 / 40, fastMs: 1000 / 55, settleMs: 1500, upAfterMs: 4000 },
  ) {}

  /** À appeler à chaque image avec sa durée ; renvoie true si l'échelle a changé. */
  frame(dtMs: number): boolean {
    // Onglet en arrière-plan, pause, rechargement : ces intervalles ne mesurent pas le GPU.
    if (dtMs <= 0 || dtMs > 250) return false;
    this.avg += (dtMs - this.avg) * 0.08;
    this.sinceChange += dtMs;
    this.fastFor = this.avg < this.opts.fastMs ? this.fastFor + dtMs : 0;
    if (this.sinceChange < this.opts.settleMs) return false;

    if (this.avg > this.opts.slowMs && this.scale > this.opts.minScale) {
      this.scale = Math.max(this.opts.minScale, Math.round(this.scale * 0.8 * 100) / 100);
      return this.changed();
    }
    if (this.fastFor > this.opts.upAfterMs && this.scale < 1) {
      this.scale = Math.min(1, Math.round((this.scale / 0.85) * 100) / 100);
      return this.changed();
    }
    return false;
  }

  reset() {
    this.scale = 1;
    this.changed();
  }

  private changed() {
    this.sinceChange = 0;
    this.fastFor = 0;
    // Après un changement, la moyenne repart d'une valeur neutre.
    this.avg = (this.opts.slowMs + this.opts.fastMs) / 2;
    return true;
  }
}
