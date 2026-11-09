import type { ObjectSpec, Params } from './spec.ts';

const hasArms = (p: Params) => p.shape === 'spiral' || p.shape === 'barred';
const isBarred = (p: Params) => p.shape === 'barred';
const isElliptical = (p: Params) => p.shape === 'elliptical';
const hasDisk = (p: Params) => p.shape !== 'elliptical';

/**
 * Galaxie vue de l'extérieur : disque d'étoiles et de gaz (bras spiraux, barre, poussière, nébuleuses),
 * bulbe central, ou ellipsoïde pour une elliptique. Rayon du disque = 1 en unités de scène.
 */
export const galaxySpec: ObjectSpec = {
  type: 'galaxy',
  label: 'Galaxie',
  version: 1,
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 1977, doc: 'Random seed; change it for a different layout with the same style' },
    {
      type: 'enum', key: 'shape', label: 'Forme', default: 'spiral',
      doc: 'spiral = disk with spiral arms (Milky Way, Andromeda, M51); barred = spiral arms starting from a central bar (NGC 1300); elliptical = smooth reddish ellipsoid of old stars, no arms nor dust (M87); irregular = clumpy disorganized cloud of stars and gas (Magellanic Clouds)',
      options: [
        { value: 'spiral', label: 'Spirale' },
        { value: 'barred', label: 'Spirale barrée' },
        { value: 'elliptical', label: 'Elliptique' },
        { value: 'irregular', label: 'Irrégulière' },
      ],
    },
    { type: 'number', key: 'diameterKly', label: 'Diamètre (milliers d’années-lumière)', min: 1, max: 500, step: 1, default: 100, doc: 'Physical diameter in thousands of light-years (Milky Way 100, Andromeda 220, Magellanic Cloud 14); used for scale in scenes', help: 'controls.scaleNote' },
  ],
  categories: [
    { key: 'form', label: 'Forme' },
    { key: 'matter', label: 'Étoiles et poussière' },
  ],
  groups: [
    {
      key: 'arms', label: 'Bras spiraux', visibleIf: hasArms, category: 'form',
      fields: [
        { type: 'int', key: 'count', label: 'Nombre de bras', min: 1, max: 6, default: 2, doc: 'Number of spiral arms (2 typical, 4 for a flocculent multi-arm look)' },
        { type: 'number', key: 'twist', label: 'Enroulement', min: 0, max: 1, step: 0.01, default: 0.55, doc: 'How tightly the arms wind around the center: 0 = open, almost straight; 1 = tightly wound' },
        { type: 'number', key: 'width', label: 'Largeur', min: 0.05, max: 1, step: 0.01, default: 0.45, doc: 'Width of the arms' },
        { type: 'number', key: 'contrast', label: 'Contraste', min: 0, max: 1, step: 0.01, default: 0.75, doc: 'Arms versus the space between them: 0 = smooth disk, 1 = arms only' },
        { type: 'number', key: 'chaos', label: 'Irrégularité', min: 0, max: 1, step: 0.01, default: 0.35, doc: 'Broken, branching, ragged arms (0 = perfect spiral)' },
      ],
    },
    {
      key: 'bar', label: 'Barre', visibleIf: isBarred, category: 'form',
      fields: [
        { type: 'number', key: 'length', label: 'Longueur', min: 0.1, max: 0.7, step: 0.01, default: 0.35, doc: 'Half-length of the central bar, as a fraction of the galaxy radius' },
        { type: 'number', key: 'width', label: 'Épaisseur', min: 0.03, max: 0.3, step: 0.01, default: 0.1, doc: 'Width of the bar' },
      ],
    },
    {
      key: 'disk', label: 'Disque', visibleIf: hasDisk, category: 'form',
      fields: [
        { type: 'number', key: 'thickness', label: 'Épaisseur', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Thickness of the disk seen edge-on (0 = razor thin)' },
        { type: 'number', key: 'extent', label: 'Étendue', min: 0.2, max: 1, step: 0.01, default: 0.5, doc: 'How far the light spreads toward the edge: 0.2 = concentrated near the center, 1 = bright to the rim' },
      ],
    },
    {
      key: 'elliptical', label: 'Ellipsoïde', visibleIf: isElliptical, category: 'form',
      fields: [
        { type: 'number', key: 'flattening', label: 'Aplatissement', min: 0, max: 0.8, step: 0.01, default: 0.35, doc: 'Flattening of the ellipsoid: 0 = round (E0), 0.7 = very elongated (E7)' },
        { type: 'number', key: 'concentration', label: 'Concentration', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'How much the light is concentrated in the center' },
      ],
    },
    {
      key: 'core', label: 'Bulbe central', category: 'form',
      fields: [
        { type: 'number', key: 'size', label: 'Taille', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Size of the bright central bulge' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0, max: 3, step: 0.01, default: 1.2, random: [0.6, 1.5], doc: 'Brightness of the bulge' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#ffd59a', doc: 'Bulge color: old stars are yellow-orange' },
      ],
    },
    {
      key: 'stars', label: 'Étoiles', category: 'matter',
      fields: [
        { type: 'number', key: 'amount', label: 'Quantité', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Number of individual stars sparkling over the glow; 0 = glow only' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0, max: 3, step: 0.01, default: 1, random: [0.6, 1.3], doc: 'Overall brightness of the galaxy' },
        { type: 'color', key: 'young', label: 'Couleur des bras', default: '#a8c6ff', doc: 'Color of the young stars in the arms (blue-white)' },
        { type: 'color', key: 'old', label: 'Couleur du disque', default: '#ffe4c2', doc: 'Color of the older stars between the arms (warm white)' },
      ],
    },
    {
      key: 'nebulae', label: 'Nébuleuses', visibleIf: hasDisk, category: 'matter',
      fields: [
        { type: 'number', key: 'amount', label: 'Quantité', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Pink star-forming regions dotting the arms' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#ff5f9e', doc: 'Color of the star-forming regions (hydrogen: pink-red)' },
      ],
    },
    {
      key: 'dust', label: 'Poussière', visibleIf: hasDisk, category: 'matter',
      fields: [
        { type: 'number', key: 'amount', label: 'Quantité', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Dark dust lanes along the arms; very visible when the galaxy is seen edge-on' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#6b4630', doc: 'Tint of the light seen through the dust (brown)' },
      ],
    },
    {
      key: 'orientation', label: 'Orientation', category: 'form',
      fields: [
        { type: 'number', key: 'tilt', label: 'Inclinaison (°)', min: 0, max: 90, step: 1, default: 55, doc: 'Initial viewing angle: 90 = seen face-on (from above), 0 = edge-on' },
        { type: 'number', key: 'speed', label: 'Rotation', min: 0, max: 2, step: 0.01, default: 0.3, doc: 'Rotation speed of the galaxy in the viewer' },
      ],
    },
  ],
};

export interface GalaxyParams {
  seed: number;
  shape: 'spiral' | 'barred' | 'elliptical' | 'irregular';
  diameterKly: number;
  arms: { count: number; twist: number; width: number; contrast: number; chaos: number };
  bar: { length: number; width: number };
  disk: { thickness: number; extent: number };
  elliptical: { flattening: number; concentration: number };
  core: { size: number; brightness: number; color: string };
  stars: { amount: number; brightness: number; young: string; old: string };
  nebulae: { amount: number; color: string };
  dust: { amount: number; color: string };
  orientation: { tilt: number; speed: number };
}

/** Nombre d'étoiles en points pour une quantité donnée (au plus 160 000). */
export function galaxyStarCount(p: GalaxyParams): number {
  return Math.round(160000 * p.stars.amount ** 1.5);
}

/**
 * Tangente de l'angle d'enroulement des bras (spirale logarithmique r = e^(θ·tan φ)) : de 50°
 * (bras ouverts) à 8° (bras serrés).
 */
export function armPitch(twist: number): number {
  const deg = 50 - 42 * Math.min(1, Math.max(0, twist));
  return Math.tan((deg * Math.PI) / 180);
}

/** Demi-hauteur caractéristique du disque (rayon du disque = 1). */
export function diskHeight(p: GalaxyParams): number {
  return 0.006 + 0.05 * p.disk.thickness;
}

/** Rayon du bulbe central (rayon du disque = 1). */
export function bulgeRadius(p: GalaxyParams): number {
  return 0.03 + 0.3 * p.core.size;
}

/** Demi-côté de la carte vue de dessus (rayon du disque = 1), le même que dans le shader. */
export const MAP_HALF = 1.25;

export interface GalaxyStars {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
}

/** Tirage gaussien (Box-Muller). */
const gauss = (rand: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());

/**
 * Étoiles en points, tirées d'après la carte du disque (`map` : RGBA, `size` × `size`, émission et
 * poussière, comme dans le shader) : elles tombent donc sur les bras. Une part va au bulbe ; une
 * elliptique les répartit dans son ellipsoïde. Les étoiles prises dans la poussière sont plus sombres.
 * `core` et `old` : couleurs linéaires du bulbe et des vieilles étoiles.
 */
export function sampleGalaxyStars(
  p: GalaxyParams,
  map: Float32Array | null,
  size: number,
  count: number,
  rand: () => number,
  core: [number, number, number],
  old: [number, number, number],
): GalaxyStars {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  // Répartition cumulée des pixels de la carte, d'après leur luminosité.
  let cdf: Float64Array | null = null;
  if (map && p.shape !== 'elliptical') {
    cdf = new Float64Array(size * size);
    let acc = 0;
    for (let i = 0; i < size * size; i++) {
      acc += Math.max(0, map[i * 4] + map[i * 4 + 1] + map[i * 4 + 2]);
      cdf[i] = acc;
    }
    if (acc <= 0) cdf = null;
  }
  const h = diskHeight(p);
  const rb = bulgeRadius(p);
  const bulgeShare = cdf ? Math.min(0.6, 0.1 + 0.2 * p.core.size * p.core.brightness) : 1;
  for (let i = 0; i < count; i++) {
    let x: number, y: number, z: number;
    let c: [number, number, number];
    let dim = 1;
    if (!cdf || rand() < bulgeShare) {
      // Bulbe (ou elliptique) : nuage gaussien aplati, plus serré au centre.
      const elliptical = p.shape === 'elliptical';
      const s = elliptical ? (0.12 + 0.3 * (1 - p.elliptical.concentration)) * (rand() < 0.5 ? 0.6 : 1.6) : rb * (rand() < 0.6 ? 0.5 : 1.1);
      const flat = elliptical ? 1 - p.elliptical.flattening : 0.7;
      x = gauss(rand) * s;
      y = gauss(rand) * s * flat;
      z = gauss(rand) * s;
      c = elliptical ? [old[0] * 0.4 + core[0] * 0.6, old[1] * 0.4 + core[1] * 0.6, old[2] * 0.4 + core[2] * 0.6] : core;
    } else {
      // Pixel de la carte tiré selon sa luminosité (recherche dichotomique), position au hasard dedans.
      const target = rand() * cdf[cdf.length - 1];
      let lo = 0;
      let hi = cdf.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cdf[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      const px = lo % size;
      const py = Math.floor(lo / size);
      x = ((px + rand()) / size * 2 - 1) * MAP_HALF;
      z = ((py + rand()) / size * 2 - 1) * MAP_HALF;
      const r = Math.hypot(x, z);
      const hr = h * (1 + 0.5 * Math.min(1, Math.max(0, (r - 0.3) / 0.7)));
      // Hauteur : loi de Laplace (profil exponentiel du disque).
      y = -Math.log(Math.max(1e-9, rand())) * hr * (rand() < 0.5 ? -1 : 1);
      const k = lo * 4;
      const peak = Math.max(map![k], map![k + 1], map![k + 2], 1e-6);
      c = [map![k] / peak, map![k + 1] / peak, map![k + 2] / peak];
      dim = Math.exp(-map![k + 3] * 1.2);
    }
    // Quelques étoiles très brillantes, beaucoup de faibles ; teinte légèrement variée.
    const bright = (0.08 + 1.6 * rand() ** 10) * dim * (p.shape === 'elliptical' ? 0.5 : 1);
    const warm = (rand() - 0.5) * 0.25;
    positions.set([x, y, z], i * 3);
    colors.set([c[0] * (1 + warm) * bright, c[1] * bright, c[2] * (1 - warm) * bright], i * 3);
    sizes[i] = 1 + 1.6 * rand() ** 4;
  }
  return { positions, colors, sizes };
}
