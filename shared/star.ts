import { defaults, sanitize, type ObjectSpec } from './spec.ts';
import { random } from './moons.ts';
import { blackholeSpec, type BlackholeParams } from './blackhole.ts';
import { newCompanion, sanitizeCompanions, type Companion } from './companions.ts';

export const starSpec: ObjectSpec = {
  type: 'star',
  label: 'Étoile',
  version: 1,
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 777, doc: 'Random seed; change it for a different surface layout with the same style' },
    { type: 'number', key: 'temperature', label: 'Température (K)', min: 1800, max: 40000, step: 50, default: 5800, random: [2600, 16000], doc: 'Surface temperature in kelvin, sets the color: red dwarf 3000, orange 4500, Sun 5800, white 9000, blue giant 20000-40000' },
    { type: 'number', key: 'radiusSolar', label: 'Rayon (soleils)', min: 0.05, max: 1500, step: 0.05, default: 1, doc: 'Physical radius in solar radii (red dwarf 0.3, Sun 1, blue giant 10, red supergiant 500-1000); used for scale in scenes', help: 'controls.scaleNote' },
  ],
  categories: [
    { key: 'body', label: 'Étoile' },
    { key: 'activity', label: 'Couronne et éruptions' },
    { key: 'system', label: 'Système', extra: true },
  ],
  groups: [
    {
      key: 'look', label: 'Couleur et éclat', category: 'body',
      fields: [
        { type: 'color', key: 'tint', label: 'Couleur', default: '#ffffff', initial: '#ffc46b', doc: 'Star color: white (#ffffff) keeps the physical temperature color; any other color replaces it, the more saturated the stronger. A new star starts golden (#ffc46b, artistic)', note: 'controls.tintNote' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0.2, max: 5, step: 0.01, default: 1, random: [0.7, 1.4], doc: 'Overall brightness of the star; above 1.5 the disk saturates to white' },
        { type: 'number', key: 'limbDarkening', label: 'Assombrissement du bord', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Darker, redder edge of the disk (0.6 for the Sun)' },
      ],
    },
    {
      key: 'surface', label: 'Surface', category: 'body',
      fields: [
        { type: 'number', key: 'granulation', label: 'Granulation', min: 0, max: 1, step: 0.01, default: 0.2, doc: 'Contrast of convection cells (boiling surface); 0.1-0.3 typical, 0.6+ = strongly mottled' },
        { type: 'number', key: 'cellSize', label: 'Taille des cellules', min: 0.2, max: 3, step: 0.01, default: 1, doc: 'Size of convection cells; giants have huge cells (2-3)' },
        { type: 'number', key: 'spots', label: 'Taches', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Amount of dark starspots in mid latitudes; 0 = quiet star' },
        { type: 'number', key: 'turbulence', label: 'Turbulence', min: 0, max: 2, step: 0.01, default: 0.8, doc: 'Swirly plasma flows on the surface' },
        { type: 'number', key: 'speed', label: 'Animation', min: 0, max: 2, step: 0.01, default: 0.5, doc: 'Speed of the boiling surface animation in the viewer' },
      ],
    },
    {
      key: 'corona', label: 'Couronne', category: 'activity',
      fields: [
        { type: 'number', key: 'intensity', label: 'Intensité', min: 0, max: 3, step: 0.01, default: 1, random: [0.5, 1.5], doc: 'Brightness of the glowing corona around the star' },
        { type: 'number', key: 'size', label: 'Étendue', min: 1.2, max: 6, step: 0.01, default: 2.5, doc: 'Corona extent in star radii' },
        { type: 'number', key: 'streamers', label: 'Jets coronaux', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Radial streamers and rays in the corona' },
        { type: 'number', key: 'prominences', label: 'Protubérances', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'Flame-like plasma arcs on the edge of the disk' },
      ],
    },
    {
      key: 'eruptions', label: 'Éruptions', category: 'activity',
      fields: [
        { type: 'int', key: 'count', label: 'Nombre', min: 0, max: 12, default: 3, doc: 'Solar flares: arcs of glowing plasma rising from active regions and following magnetic loops; 0 = quiet star, 2-4 typical, 8+ = very active star' },
        { type: 'number', key: 'height', label: 'Hauteur', min: 0.05, max: 1.5, step: 0.01, default: 0.4, doc: 'Height of the arcs above the surface, in star radii (0.3-0.5 typical, 1+ = huge eruption)' },
        { type: 'number', key: 'span', label: 'Écartement des pieds', min: 0.05, max: 0.8, step: 0.01, default: 0.25, doc: 'Distance between the two feet of an arc on the surface, in star radii' },
        { type: 'number', key: 'thickness', label: 'Épaisseur', min: 0.2, max: 3, step: 0.01, default: 1, doc: 'Thickness of the plasma strands' },
        { type: 'number', key: 'intensity', label: 'Intensité', min: 0, max: 3, step: 0.01, default: 1, random: [0.5, 1.5], doc: 'Brightness of the arcs' },
        { type: 'number', key: 'flash', label: 'Flashs à la surface', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Bright flare kernels on the surface at the feet of the arcs' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#ff6a3c', doc: 'Plasma color (hydrogen H-alpha: red-orange #ff6a3c; hotter: yellow-white)' },
      ],
    },
  ],
};

export interface StarParams {
  seed: number;
  temperature: number;
  radiusSolar: number;
  look: { tint: string; brightness: number; limbDarkening: number };
  surface: { granulation: number; cellSize: number; spots: number; turbulence: number; speed: number };
  corona: { intensity: number; size: number; streamers: number; prominences: number };
  eruptions: { count: number; height: number; span: number; thickness: number; intensity: number; flash: number; color: string };
  /** Compagnons (système double ou triple), étoiles ou trous noirs complets : donnée hors curseurs (`extra`). */
  companions: Companion[];
}

// Les compagnons étoiles passent par cette même spécification (définie après elle).
starSpec.extra = {
  key: 'companions',
  default: () => [],
  sanitize: (v) =>
    sanitizeCompanions(
      v,
      (params) => sanitize(starSpec, params) as unknown as StarParams,
      (params) => sanitize(blackholeSpec, params) as unknown as BlackholeParams,
    ),
  // Dé : étoile seule le plus souvent ; sinon un compagnon (étoile, parfois trou noir), rarement deux.
  // Noms à la façon des astronomes : « Sirius B », « Sirius C ».
  random: (p, rand, name) => {
    const star = p as unknown as StarParams;
    star.companions = [];
    const count = rand() < 0.65 ? 0 : rand() < 0.75 ? 1 : 2;
    for (let i = 0; i < count; i++) {
      const label = `${name.trim() || '?'} ${'BC'[i]}`;
      const seed = Math.floor(rand() * 100000);
      if (rand() < 0.75) {
        const c = newCompanion(star, 'star', defaults(starSpec) as unknown as StarParams, label, seed);
        const s = c.params as StarParams;
        s.temperature = Math.round(2800 + rand() * 9000);
        s.look.tint = '#ffffff'; // couleur physique : celle de la température tirée
        s.radiusSolar = +Math.max(0.05, star.radiusSolar * (0.15 + rand() * 0.6)).toFixed(2);
        star.companions.push(c);
      } else {
        const c = newCompanion(star, 'blackhole', defaults(blackholeSpec) as unknown as BlackholeParams, label, seed);
        if (c.kind === 'blackhole') c.size = +(0.6 + rand() * 1.8).toFixed(2);
        star.companions.push(c);
      }
      const c = star.companions[i];
      c.inclination = Math.round(-25 + rand() * 50);
    }
    return star.companions;
  },
};

/**
 * Couleur d'un corps noir (sRGB, 0..1), approximation de Tanner Helland
 * ajustée sur les tables de Mitchell Charity. Valide de 1000 K à 40000 K.
 */
export function blackbody(kelvin: number): [number, number, number] {
  const t = Math.min(40000, Math.max(1000, kelvin)) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const clamp = (v: number) => Math.min(1, Math.max(0, v / 255));
  return [clamp(r), clamp(g), clamp(b)];
}

/** Un arc d'éruption : deux pieds sur la sphère unité, sa hauteur et son inclinaison. */
export interface EruptionLoop {
  /** Pieds de l'arc (directions unitaires, repère de l'étoile, y = axe de rotation). */
  a: [number, number, number];
  b: [number, number, number];
  /** Hauteur au sommet au-dessus de la surface, en rayons. */
  height: number;
  /** Inclinaison du plan de l'arc par rapport à la verticale, en radians. */
  lean: number;
  /** Décalage de phase de l'animation (0..1). */
  phase: number;
}

/**
 * Arcs d'éruption d'une étoile, tirés d'après sa graine : dans les latitudes actives (10° à 40°, là
 * où sont les taches), hauteurs et écartements variés autour des réglages.
 */
export function eruptionLoops(p: StarParams): EruptionLoop[] {
  const e = p.eruptions;
  const rand = random(p.seed * 4241 + 991);
  const out: EruptionLoop[] = [];
  for (let i = 0; i < e.count; i++) {
    const lat = ((10 + 30 * rand()) * Math.PI / 180) * (rand() < 0.5 ? -1 : 1);
    // Longitudes réparties (régions actives distinctes), avec du jeu.
    const lon = ((i + 0.2 + 0.6 * rand()) / Math.max(1, e.count)) * Math.PI * 2;
    const center: [number, number, number] = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)];
    // Axe des pieds : plutôt est-ouest, comme les régions actives du Soleil.
    const east: [number, number, number] = [-Math.sin(lon), 0, -Math.cos(lon)];
    const north: [number, number, number] = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
    const turn = (rand() - 0.5) * 1.2;
    const axis = east.map((v, k) => v * Math.cos(turn) + north[k] * Math.sin(turn));
    const half = (e.span * (0.6 + 0.8 * rand())) / 2;
    const foot = (s: number): [number, number, number] => {
      const v = center.map((c, k) => c * Math.cos(half) + s * axis[k] * Math.sin(half));
      const n = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / n, v[1] / n, v[2] / n];
    };
    out.push({
      a: foot(-1),
      b: foot(1),
      height: e.height * (0.55 + 0.9 * rand()),
      lean: (rand() - 0.5) * 0.7,
      phase: rand(),
    });
  }
  return out;
}
