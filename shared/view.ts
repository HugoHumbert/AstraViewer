import { defaults, sanitize, type ObjectSpec, type Params } from './spec.ts';
import { NO_LINK, type SourceLink } from './link.ts';
import { photoSettings, type PhotoSettings } from './photo.ts';

/** Types d'objets qu'une vue peut contenir (la skybox est à part : c'est le fond). */
export const VIEW_ELEMENT_TYPES = ['planet', 'star', 'blackhole', 'galaxy', 'asteroids'] as const;
export type ViewElementType = (typeof VIEW_ELEMENT_TYPES)[number];

/**
 * Un élément de la vue : un objet complet (ses paramètres) et sa place à l'écran.
 * x, y : position du centre dans l'image, de -1 (gauche, bas) à 1 (droite, haut).
 * size : part de la hauteur de l'image couverte par le diamètre de l'objet (0,5 = la moitié).
 * Le champ d'astéroïdes est un décor autour de la caméra : x, y et size n'y servent pas.
 */
export interface ViewElement extends SourceLink {
  type: ViewElementType;
  name: string;
  params: Params;
  x: number;
  y: number;
  size: number;
}

export interface ViewScene {
  skybox: { name: string; params: Params } & SourceLink;
  elements: ViewElement[];
  /** Élément qui éclaire la scène (une étoile), sinon la direction réglée dans `light`. */
  lightFrom: number;
  /** Réglages photo propres à la vue (une vue = un plan) ; absents : ceux du panneau, communs à tout. */
  photo?: PhotoSettings;
}

/** Bornes de composition. */
export const VIEW_LIMITS = { x: 1.6, y: 1.2, sizeMin: 0.01, sizeMax: 3, elements: 8 };

const str = (v: unknown, n = 80) => (typeof v === 'string' ? v.slice(0, n) : null);

/** Lien vers l'original (objet de la bibliothèque d'où vient la copie). */
function sanitizeLink(src: Record<string, unknown>): SourceLink {
  return { sourceId: str(src.sourceId), sourceUpdatedAt: str(src.sourceUpdatedAt, 40), sourceHash: str(src.sourceHash, 16) };
}

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** Validation de la composition ; les paramètres de chaque objet sont validés par leur propre spécification. */
function makeSceneSanitizer(specs: Record<string, ObjectSpec>) {
  return (input: unknown): ViewScene => {
    const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const sky = (src.skybox && typeof src.skybox === 'object' ? src.skybox : {}) as Record<string, unknown>;
    const rawElements = Array.isArray(src.elements) ? src.elements : [];
    const elements: ViewElement[] = [];
    for (const raw of rawElements.slice(0, VIEW_LIMITS.elements)) {
      const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const type = e.type as ViewElementType;
      if (!VIEW_ELEMENT_TYPES.includes(type)) continue;
      elements.push({
        type,
        name: typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 80) : specs[type].label,
        params: sanitize(specs[type], e.params),
        x: clamp(e.x, -VIEW_LIMITS.x, VIEW_LIMITS.x, 0),
        y: clamp(e.y, -VIEW_LIMITS.y, VIEW_LIMITS.y, 0),
        size: clamp(e.size, VIEW_LIMITS.sizeMin, VIEW_LIMITS.sizeMax, 0.3),
        ...sanitizeLink(e),
      });
    }
    // Au plus un trou noir et un champ d'astéroïdes : ils occupent tout le fond ou tout le décor.
    for (const unique of ['blackhole', 'asteroids'] as const) {
      const first = elements.findIndex((e) => e.type === unique);
      for (let i = elements.length - 1; i > first; i--) if (elements[i].type === unique) elements.splice(i, 1);
    }
    const lightFrom = Math.round(clamp(src.lightFrom, -1, elements.length - 1, -1));
    return {
      skybox: {
        name: typeof sky.name === 'string' ? sky.name.slice(0, 80) : specs.skybox.label,
        params: sanitize(specs.skybox, sky.params),
        ...sanitizeLink(sky),
      },
      elements,
      lightFrom: elements[lightFrom]?.type === 'star' ? lightFrom : -1,
      ...(src.photo && typeof src.photo === 'object' ? { photo: photoSettings(src.photo) } : {}),
    };
  };
}

/** Spécification de la vue : caméra et lumière en curseurs ; la composition est la donnée `scene`. */
export function makeViewSpec(specs: Record<string, ObjectSpec>): ObjectSpec {
  return {
    type: 'view',
    label: 'Vue',
    version: 1,
    root: [],
    groups: [
      {
        key: 'camera', label: 'Caméra',
        fields: [
          { type: 'number', key: 'fov', label: 'Champ de vision (°)', min: 15, max: 100, step: 1, default: 45, doc: 'Vertical field of view in degrees: 20-30 telephoto, flattened depth; 45 natural; 70-90 wide, dramatic' },
        ],
      },
      {
        key: 'light', label: 'Lumière',
        fields: [
          { type: 'number', key: 'azimuth', label: 'Direction (°)', min: -180, max: 180, step: 1, default: 60, doc: 'Where the light comes from when no star lights the scene: 0 = from behind the camera, 90 = from the right, -90 = from the left, 180 = from behind the objects (backlit)' },
          { type: 'number', key: 'elevation', label: 'Hauteur (°)', min: -80, max: 80, step: 1, default: 15, doc: 'Light elevation: positive = from above' },
          { type: 'color', key: 'color', label: 'Couleur', default: '#ffffff', doc: 'Color of the light on the objects (white = neutral). Use the color of the lit star for coherence: warm orange #ffb46b for a red dwarf, pale yellow #fff4e0 for a Sun-like star, cold blue #b8ccff for a blue giant' },
        ],
      },
    ],
    extra: {
      key: 'scene',
      default: (): ViewScene => ({ skybox: { name: specs.skybox.label, params: defaults(specs.skybox), ...NO_LINK }, elements: [], lightFrom: -1 }),
      sanitize: makeSceneSanitizer(specs),
    },
  };
}

export interface ViewParams {
  camera: { fov: number };
  light: { azimuth: number; elevation: number; color: string };
  scene: ViewScene;
}

/**
 * Rayon réel d'un objet d'une vue, en km (planète, étoile, disque d'un trou noir, galaxie) ; null
 * pour ce qui n'a pas de taille à l'écran (champ d'astéroïdes).
 */
export function physicalRadiusKm(type: string, params: Params): number | null {
  const p = params as Record<string, any>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  switch (type) {
    case 'planet':
      return n(p.radiusKm);
    case 'star':
      return n(p.radiusSolar) && p.radiusSolar * 695_700;
    case 'blackhole':
      // La taille à l'écran est celle du disque : rayon extérieur (en Rs) × Rs (2,95 km par masse solaire).
      return n(p.massLog10) !== null && n(p.disk?.outer) ? p.disk.outer * 2.953 * 10 ** p.massLog10 : null;
    case 'galaxy':
      return n(p.diameterKly) && p.diameterKly * 1000 * 9.461e12 / 2;
    default:
      return null;
  }
}

/**
 * Taille à l'écran d'un objet dont la fiche change (original agrandi dans la bibliothèque, puis repris) :
 * sa distance est gardée, sa taille à l'écran suit son rayon réel (avant : inchangée, agrandir une
 * planète ne se voyait pas dans la vue, signalé par Hugo).
 */
export function rescaledSize(type: string, before: Params, after: Params, size: number): number {
  const a = physicalRadiusKm(type, before);
  const b = physicalRadiusKm(type, after);
  if (!a || !b) return size;
  return Math.min(VIEW_LIMITS.sizeMax, Math.max(VIEW_LIMITS.sizeMin, size * (b / a)));
}

/** Taille à l'écran par défaut d'un objet ajouté à la main (part de la hauteur de l'image). */
const ADDED_SIZE: Record<ViewElementType, number> = { planet: 0.35, star: 0.12, blackhole: 0.3, galaxy: 0.5, asteroids: 0.3 };

/**
 * Place libre pour un objet ajouté à la main : le centre s'il est libre, sinon la première place
 * candidate qui ne recouvre aucun objet, à défaut la moins encombrée. Distances en unités de la hauteur
 * (x élargi par le format de l'image).
 */
export function freePlacement(type: ViewElementType, elements: Pick<ViewElement, 'type' | 'x' | 'y' | 'size'>[], aspect = 16 / 9) {
  const size = ADDED_SIZE[type];
  const others = elements.filter((e) => e.type !== 'asteroids');
  const spots = [[0, 0], [0.5, 0], [-0.5, 0], [0.5, 0.45], [-0.5, 0.45], [0.5, -0.45], [-0.5, -0.45], [0, 0.55], [0, -0.55]];
  let best = { x: 0, y: 0, room: -Infinity };
  for (const [x, y] of spots) {
    // Écart au bord de l'objet le plus proche (négatif : recouvrement).
    const room = Math.min(Infinity, ...others.map((e) => Math.hypot((x - e.x) * aspect, y - e.y) - e.size - size));
    if (room >= 0) return { x, y, size };
    if (room > best.room) best = { x, y, room };
  }
  return { x: best.x, y: best.y, size };
}

/**
 * Ajoute un objet à la vue (à une place libre). Un seul champ d'astéroïdes : un nouveau remplace
 * l'ancien. Renvoie l'index de l'objet, ou -1 si la vue est pleine.
 */
export function addElement(scene: ViewScene, element: Omit<ViewElement, 'x' | 'y' | 'size'>): number {
  if (element.type === 'asteroids') {
    const i = scene.elements.findIndex((e) => e.type === 'asteroids');
    if (i >= 0) {
      scene.elements[i] = { ...scene.elements[i], ...element };
      return i;
    }
  }
  if (scene.elements.length >= VIEW_LIMITS.elements) return -1;
  scene.elements.push({ ...element, ...freePlacement(element.type, scene.elements) });
  return scene.elements.length - 1;
}

/** Retire un objet de la vue ; l'étoile qui éclaire reste désignée (ou n'éclaire plus si c'est elle). */
export function removeElement(scene: ViewScene, index: number) {
  if (index < 0 || index >= scene.elements.length) return;
  scene.elements.splice(index, 1);
  if (scene.lightFrom === index) scene.lightFrom = -1;
  else if (scene.lightFrom > index) scene.lightFrom--;
}
