import type { ObjectSpec, Params } from './spec.ts';

const isBelt = (p: Params) => p.shape === 'belt';
const isCluster = (p: Params) => p.shape === 'cluster';

export const asteroidsSpec: ObjectSpec = {
  type: 'asteroids',
  label: 'Astéroïdes',
  version: 1,
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 2024, doc: 'Random seed for rock shapes and placement' },
    {
      type: 'enum', key: 'shape', label: 'Disposition', default: 'belt',
      doc: 'belt = ring of asteroids around an empty center (a star or planet can sit there in a scene); cluster = a field or swarm of rocks',
      options: [
        { value: 'belt', label: 'Ceinture' },
        { value: 'cluster', label: 'Amas' },
      ],
    },
  ],
  groups: [
    {
      key: 'layout', label: 'Répartition',
      fields: [
        { type: 'int', key: 'count', label: 'Nombre de rochers', min: 50, max: 20000, default: 2500, doc: 'Number of asteroids; 500 sparse, 2500 typical, 10000+ dense (fewer may be shown on weak devices, exports keep all)' },
        { type: 'number', key: 'clumping', label: 'Regroupement', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'How much rocks gather into denser clumps with gaps between' },
      ],
    },
    {
      key: 'belt', label: 'Ceinture', visibleIf: isBelt,
      fields: [
        { type: 'number', key: 'inner', label: 'Rayon intérieur', min: 1, max: 30, step: 0.1, default: 4, doc: 'Inner radius of the belt (scene units)' },
        { type: 'number', key: 'outer', label: 'Rayon extérieur', min: 1.5, max: 40, step: 0.1, default: 7, doc: 'Outer radius of the belt (must exceed inner)' },
        { type: 'number', key: 'thickness', label: 'Épaisseur', min: 0, max: 3, step: 0.01, default: 0.35, doc: 'Vertical thickness of the belt' },
      ],
    },
    {
      key: 'cluster', label: 'Amas', visibleIf: isCluster,
      fields: [
        { type: 'number', key: 'size', label: 'Étendue', min: 0.5, max: 20, step: 0.1, default: 4, doc: 'Diameter of the cluster (scene units)' },
        { type: 'number', key: 'flatness', label: 'Aplatissement', min: 0, max: 1, step: 0.01, default: 0.3, doc: '0 = round swarm, 1 = flat sheet of rocks' },
      ],
    },
    {
      key: 'rocks', label: 'Rochers',
      fields: [
        { type: 'number', key: 'sizeMin', label: 'Taille minimale', min: 0.005, max: 0.5, step: 0.005, default: 0.02, doc: 'Smallest rock radius (scene units)' },
        { type: 'number', key: 'sizeMax', label: 'Taille maximale', min: 0.05, max: 3, step: 0.01, default: 0.35, doc: 'Largest rock radius (scene units)' },
        { type: 'number', key: 'smallRatio', label: 'Proportion de petits', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'How strongly small rocks dominate (natural belts: 0.5-0.8)' },
        { type: 'number', key: 'irregularity', label: 'Irrégularité', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Lumpy, potato-like shapes; 0 = nearly spherical' },
        { type: 'number', key: 'elongation', label: 'Allongement', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'How elongated the rocks are' },
        { type: 'number', key: 'craters', label: 'Cratères', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Impact craters on the rocks' },
      ],
    },
    {
      key: 'material', label: 'Matière',
      fields: [
        { type: 'number', key: 'ice', label: 'Part de glace', min: 0, max: 1, step: 0.01, default: 0.1, doc: 'Fraction of icy rocks (outer belts, comets, ring systems: high)' },
        { type: 'number', key: 'metal', label: 'Part de métal', min: 0, max: 1, step: 0.01, default: 0.1, doc: 'Fraction of metallic rocks (shiny, nickel-iron)' },
        { type: 'color', key: 'rock1', label: 'Roche claire', default: '#7a7068', doc: 'Light rock color' },
        { type: 'color', key: 'rock2', label: 'Roche sombre', default: '#3f3832', doc: 'Dark rock color' },
        { type: 'color', key: 'iceColor', label: 'Glace', default: '#cfe0ee', doc: 'Ice color' },
        { type: 'color', key: 'metalColor', label: 'Métal', default: '#8f8a84', doc: 'Metal color' },
        { type: 'number', key: 'variety', label: 'Variété', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Color variation between rocks' },
      ],
    },
    {
      key: 'dust', label: 'Poussière',
      fields: [
        { type: 'number', key: 'amount', label: 'Quantité', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'Fine dust and pebbles between the rocks' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#a8977f', doc: 'Dust color' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0, max: 3, step: 0.01, default: 1, doc: 'Dust brightness' },
      ],
    },
    {
      key: 'motion', label: 'Mouvement',
      fields: [
        { type: 'number', key: 'orbit', label: 'Révolution', min: 0, max: 1, step: 0.01, default: 0.1, doc: 'Speed of the whole belt turning (viewer only)' },
        { type: 'number', key: 'spin', label: 'Rotation des rochers', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Speed of each rock spinning on itself (viewer only)' },
      ],
    },
  ],
};

export interface AsteroidsParams {
  seed: number;
  shape: 'belt' | 'cluster';
  layout: { count: number; clumping: number };
  belt: { inner: number; outer: number; thickness: number };
  cluster: { size: number; flatness: number };
  rocks: { sizeMin: number; sizeMax: number; smallRatio: number; irregularity: number; elongation: number; craters: number };
  material: { ice: number; metal: number; rock1: string; rock2: string; iceColor: string; metalColor: string; variety: number };
  dust: { amount: number; color: string; brightness: number };
  motion: { orbit: number; spin: number };
}
