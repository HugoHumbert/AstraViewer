import type { ObjectSpec, Params, Value } from './spec.ts';

const isBelt = (p: Params) => p.shape === 'belt';
const isCluster = (p: Params) => p.shape === 'cluster';

/**
 * Champ d'astéroïdes vu de l'intérieur : un décor dans lequel la caméra se déplace.
 * Le champ et la ceinture se répètent autour de la caméra (pas de bord) ; l'amas est fini.
 */
export const asteroidsSpec: ObjectSpec = {
  type: 'asteroids',
  label: 'Astéroïdes',
  version: 2,
  constrain: (p) => {
    // Rochers plus petits que l'espacement, et petits rochers bien plus petits que les gros.
    const space = p.space as Record<string, Value>;
    const rocks = p.rocks as Record<string, Value>;
    rocks.sizeMax = Math.max(0.2, Math.min(rocks.sizeMax as number, (space.spacing as number) * 0.45));
    rocks.sizeMin = Math.max(0.02, Math.min(rocks.sizeMin as number, (rocks.sizeMax as number) * 0.2));
  },
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 2024, doc: 'Random seed for rock shapes and placement' },
    {
      type: 'enum', key: 'shape', label: 'Disposition', default: 'belt',
      doc: 'field = rocks everywhere around the viewer, endless; belt = an endless thick layer of rocks, empty space above and below (inside an asteroid belt); cluster = a finite swarm around the viewer, thinning out at its edge',
      options: [
        { value: 'field', label: 'Champ' },
        { value: 'belt', label: 'Ceinture' },
        { value: 'cluster', label: 'Amas' },
      ],
    },
  ],
  categories: [
    { key: 'layout', label: 'Disposition' },
    { key: 'rocks', label: 'Rochers' },
    { key: 'mood', label: 'Ambiance' },
  ],
  groups: [
    {
      key: 'space', label: 'Espacement', category: 'layout',
      fields: [
        { type: 'number', key: 'spacing', label: 'Espacement', min: 1, max: 60, step: 0.1, default: 8, random: [3, 16], doc: 'Average distance between neighboring rocks (scene units); 3 = very dense, 8 = typical, 25+ = sparse and lonely' },
        { type: 'number', key: 'depth', label: 'Profondeur visible', min: 6, max: 40, step: 0.5, default: 18, doc: 'How far rocks are visible, in spacings, before fading into the distance' },
        { type: 'number', key: 'clumping', label: 'Regroupement', min: 0, max: 1, step: 0.01, default: 0.35, doc: 'How much rocks gather into denser clumps with emptier gaps between' },
      ],
    },
    {
      key: 'belt', label: 'Ceinture', visibleIf: isBelt, category: 'layout',
      fields: [
        { type: 'number', key: 'thickness', label: 'Épaisseur', min: 5, max: 400, step: 1, default: 60, doc: 'Thickness of the rock layer (scene units); the viewer starts in its middle' },
      ],
    },
    {
      key: 'cluster', label: 'Amas', visibleIf: isCluster, category: 'layout',
      fields: [
        { type: 'number', key: 'radius', label: 'Rayon', min: 10, max: 500, step: 1, default: 80, doc: 'Radius of the swarm (scene units); the viewer starts at its center' },
      ],
    },
    {
      key: 'rocks', label: 'Rochers', category: 'rocks',
      fields: [
        { type: 'number', key: 'sizeMin', label: 'Taille minimale', min: 0.02, max: 5, step: 0.01, default: 0.1, doc: 'Smallest rock radius (scene units)' },
        { type: 'number', key: 'sizeMax', label: 'Taille maximale', min: 0.2, max: 25, step: 0.1, default: 3, random: [1.5, 7], doc: 'Largest rock radius (scene units); keep it below the spacing' },
        { type: 'number', key: 'smallRatio', label: 'Proportion de petits', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'How strongly small rocks dominate (natural fields: 0.5-0.8)' },
        { type: 'number', key: 'irregularity', label: 'Irrégularité', min: 0, max: 1.5, step: 0.01, default: 0.6, doc: 'Lumpy, potato-like shapes; 0 = nearly spherical, 1 = very lumpy, 1.5 = jagged, broken-looking' },
        { type: 'number', key: 'elongation', label: 'Allongement', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'How elongated the rocks are' },
        { type: 'number', key: 'craters', label: 'Cratères', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Impact craters on the rocks' },
      ],
    },
    {
      key: 'material', label: 'Matière', category: 'rocks',
      fields: [
        { type: 'number', key: 'ice', label: 'Part de glace', min: 0, max: 1, step: 0.01, default: 0.1, doc: 'Fraction of icy rocks (outer belts, comets, ring systems: high)' },
        { type: 'number', key: 'metal', label: 'Part de métal', min: 0, max: 1, step: 0.01, default: 0.1, doc: 'Fraction of metallic rocks (shiny, nickel-iron)' },
        { type: 'number', key: 'coverage', label: 'Recouvrement', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'How much of each icy or metallic rock is coated, varying from rock to rock: 0.2 = small frost patches or metal veins on bare rock, 0.6 = mixed (some partly, some fully coated), 1 = mostly fully coated' },
        { type: 'color', key: 'rock1', label: 'Roche claire', default: '#7a7068', doc: 'Light rock color' },
        { type: 'color', key: 'rock2', label: 'Roche sombre', default: '#3f3832', doc: 'Dark rock color' },
        { type: 'color', key: 'iceColor', label: 'Glace', default: '#cfe0ee', doc: 'Ice color' },
        { type: 'color', key: 'metalColor', label: 'Métal', default: '#8f8a84', doc: 'Metal color' },
        { type: 'number', key: 'variety', label: 'Variété', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Color variation between rocks' },
      ],
    },
    {
      key: 'dust', label: 'Poussière', category: 'mood',
      fields: [
        { type: 'number', key: 'amount', label: 'Quantité', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'Fine dust and pebbles floating between the rocks' },
        { type: 'number', key: 'haze', label: 'Brume', min: 0, max: 1, step: 0.01, default: 0.35, doc: 'Dusty haze that fades distant rocks (depth, atmosphere)' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#a8977f', doc: 'Dust and haze color' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0, max: 3, step: 0.01, default: 1, doc: 'Dust brightness' },
      ],
    },
    {
      key: 'motion', label: 'Mouvement', category: 'mood',
      fields: [
        { type: 'number', key: 'drift', label: 'Dérive', min: 0, max: 1, step: 0.01, default: 0.1, doc: 'The whole field slowly drifts past the viewer (viewer only)' },
        { type: 'number', key: 'spin', label: 'Rotation des rochers', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Speed of each rock spinning on itself (viewer only)' },
      ],
    },
  ],
};

export interface AsteroidsParams {
  seed: number;
  shape: 'field' | 'belt' | 'cluster';
  space: { spacing: number; depth: number; clumping: number };
  belt: { thickness: number };
  cluster: { radius: number };
  rocks: { sizeMin: number; sizeMax: number; smallRatio: number; irregularity: number; elongation: number; craters: number };
  material: { ice: number; metal: number; coverage: number; rock1: string; rock2: string; iceColor: string; metalColor: string; variety: number };
  dust: { amount: number; haze: number; color: string; brightness: number };
  motion: { drift: number; spin: number };
}
