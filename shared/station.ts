import type { ObjectSpec } from './spec.ts';
import { random } from './moons.ts';

/**
 * Station spatiale en orbite : assemblage de formes simples (cylindres, tores, boîtes, sphères)
 * tiré d'après la graine. Une forme générale (roue, modulaire, cylindre, flèche, sphère), une taille,
 * une complexité, une part de fantaisie (du réaliste au fantastique) et la présence de modules
 * (panneaux solaires, radiateurs, ports d'amarrage, antennes, réservoirs, hangar).
 */
export const stationSpec: ObjectSpec = {
  type: 'station',
  label: 'Station spatiale',
  version: 1,
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 2024, doc: 'Random seed; change it for a different arrangement with the same style' },
    {
      type: 'enum', key: 'shape', label: 'Forme', default: 'wheel',
      doc: 'wheel = rotating ring habitat on a central hub with spokes (2001, von Braun wheel); modular = ISS-like truss with pressurized modules and big solar wings (most realistic); cylinder = O\'Neill colony cylinder with window strips and mirrors, huge; spire = tall vertical spire with stacked decks and radiating arms (sci-fi); sphere = spherical core with equatorial rings and docking arms (sci-fi)',
      options: [
        { value: 'wheel', label: 'Roue' },
        { value: 'modular', label: 'Modulaire' },
        { value: 'cylinder', label: 'Cylindre' },
        { value: 'spire', label: 'Flèche' },
        { value: 'sphere', label: 'Sphère' },
      ],
    },
    { type: 'number', key: 'sizeM', label: 'Taille (m)', min: 20, max: 50000, step: 10, default: 450, doc: 'Overall size in meters (ISS 110, a big wheel 500-2000, an O\'Neill cylinder 8000-30000)', note: 'controls.scaleNote' },
    { type: 'number', key: 'complexity', label: 'Complexité', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Number of modules and small surface details: 0 = simple clean shapes, 1 = dense, busy, highly detailed' },
    { type: 'number', key: 'fantasy', label: 'Fantaisie', min: 0, max: 1, step: 0.01, default: 0.2, doc: 'From realistic (0: utilitarian, exposed trusses, NASA-like) to fantastical (1: sleek sci-fi, fins, spikes, glowing strips)' },
  ],
  groups: [
    {
      key: 'structure', label: 'Structure',
      fields: [
        { type: 'int', key: 'rings', label: 'Anneaux', min: 1, max: 4, default: 1, doc: 'wheel: number of habitat wheels; spire: number of decks; sphere: rings around the core; cylinder: 1 or 2 cylinders (a counter-rotating pair); modular: 1 + number of small centrifuge wheels' },
        { type: 'int', key: 'arms', label: 'Bras', min: 2, max: 12, default: 4, doc: 'wheel: spokes per wheel; spire and sphere: radiating arms with docking pods; modular: solar wing pairs; cylinder: mirrors (3 typical)' },
        { type: 'number', key: 'length', label: 'Allongement', min: 0.3, max: 2, step: 0.01, default: 1, doc: 'Elongation of the main axis (hub, truss, cylinder or spire)' },
        { type: 'number', key: 'ringSize', label: 'Taille des anneaux', min: 0.3, max: 1, step: 0.01, default: 0.8, doc: 'Radius of the rings or of the cylinders relative to the station' },
      ],
    },
    {
      key: 'modules', label: 'Modules',
      fields: [
        { type: 'number', key: 'solar', label: 'Panneaux solaires', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Size and number of solar arrays; 0 = none (nuclear or fantasy power)' },
        { type: 'number', key: 'radiators', label: 'Radiateurs', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'White heat radiator panels' },
        { type: 'int', key: 'docks', label: 'Ports d’amarrage', min: 0, max: 8, default: 2, doc: 'Number of docking ports' },
        { type: 'number', key: 'antennas', label: 'Antennes', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Antenna masts and small dishes' },
        { type: 'bool', key: 'dish', label: 'Grande parabole', default: true, doc: 'A large communication dish' },
        { type: 'number', key: 'tanks', label: 'Réservoirs', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Spherical and cylindrical propellant tanks' },
        { type: 'bool', key: 'hangar', label: 'Hangar', default: false, doc: 'A large lit hangar bay for ships' },
      ],
    },
    {
      key: 'hull', label: 'Coque',
      fields: [
        { type: 'color', key: 'color', label: 'Couleur', default: '#c8cbd0', doc: 'Main hull color (realistic: white or light grey)' },
        { type: 'color', key: 'accent', label: 'Couleur d’accent', default: '#c49a45', doc: 'Accent parts (realistic: gold thermal foil; sci-fi: a strong livery color)' },
        { type: 'color', key: 'frame', label: 'Structures', default: '#50555d', doc: 'Trusses, spokes and frames (dark grey)' },
        { type: 'color', key: 'solarColor', label: 'Cellules solaires', default: '#24365f', doc: 'Solar cells (dark blue; gold-brown for older arrays)' },
        { type: 'number', key: 'plates', label: 'Plaques', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Visibility of the hull plating pattern' },
        { type: 'number', key: 'wear', label: 'Usure', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Dirt and discoloration of the plates: 0 = brand new, 1 = old and patched' },
        { type: 'number', key: 'metalness', label: 'Aspect métallique', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Metallic look of the hull' },
      ],
    },
    {
      key: 'lights', label: 'Lumières',
      fields: [
        { type: 'number', key: 'windows', label: 'Hublots', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Amount of lit windows on the habitats' },
        { type: 'color', key: 'windowColor', label: 'Couleur des hublots', default: '#ffd49a', doc: 'Window light color (warm interior light)' },
        { type: 'number', key: 'glow', label: 'Bandes lumineuses', min: 0, max: 1, step: 0.01, default: 0, doc: 'Glowing strips along the structure (sci-fi); 0 = none' },
        { type: 'color', key: 'glowColor', label: 'Couleur des bandes', default: '#5fd2ff', doc: 'Color of the glowing strips' },
        { type: 'bool', key: 'beacons', label: 'Feux de position', default: true, doc: 'Blinking red, green and white navigation lights' },
      ],
    },
    {
      key: 'motion', label: 'Mouvement',
      fields: [
        { type: 'number', key: 'spin', label: 'Rotation de l’habitat', min: 0, max: 2, step: 0.01, default: 0.4, doc: 'Rotation speed of the habitat rings (artificial gravity) in the viewer' },
        { type: 'number', key: 'tilt', label: 'Inclinaison (°)', min: 0, max: 90, step: 1, default: 20, doc: 'Tilt of the main axis' },
      ],
    },
  ],
};

export interface StationParams {
  seed: number;
  shape: 'wheel' | 'modular' | 'cylinder' | 'spire' | 'sphere';
  sizeM: number;
  complexity: number;
  fantasy: number;
  structure: { rings: number; arms: number; length: number; ringSize: number };
  modules: { solar: number; radiators: number; docks: number; antennas: number; dish: boolean; tanks: number; hangar: boolean };
  hull: { color: string; accent: string; frame: string; solarColor: string; plates: number; wear: number; metalness: number };
  lights: { windows: number; windowColor: string; glow: number; glowColor: string; beacons: boolean };
  motion: { spin: number; tilt: number };
}

// ---------------------------------------------------------------- plan de la station

export type StationGeo = 'box' | 'cylinder' | 'torus' | 'sphere';
/** hull : coque ; habitat : coque avec hublots ; frame : poutres ; glass : verrières ; mirror : miroirs. */
export type StationMat = 'hull' | 'habitat' | 'accent' | 'frame' | 'solar' | 'radiator' | 'glow' | 'glass' | 'mirror';
export type Vec3 = [number, number, number];

/**
 * Un nœud du plan : une forme (facultative) et des enfants, dans le repère du parent.
 * Tailles : box [largeur, hauteur, profondeur] ; cylinder [rayon haut, rayon bas, hauteur, début
 * d'arc, longueur d'arc] (axe y, arc facultatif) ; torus [rayon, rayon du tube] (dans le plan xz) ;
 * sphere [rayon]. `dir` oriente l'axe y local vers cette direction (prioritaire sur `rot`, angles
 * XYZ en radians). `spin` : sous-arbre qui tourne autour de son axe y (habitats).
 */
export interface StationNode {
  geo?: StationGeo;
  mat?: StationMat;
  size?: number[];
  pos?: Vec3;
  rot?: Vec3;
  dir?: Vec3;
  spin?: number;
  beacon?: 'red' | 'green' | 'white';
  children?: StationNode[];
}

const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

const node = (geo: StationGeo, mat: StationMat, size: number[], pos: Vec3 = [0, 0, 0], extra: Partial<StationNode> = {}): StationNode => ({ geo, mat, size, pos, ...extra });
const group = (children: StationNode[], extra: Partial<StationNode> = {}): StationNode => ({ children, ...extra });

/** Cylindre de rayon r entre deux points. */
function strut(a: Vec3, b: Vec3, r: number, mat: StationMat = 'frame'): StationNode {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d) || 1e-6;
  return node('cylinder', mat, [r, r, len], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], { dir: [d[0] / len, d[1] / len, d[2] / len] });
}

/** Contexte du tirage : hasard de la graine et réglages. */
interface Ctx {
  p: StationParams;
  rand: () => number;
  /** Nombre de petits détails selon la complexité. */
  detail: (max: number) => number;
}

const pick = <T,>(rand: () => number, list: T[]) => list[Math.floor(rand() * list.length) % list.length];

/** Petits blocs posés sur un cylindre d'axe y (rayon r, hauteur h) : boîtiers, trappes, capteurs. */
function greebleCylinder(c: Ctx, r: number, h: number, count: number, mat: StationMat = 'hull'): StationNode[] {
  const out: StationNode[] = [];
  for (let i = 0; i < count; i++) {
    const a = c.rand() * TAU;
    const y = (c.rand() - 0.5) * h * 0.9;
    const s = r * (0.12 + 0.3 * c.rand());
    const depth = s * (0.15 + 0.5 * c.rand());
    out.push(node('box', c.rand() < 0.25 ? 'accent' : mat, [s, depth, s * (0.6 + c.rand())], [Math.cos(a) * (r + depth / 2), y, Math.sin(a) * (r + depth / 2)], { dir: [Math.cos(a), 0, Math.sin(a)] }));
  }
  return out;
}

/** Petits blocs posés sur une sphère. */
function greebleSphere(c: Ctx, r: number, count: number): StationNode[] {
  const out: StationNode[] = [];
  for (let i = 0; i < count; i++) {
    const z = c.rand() * 2 - 1;
    const a = c.rand() * TAU;
    const q = Math.sqrt(1 - z * z);
    const n: Vec3 = [q * Math.cos(a), z, q * Math.sin(a)];
    const s = r * (0.06 + 0.16 * c.rand());
    const depth = s * (0.2 + 0.5 * c.rand());
    const d = r + depth / 2 - s * 0.05;
    out.push(node('box', c.rand() < 0.2 ? 'accent' : 'hull', [s, depth, s * (0.6 + c.rand())], [n[0] * d, n[1] * d, n[2] * d], { dir: n }));
  }
  return out;
}

/** Port d'amarrage pointant vers +y : tube, collerette, feu blanc au bout. */
function dock(c: Ctx, r: number): StationNode {
  const len = r * 2.2;
  return group([
    node('cylinder', 'hull', [r, r, len], [0, len / 2, 0]),
    node('cylinder', 'accent', [r * 1.35, r * 1.35, r * 0.35], [0, len, 0]),
    node('cylinder', 'frame', [r * 0.7, r * 0.7, r * 0.2], [0, len + r * 0.25, 0]),
    ...(c.p.lights.beacons ? [{ geo: 'sphere', mat: 'glow', size: [r * 0.18], pos: [r * 1.2, len + r * 0.2, 0], beacon: 'white' } as StationNode] : []),
  ]);
}

/** Aile solaire pointant vers +y : mât, deux couvertures de cellules, cadre ; feu au bout. */
function solarWing(c: Ctx, len: number, width: number, side: 'red' | 'green'): StationNode {
  const t = 0.004;
  const gap = width * 0.08;
  const panels: StationNode[] = [strut([0, 0, 0], [0, len, 0], width * 0.035)];
  for (const s of [-1, 1]) {
    // Couverture découpée en segments, comme les vraies ailes repliables.
    const segs = 2 + c.detail(4);
    const segLen = (len * 0.94) / segs;
    for (let k = 0; k < segs; k++) {
      panels.push(node('box', 'solar', [width / 2 - gap, t, segLen * 0.96], [s * (width / 4 + gap / 2), len * 0.05 + segLen * (k + 0.5), 0], { rot: [Math.PI / 2, 0, 0] }));
    }
  }
  if (c.p.lights.beacons) panels.push({ geo: 'sphere', mat: 'glow', size: [width * 0.04], pos: [0, len, 0], beacon: side });
  return group(panels);
}

/** Radiateur pointant vers +y : panneaux blancs en éventail sur un bras. */
function radiator(c: Ctx, len: number, width: number): StationNode {
  const n = 2 + c.detail(3);
  const out: StationNode[] = [strut([0, 0, 0], [0, len, 0], width * 0.03)];
  for (let i = 0; i < n; i++) {
    const y = len * (0.25 + (0.75 * (i + 0.5)) / n);
    out.push(node('box', 'radiator', [width, 0.005, (len * 0.7) / n], [0, y, 0], { rot: [Math.PI / 2, 0.25 * (i % 2 ? 1 : -1), 0] }));
  }
  return group(out);
}

/** Mât d'antenne pointant vers +y, avec une petite parabole ou des barreaux. */
function antenna(c: Ctx, len: number): StationNode {
  const out: StationNode[] = [strut([0, 0, 0], [0, len, 0], len * 0.012)];
  const bars = 1 + c.detail(3);
  for (let i = 0; i < bars; i++) {
    const y = len * (0.4 + (0.6 * i) / bars);
    out.push(strut([-len * 0.12, y, 0], [len * 0.12, y, 0], len * 0.006));
  }
  if (c.rand() < 0.5) out.push(node('cylinder', 'hull', [len * 0.12, len * 0.02, len * 0.05], [0, len, 0]));
  return group(out);
}

/** Grande parabole tournée vers +y. */
function dish(r: number): StationNode {
  return group([
    strut([0, 0, 0], [0, r * 0.9, 0], r * 0.05),
    node('cylinder', 'radiator', [r, r * 0.25, r * 0.28], [0, r * 1.0, 0]),
    strut([0, r * 1.1, 0], [0, r * 1.7, 0], r * 0.02),
    node('sphere', 'accent', [r * 0.07], [0, r * 1.7, 0]),
  ]);
}

/** Grappe de réservoirs autour de l'axe y, à la hauteur y0. */
function tanks(c: Ctx, r: number, y0: number, scale: number): StationNode[] {
  const n = Math.round(c.p.modules.tanks * 6);
  const out: StationNode[] = [];
  const sphere = c.rand() < 0.5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + 0.3;
    const d = r + scale * 0.9;
    const pos: Vec3 = [Math.cos(a) * d, y0, Math.sin(a) * d];
    out.push(sphere ? node('sphere', 'accent', [scale], pos) : node('cylinder', 'accent', [scale * 0.7, scale * 0.7, scale * 2.6], pos));
    out.push(strut([Math.cos(a) * r, y0, Math.sin(a) * r], pos, scale * 0.1));
  }
  return out;
}

/** Hangar sur le côté +x : caisson, ouverture éclairée. */
function hangar(s: number): StationNode {
  return group([
    node('box', 'hull', [s * 1.2, s * 0.6, s], [s * 0.6, 0, 0]),
    node('box', 'glow', [0.004, s * 0.44, s * 0.84], [s * 1.2 + 0.002, 0, 0]),
    node('box', 'accent', [s * 0.06, s * 0.66, s * 1.06], [s * 1.2, 0, 0]),
  ]);
}

/** Bande lumineuse en anneau (tore très fin), si les bandes sont allumées. */
const glowRing = (c: Ctx, r: number, y: number): StationNode[] => (c.p.lights.glow > 0 ? [node('torus', 'glow', [r, Math.max(0.0025, r * 0.012)], [0, y, 0])] : []);

/** Mât non tournant le long de -y : panneaux solaires, radiateurs, réservoirs (stations à axe central). */
function serviceMast(c: Ctx, y0: number, len: number): StationNode[] {
  const p = c.p;
  const out: StationNode[] = [];
  const yEnd = y0 - len;
  out.push(strut([0, y0, 0], [0, yEnd, 0], 0.025));
  if (p.modules.solar > 0) {
    const wingLen = 0.25 + 0.55 * p.modules.solar;
    const pairs = 1 + Math.round(p.modules.solar * 1.5);
    for (let k = 0; k < pairs; k++) {
      const y = yEnd + (len * 0.6 * k) / Math.max(1, pairs);
      out.push(group([solarWing(c, wingLen, 0.14, 'green')], { pos: [0.02, y, 0], rot: [0, 0, -Math.PI / 2] }));
      out.push(group([solarWing(c, wingLen, 0.14, 'red')], { pos: [-0.02, y, 0], rot: [0, 0, Math.PI / 2] }));
    }
  }
  if (p.modules.radiators > 0) {
    const rl = 0.15 + 0.35 * p.modules.radiators;
    out.push(group([radiator(c, rl, 0.1)], { pos: [0, yEnd + len * 0.75, 0.02], rot: [Math.PI / 2, 0, 0] }));
    out.push(group([radiator(c, rl, 0.1)], { pos: [0, yEnd + len * 0.75, -0.02], rot: [-Math.PI / 2, 0, 0] }));
  }
  out.push(...tanks(c, 0.03, yEnd + len * 0.35, 0.035));
  out.push(node('cylinder', 'hull', [0.05, 0.05, 0.08], [0, yEnd, 0]));
  return out;
}

/** Antennes et parabole au sommet (axe y), à partir de y0. */
function topEquipment(c: Ctx, y0: number, r: number): StationNode[] {
  const p = c.p;
  const out: StationNode[] = [];
  const n = Math.round(p.modules.antennas * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * TAU + c.rand();
    out.push(group([antenna(c, 0.12 + 0.2 * c.rand())], { pos: [Math.cos(a) * r * 0.6, y0, Math.sin(a) * r * 0.6] }));
  }
  if (p.modules.dish) out.push(group([dish(0.11)], { pos: [r * 0.3, y0, 0], rot: [0, 0, -0.5] }));
  return out;
}

/** Ports d'amarrage répartis sur un cercle de rayon r autour de y, et au sommet si `axial`. */
function docksAround(c: Ctx, count: number, r: number, y: number, size: number, axial: StationNode[] = []): StationNode[] {
  const out: StationNode[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + 0.4;
    out.push(group([dock(c, size)], { pos: [Math.cos(a) * r, y, Math.sin(a) * r], dir: [Math.cos(a), 0, Math.sin(a)] }));
  }
  return [...axial, ...out];
}

/** Ailerons (fantaisie) sous la station, autour de l'axe y. */
function fins(c: Ctx, y: number, r: number, len: number): StationNode[] {
  const n = c.p.fantasy > 0.55 ? 3 + Math.round(c.rand()) : 0;
  const out: StationNode[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    out.push(group([node('box', 'hull', [len * 0.5, len, 0.012], [r + len * 0.25, -len / 2, 0], { rot: [0, 0, 0.35] })], { pos: [0, y, 0], rot: [0, a, 0] }));
  }
  return out;
}

// ---------------------------------------------------------------- formes

function wheel(c: Ctx): StationNode {
  const p = c.p;
  const L = 0.35 + 0.35 * p.structure.length;
  const hubR = 0.07 + 0.03 * p.fantasy;
  const R = 0.45 + 0.5 * p.structure.ringSize;
  const n = p.structure.rings;
  const parts: StationNode[] = [node('cylinder', 'hull', [hubR, hubR, L * 2], [0, 0, 0]), ...greebleCylinder(c, hubR, L * 2, c.detail(30))];
  const spacing = n > 1 ? (L * 1.4) / (n - 1) : 0;
  for (let k = 0; k < n; k++) {
    const y = n > 1 ? -L * 0.7 + k * spacing : 0;
    const r = R * (1 - 0.12 * Math.abs(k - (n - 1) / 2) * (n > 2 ? 1 : 0));
    const tube = r * (0.07 + 0.05 * p.fantasy) / Math.sqrt(n);
    const ring: StationNode[] = [node('torus', 'habitat', [r, tube]), ...glowRing(c, r + tube * 0.9, 0)];
    // Rayons : tubes simples (réaliste) ou doublés d'une gaine (plus de complexité).
    for (let i = 0; i < p.structure.arms; i++) {
      const a = (i / p.structure.arms) * TAU;
      const dirv: Vec3 = [Math.cos(a), 0, Math.sin(a)];
      ring.push(strut([dirv[0] * hubR, 0, dirv[2] * hubR], [dirv[0] * r, 0, dirv[2] * r], tube * 0.22));
      if (p.complexity > 0.4) ring.push(node('cylinder', 'hull', [tube * 0.45, tube * 0.45, (r - hubR) * 0.3], [dirv[0] * (hubR + (r - hubR) * 0.3), 0, dirv[2] * (hubR + (r - hubR) * 0.3)], { dir: dirv }));
    }
    // Modules collés à l'anneau.
    const mods = c.detail(24);
    for (let i = 0; i < mods; i++) {
      const a = c.rand() * TAU;
      const dirv: Vec3 = [Math.cos(a), 0, Math.sin(a)];
      const s = tube * (0.6 + 0.8 * c.rand());
      ring.push(node('box', c.rand() < 0.3 ? 'accent' : 'hull', [s, s * 0.8, s * 1.6], [dirv[0] * (r + tube * 0.9), (c.rand() - 0.5) * tube, dirv[2] * (r + tube * 0.9)], { dir: dirv }));
    }
    // Anneau intérieur près du moyeu, et poutre circulaire extérieure (complexe).
    ring.push(node('torus', 'frame', [hubR * 2.2, hubR * 0.35]));
    if (p.complexity > 0.65) ring.push(node('torus', 'frame', [r + tube * 1.6, tube * 0.12]));
    parts.push(group(ring, { pos: [0, y, 0], spin: k % 2 ? -1 : 1 }));
  }
  // Module de commande au sommet, ports d'amarrage, hangar.
  parts.push(node('sphere', 'hull', [hubR * 1.5], [0, L, 0]));
  parts.push(...docksAround(c, Math.max(0, p.modules.docks - 1), hubR * 1.4, L, hubR * 0.4, p.modules.docks > 0 ? [group([dock(c, hubR * 0.5)], { pos: [0, L + hubR * 1.3, 0] })] : []));
  parts.push(...topEquipment(c, L + hubR, hubR * 2));
  if (p.modules.hangar) parts.push(group([hangar(hubR * 2.2)], { pos: [hubR, L * 0.55, 0] }));
  parts.push(...serviceMast(c, -L, 0.15 + 0.35 * p.structure.length));
  parts.push(...fins(c, -L, hubR, 0.3));
  return group(parts);
}

function modular(c: Ctx): StationNode {
  const p = c.p;
  const half = 0.5 + 0.35 * p.structure.length;
  const s = 0.035;
  const parts: StationNode[] = [];
  // Poutre principale le long de x : quatre longerons et des entretoises.
  for (const [y, z] of [[s, s], [s, -s], [-s, s], [-s, -s]]) parts.push(node('box', 'frame', [half * 2, 0.006, 0.006], [0, y, z]));
  const bays = 8 + c.detail(16);
  for (let i = 0; i <= bays; i++) {
    const x = -half + (2 * half * i) / bays;
    parts.push(node('box', 'frame', [0.005, s * 2, 0.005], [x, 0, s]), node('box', 'frame', [0.005, s * 2, 0.005], [x, 0, -s]));
    parts.push(node('box', 'frame', [0.005, 0.005, s * 2], [x, s, 0]), node('box', 'frame', [0.005, 0.005, s * 2], [x, -s, 0]));
    if (i < bays && p.complexity > 0.3) parts.push(strut([x, s, s], [x + (2 * half) / bays, -s, s], 0.0025));
  }
  // Modules pressurisés : chaîne le long de z sous la poutre, avec des branches.
  const r = 0.05;
  const count = 3 + c.detail(8);
  const occupied = new Set<string>();
  const cell = 0.26;
  const key = (v: Vec3) => v.map((x) => Math.round(x / cell * 2)).join(',');
  let at: Vec3 = [0, -0.11, 0];
  occupied.add(key(at));
  const chain: Vec3[] = [at];
  parts.push(node('sphere', 'hull', [r * 1.15], at));
  parts.push(strut([0, -s, 0], at, 0.015));
  for (let i = 0; i < count; i++) {
    const from = chain[Math.floor(c.rand() * chain.length)];
    const dirs: Vec3[] = [[0, 0, 1], [0, 0, -1], [0, 0, 1], [0, 0, -1], [0, -1, 0], [1, 0, 0], [-1, 0, 0]];
    const d = pick(c.rand, dirs);
    const len = cell * (0.7 + 0.3 * c.rand());
    const to: Vec3 = [from[0] + d[0] * cell, from[1] + d[1] * cell, from[2] + d[2] * cell];
    if (occupied.has(key(to)) || Math.abs(to[0]) > half * 0.6 || to[1] > -0.05) continue;
    occupied.add(key(to));
    chain.push(to);
    const mid: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
    const rr = r * (0.8 + 0.4 * c.rand());
    parts.push(node('cylinder', 'habitat', [rr, rr, len], mid, { dir: d }));
    parts.push(node('sphere', 'hull', [r * 1.1], to));
    for (const g of greebleCylinder(c, rr, len, c.detail(5))) parts.push(group([g], { pos: mid, dir: d }));
    // Petites ailes solaires sur certains modules (segment « russe »).
    if (p.modules.solar > 0 && c.rand() < 0.3) {
      for (const side of [1, -1]) parts.push(group([solarWing(c, 0.12 + 0.1 * p.modules.solar, 0.07, side > 0 ? 'green' : 'red')], { pos: [mid[0] + side * rr, mid[1], mid[2]], rot: [0, 0, -side * Math.PI / 2] }));
    }
  }
  // Ports d'amarrage au bout de la chaîne.
  const ends = chain.slice(1).sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]));
  for (let i = 0; i < Math.min(p.modules.docks, ends.length); i++) {
    const e = ends[i];
    const d: Vec3 = Math.abs(e[2]) > 0.01 ? [0, 0, Math.sign(e[2])] : [0, -1, 0];
    parts.push(group([dock(c, 0.03)], { pos: [e[0] + d[0] * r, e[1] + d[1] * r, e[2] + d[2] * r], dir: d }));
  }
  // Centrifugeuses (anneaux tournants) sur la chaîne.
  for (let k = 1; k < p.structure.rings; k++) {
    const e = chain[k % chain.length];
    parts.push(group([node('torus', 'habitat', [0.12, 0.018]), strut([-0.12, 0, 0], [0.12, 0, 0], 0.006), strut([0, 0, -0.12], [0, 0, 0.12], 0.006)], { pos: [e[0], e[1] - 0.02, e[2]], rot: [0, 0, 0], spin: 1 }));
  }
  // Ailes solaires aux deux bouts de la poutre, vers le haut et le bas.
  if (p.modules.solar > 0) {
    const pairs = Math.min(4, Math.ceil(p.structure.arms / 2));
    const wingLen = 0.25 + 0.4 * p.modules.solar;
    for (const side of [-1, 1]) {
      for (let k = 0; k < pairs; k++) {
        const x = side * (half - 0.05 - k * 0.17);
        parts.push(group([solarWing(c, wingLen, 0.13, side > 0 ? 'green' : 'red')], { pos: [x, s, 0] }));
        parts.push(group([solarWing(c, wingLen, 0.13, side > 0 ? 'green' : 'red')], { pos: [x, -s, 0], rot: [Math.PI, 0, 0] }));
      }
    }
  }
  if (p.modules.radiators > 0) {
    const rl = 0.12 + 0.3 * p.modules.radiators;
    for (const x of [-half * 0.4, half * 0.4]) parts.push(group([radiator(c, rl, 0.09)], { pos: [x, 0, s], rot: [Math.PI / 2, 0, 0] }));
  }
  parts.push(...topEquipment(c, s, 0.15));
  for (const t of tanks(c, 0, 0, 0.03)) parts.push(group([t], { pos: [half * 0.25, -0.12, 0] }));
  if (p.modules.hangar) parts.push(group([hangar(0.12)], { pos: [-half * 0.3, -0.12, 0], rot: [0, Math.PI, 0] }));
  if (p.lights.glow > 0) parts.push(node('box', 'glow', [half * 2, 0.003, 0.003], [0, s + 0.004, 0]));
  return group(parts, { rot: [0, 0, 0] });
}

function cylinder(c: Ctx): StationNode {
  const p = c.p;
  const n = Math.min(2, p.structure.rings);
  const R = (0.16 + 0.2 * p.structure.ringSize) / (n > 1 ? 1.3 : 1);
  const L = clamp(0.8 + 0.6 * p.structure.length, 0.6, 1.8);
  const parts: StationNode[] = [];
  for (let k = 0; k < n; k++) {
    const x = n > 1 ? (k ? 1 : -1) * R * 1.35 : 0;
    const body: StationNode[] = [];
    // Bandes alternées : terre (coque) et verrières.
    const strips = 3;
    for (let i = 0; i < strips * 2; i++) {
      const glass = i % 2 === 1;
      body.push(node('cylinder', glass ? 'glass' : 'habitat', [R, R, L, (i / (strips * 2)) * TAU, TAU / (strips * 2)]));
    }
    // Côtes de renfort.
    const ribs = 4 + c.detail(10);
    for (let i = 0; i <= ribs; i++) body.push(node('torus', 'frame', [R * 1.005, R * 0.012], [0, -L / 2 + (L * i) / ribs, 0]));
    // Miroirs ouverts sur les verrières.
    const mirrors = Math.min(6, p.structure.arms);
    for (let i = 0; i < mirrors; i++) {
      const a = ((i + 0.5) / mirrors) * TAU;
      // Charnière au bord supérieur (x local = vers l'extérieur), miroir ouvert de 25° environ.
      const mirror = group([node('box', 'mirror', [0.006, L * 0.95, R * 0.95], [0, -L * 0.475, 0])], { rot: [0, 0, 0.45] });
      body.push(group([mirror], { pos: [Math.cos(a) * R * 1.02, L / 2, Math.sin(a) * R * 1.02], rot: [0, -a, 0] }));
    }
    // Calottes et anneau agricole au bout opposé.
    body.push(node('sphere', 'hull', [R * 0.98], [0, -L / 2, 0]));
    body.push(node('cylinder', 'hull', [R * 0.35, R * 0.6, R * 0.5], [0, L / 2 + R * 0.25, 0]));
    const pods = 6 + c.detail(14);
    for (let i = 0; i < pods; i++) {
      const a = (i / pods) * TAU;
      body.push(node('cylinder', 'habitat', [R * 0.12, R * 0.12, R * 0.4], [Math.cos(a) * R * 1.5, -L / 2 - R * 0.6, Math.sin(a) * R * 1.5]));
    }
    body.push(node('torus', 'frame', [R * 1.5, R * 0.03], [0, -L / 2 - R * 0.6, 0]));
    body.push(strut([0, -L / 2, 0], [0, -L / 2 - R * 0.6, 0], R * 0.1));
    body.push(...glowRing(c, R * 1.02, 0), ...glowRing(c, R * 1.02, L * 0.3), ...glowRing(c, R * 1.02, -L * 0.3));
    body.push(...greebleCylinder(c, R * 0.6, R * 0.4, c.detail(12)).map((g) => group([g], { pos: [0, L / 2 + R * 0.3, 0] })));
    parts.push(group(body, { pos: [x, 0, 0], spin: k ? -1 : 1 }));
  }
  // Charpente fixe : cadre de liaison, port d'amarrage, équipements.
  const top = L / 2 + R * 0.6;
  if (n > 1) parts.push(strut([-R * 1.35, top, 0], [R * 1.35, top, 0], R * 0.08), strut([-R * 1.35, -L / 2 - R, 0], [R * 1.35, -L / 2 - R, 0], R * 0.08));
  parts.push(node('cylinder', 'hull', [R * 0.25, R * 0.25, R * 0.3], [0, top, 0]));
  parts.push(...docksAround(c, Math.max(0, p.modules.docks - 1), R * 0.25, top, R * 0.06, p.modules.docks > 0 ? [group([dock(c, R * 0.09)], { pos: [0, top + R * 0.15, 0] })] : []));
  parts.push(...topEquipment(c, top + R * 0.15, R * 0.4));
  if (p.modules.hangar) parts.push(group([hangar(R * 0.5)], { pos: [R * 0.2, top, 0] }));
  if (p.modules.solar > 0) {
    for (const side of [-1, 1]) parts.push(group([solarWing(c, 0.2 + 0.5 * p.modules.solar, 0.16, side > 0 ? 'green' : 'red')], { pos: [0, top, side * R * 0.3], rot: [side * Math.PI / 2, 0, 0] }));
  }
  if (p.modules.radiators > 0) parts.push(group([radiator(c, 0.15 + 0.3 * p.modules.radiators, 0.1)], { pos: [0, top, 0], rot: [0, 0, Math.PI / 2] }));
  parts.push(...tanks(c, R * 0.25, top, R * 0.08));
  return group(parts);
}

function spire(c: Ctx): StationNode {
  const p = c.p;
  const H = 0.6 + 0.35 * p.structure.length;
  const parts: StationNode[] = [];
  // Aiguille centrale : tronçons de rayons variés, pointe et base effilées.
  const segs = 4 + c.detail(8);
  let y = -H;
  const segLen = (2 * H * 0.8) / segs;
  for (let i = 0; i < segs; i++) {
    const r = 0.035 + 0.06 * c.rand() * (1 - Math.abs(i / segs - 0.5));
    parts.push(node('cylinder', i % 3 === 2 ? 'accent' : 'habitat', [r, r * (0.85 + 0.3 * c.rand()), segLen], [0, y + segLen / 2, 0]));
    parts.push(...greebleCylinder(c, r, segLen, c.detail(4)).map((g) => group([g], { pos: [0, y + segLen / 2, 0] })));
    y += segLen;
  }
  parts.push(node('cylinder', 'hull', [0.003, 0.04, H * 0.4 * (0.5 + p.fantasy)], [0, y + H * 0.2 * (0.5 + p.fantasy), 0]));
  parts.push(node('cylinder', 'hull', [0.04, 0.003, H * 0.2], [0, -H - H * 0.1, 0]));
  if (p.lights.beacons) parts.push({ geo: 'sphere', mat: 'glow', size: [0.008], pos: [0, y + H * 0.4 * (0.5 + p.fantasy), 0], beacon: 'white' });
  // Ponts : disques ou anneaux, plus petits vers le haut ; le principal porte les bras.
  const n = p.structure.rings;
  const R = 0.35 + 0.55 * p.structure.ringSize;
  for (let k = 0; k < n; k++) {
    const t = n > 1 ? k / (n - 1) : 0.5;
    const yk = -H * 0.45 + H * 1.1 * t;
    const r = R * (1 - 0.45 * t) * (k === 0 ? 1 : 0.9);
    const deck: StationNode[] = [];
    if (k === 0) {
      // Pont principal : soucoupe épaisse, dessus plat, dessous effilé vers l'aiguille.
      const th = 0.05 + 0.04 * p.fantasy;
      deck.push(node('cylinder', 'habitat', [r, r, th]));
      deck.push(node('cylinder', 'hull', [r, r * 0.25, th * 2.2], [0, -th * 1.6, 0]));
      deck.push(node('cylinder', 'accent', [r * 0.6, r * 0.62, th * 0.5], [0, th * 0.75, 0]));
      deck.push(node('torus', 'frame', [r * 1.01, th * 0.18]));
    } else if (c.rand() < 0.5 + 0.3 * p.fantasy) {
      deck.push(node('cylinder', 'habitat', [r, r * 0.92, 0.035 + 0.03 * c.rand()]));
      deck.push(node('cylinder', 'accent', [r * 1.01, r * 1.01, 0.008], [0, 0.022, 0]));
    } else {
      deck.push(node('torus', 'habitat', [r, 0.03 + 0.02 * c.rand()]));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        deck.push(strut([0, 0, 0], [Math.cos(a) * r, 0, Math.sin(a) * r], 0.008));
      }
    }
    deck.push(...glowRing(c, r * 1.02, 0));
    if (k === 0) {
      for (let i = 0; i < p.structure.arms; i++) {
        const a = (i / p.structure.arms) * TAU;
        const len = r * (0.4 + 0.2 * p.fantasy);
        const d: Vec3 = [Math.cos(a), 0, Math.sin(a)];
        deck.push(strut([d[0] * r, 0, d[2] * r], [d[0] * (r + len), 0, d[2] * (r + len)], 0.012));
        deck.push(node('cylinder', 'habitat', [0.03, 0.03, 0.09], [d[0] * (r + len), 0, d[2] * (r + len)], { dir: d }));
      }
    }
    parts.push(group(deck, { pos: [0, yk, 0], spin: k === 0 ? 0 : k % 2 ? 1 : -1 }));
  }
  parts.push(...docksAround(c, p.modules.docks, R * 0.95, -H * 0.45, 0.018));
  if (p.modules.hangar) parts.push(group([hangar(0.14)], { pos: [0.05, -H * 0.15, 0] }));
  parts.push(...topEquipment(c, H * 0.55, 0.12));
  if (p.modules.solar > 0) {
    for (const side of [-1, 1]) parts.push(group([solarWing(c, 0.15 + 0.4 * p.modules.solar, 0.12, side > 0 ? 'green' : 'red')], { pos: [side * 0.05, H * 0.25, 0], rot: [0, 0, -side * Math.PI / 2] }));
  }
  if (p.modules.radiators > 0) {
    for (const side of [-1, 1]) parts.push(group([radiator(c, 0.12 + 0.25 * p.modules.radiators, 0.08)], { pos: [0, -H * 0.8, side * 0.04], rot: [side * Math.PI / 2, 0, 0] }));
  }
  parts.push(...tanks(c, 0.05, -H * 0.75, 0.035));
  parts.push(...fins(c, -H * 0.85, 0.05, 0.35));
  return group(parts);
}

function sphere(c: Ctx): StationNode {
  const p = c.p;
  const r = 0.38;
  const parts: StationNode[] = [node('sphere', 'habitat', [r]), node('torus', 'frame', [r * 1.005, r * 0.03]), ...greebleSphere(c, r, c.detail(70))];
  parts.push(...glowRing(c, r * 1.04, 0));
  // Anneaux autour du noyau : dans le même plan (réaliste) ou croisés comme un gyroscope (fantaisie).
  const n = p.structure.rings;
  for (let k = 0; k < n; k++) {
    const R = r * (1.3 + 0.9 * p.structure.ringSize) * (1 + 0.18 * k);
    const crossed = p.fantasy > 0.5 && k > 0;
    const ring: StationNode[] = [node('torus', k === 0 ? 'habitat' : 'frame', [R, R * (k === 0 ? 0.05 : 0.025)])];
    ring.push(...glowRing(c, R, 0));
    if (!crossed) for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + k * 0.4;
      ring.push(strut([Math.cos(a) * r * 0.95, 0, Math.sin(a) * r * 0.95], [Math.cos(a) * R, 0, Math.sin(a) * R], R * 0.012));
    }
    parts.push(group(ring, { rot: crossed ? [((k * Math.PI) / (n + 1)) * 1.3, 0, (k * Math.PI) / 5] : [0, 0, 0], pos: crossed ? [0, 0, 0] : [0, (k - (n - 1) / 2) * r * 0.25, 0], spin: k % 2 ? -1 : 1 }));
  }
  // Bras d'amarrage avec nacelles.
  for (let i = 0; i < p.structure.arms; i++) {
    const a = (i / p.structure.arms) * TAU + 0.2;
    const el = (c.rand() - 0.5) * 1.2;
    const d: Vec3 = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)];
    const len = r * (0.5 + 0.5 * c.rand());
    const end: Vec3 = [d[0] * (r + len), d[1] * (r + len), d[2] * (r + len)];
    parts.push(strut([d[0] * r * 0.95, d[1] * r * 0.95, d[2] * r * 0.95], end, 0.012));
    parts.push(node('cylinder', 'hull', [0.03, 0.03, 0.08], end, { dir: d }));
    if (i < p.modules.docks) parts.push(group([dock(c, 0.02)], { pos: [end[0] + d[0] * 0.04, end[1] + d[1] * 0.04, end[2] + d[2] * 0.04], dir: d }));
  }
  // Aiguilles aux pôles.
  parts.push(node('cylinder', 'hull', [0.004, 0.03, 0.25 + 0.3 * p.fantasy], [0, r + (0.25 + 0.3 * p.fantasy) / 2, 0]));
  parts.push(node('cylinder', 'hull', [0.03, 0.004, 0.2], [0, -r - 0.1, 0]));
  if (p.lights.beacons) parts.push({ geo: 'sphere', mat: 'glow', size: [0.008], pos: [0, r + 0.25 + 0.3 * p.fantasy, 0], beacon: 'white' });
  parts.push(...topEquipment(c, r * 0.9, r * 0.5));
  if (p.modules.hangar) parts.push(group([hangar(0.16)], { pos: [r * 0.85, 0, 0] }));
  if (p.modules.solar > 0) {
    for (const side of [-1, 1]) parts.push(group([solarWing(c, 0.2 + 0.4 * p.modules.solar, 0.14, side > 0 ? 'green' : 'red')], { pos: [0, -r * 0.8, side * r * 0.4], rot: [side * Math.PI * 0.7, 0, 0] }));
  }
  if (p.modules.radiators > 0) parts.push(group([radiator(c, 0.15 + 0.25 * p.modules.radiators, 0.1)], { pos: [0, -r * 0.9, 0], rot: [Math.PI, 0, 0] }));
  parts.push(...tanks(c, r * 0.5, -r * 0.85, 0.04));
  parts.push(...fins(c, -r * 0.6, r * 0.7, 0.3));
  return group(parts);
}

const SHAPES: Record<StationParams['shape'], (c: Ctx) => StationNode> = { wheel, modular, cylinder, spire, sphere };

/** Plan complet de la station (déterministe : même fiche, même station). */
export function stationLayout(p: StationParams): StationNode {
  const rand = random(p.seed * 7919 + 17);
  const c: Ctx = { p, rand, detail: (max) => Math.round(max * p.complexity * (0.75 + 0.5 * rand())) };
  return group([SHAPES[p.shape](c)], { rot: [0, 0, (p.motion.tilt * Math.PI) / 180] });
}

/** Parcourt le plan : chaque nœud qui porte une forme. */
export function eachPart(root: StationNode, fn: (n: StationNode) => void) {
  if (root.geo) fn(root);
  for (const ch of root.children ?? []) eachPart(ch, fn);
}
