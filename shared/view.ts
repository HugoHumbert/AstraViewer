import { defaults, sanitize, type ObjectSpec, type Params } from './spec.ts';

/** Types d'objets qu'une vue peut contenir (la skybox est à part : c'est le fond). */
export const VIEW_ELEMENT_TYPES = ['planet', 'star', 'blackhole', 'asteroids'] as const;
export type ViewElementType = (typeof VIEW_ELEMENT_TYPES)[number];

/**
 * Un élément de la vue : un objet complet (ses paramètres) et sa place à l'écran.
 * x, y : position du centre dans l'image, de -1 (gauche, bas) à 1 (droite, haut).
 * size : part de la hauteur de l'image couverte par le diamètre de l'objet (0,5 = la moitié).
 * Le champ d'astéroïdes est un décor autour de la caméra : x, y et size n'y servent pas.
 */
export interface ViewElement {
  type: ViewElementType;
  name: string;
  params: Params;
  x: number;
  y: number;
  size: number;
  /** Objet de la bibliothèque d'où il vient (pour information ; les paramètres sont copiés). */
  sourceId: string | null;
}

export interface ViewScene {
  skybox: { name: string; params: Params; sourceId: string | null };
  elements: ViewElement[];
  /** Élément qui éclaire la scène (une étoile), sinon la direction réglée dans `light`. */
  lightFrom: number;
}

/** Bornes de composition. */
export const VIEW_LIMITS = { x: 1.6, y: 1.2, sizeMin: 0.01, sizeMax: 3, elements: 8 };

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** Validation de la composition ; les paramètres de chaque objet sont validés par leur propre spécification. */
export function makeSceneSanitizer(specs: Record<string, ObjectSpec>) {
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
        sourceId: typeof e.sourceId === 'string' ? e.sourceId.slice(0, 80) : null,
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
        sourceId: typeof sky.sourceId === 'string' ? sky.sourceId.slice(0, 80) : null,
      },
      elements,
      lightFrom: elements[lightFrom]?.type === 'star' ? lightFrom : -1,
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
        ],
      },
    ],
    extra: {
      key: 'scene',
      default: (): ViewScene => ({ skybox: { name: specs.skybox.label, params: defaults(specs.skybox), sourceId: null }, elements: [], lightFrom: -1 }),
      sanitize: makeSceneSanitizer(specs),
    },
  };
}

export interface ViewParams {
  camera: { fov: number };
  light: { azimuth: number; elevation: number };
  scene: ViewScene;
}
