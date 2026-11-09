import type { ObjectSpec } from './spec.ts';

export const skyboxSpec: ObjectSpec = {
  type: 'skybox',
  label: 'Skybox',
  version: 1,
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 4242, doc: 'Random seed; change it for a different layout with the same style' },
    { type: 'color', key: 'background', label: 'Fond', default: '#000000', doc: 'Deep space background tint; keep it near black (e.g. #020308)' },
  ],
  groups: [
    {
      key: 'stars', label: 'Étoiles',
      fields: [
        { type: 'number', key: 'density', label: 'Densité', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Number of stars; 0.2-0.35 typical, 0.5 rich, 1 = very crowded (galactic core)' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0, max: 3, step: 0.01, default: 1, random: [0.7, 1.5], doc: 'Overall star brightness' },
        { type: 'number', key: 'size', label: 'Taille', min: 0.5, max: 3, step: 0.01, default: 1, doc: 'Apparent size of stars (1 = pin-sharp)' },
        { type: 'number', key: 'colors', label: 'Variété de couleurs', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Color variety from red-orange to blue-white stars; 0 = all white' },
        { type: 'number', key: 'glow', label: 'Halo des étoiles brillantes', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'Soft halo around the brightest stars' },
      ],
    },
    {
      key: 'milkyWay', label: 'Voie lactée',
      fields: [
        { type: 'number', key: 'intensity', label: 'Intensité', min: 0, max: 3, step: 0.01, default: 0.55, random: [0.3, 1.2], doc: 'Brightness of the galactic band; 0 = none, 0.4-0.7 typical (discreet backdrop), 1.5+ = dominant' },
        { type: 'number', key: 'width', label: 'Largeur', min: 0.03, max: 0.6, step: 0.005, default: 0.16, random: [0.08, 0.3], doc: 'Angular width of the band' },
        { type: 'number', key: 'tilt', label: 'Inclinaison (°)', min: -90, max: 90, step: 1, default: 25, doc: 'Tilt of the band relative to the horizon, degrees' },
        { type: 'number', key: 'rotation', label: 'Rotation (°)', min: 0, max: 360, step: 1, default: 40, doc: 'Where the bright galactic core sits around the horizon, degrees' },
        { type: 'number', key: 'core', label: 'Bulbe central', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Brightness of the galactic core bulge' },
        { type: 'number', key: 'dust', label: 'Bandes de poussière', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Dark dust lanes along the band' },
        { type: 'int', key: 'dustPattern', label: 'Motif des poussières', min: 0, max: 99, default: 0, doc: 'Variant of the dust lane shapes: each value draws a different pattern, 0 = the classic one' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#c8cde4', doc: 'Disc color (Milky Way: bluish grey white)' },
        { type: 'color', key: 'coreColor', label: 'Couleur du bulbe', default: '#f4d8b2', doc: 'Core bulge color, also warms the disc near the core (Milky Way: cream)' },
      ],
    },
    {
      key: 'nebula', label: 'Nébuleuses',
      fields: [
        { type: 'number', key: 'amount', label: 'Quantité', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'Sky coverage of nebulae; 0 = none, 1 = sky full of gas' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0, max: 3, step: 0.01, default: 0.7, random: [0.4, 1.4], doc: 'Nebula emission brightness' },
        { type: 'number', key: 'size', label: 'Taille', min: 0.3, max: 4, step: 0.01, default: 1, doc: 'Size of nebula structures' },
        { type: 'number', key: 'wisps', label: 'Filaments', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Thin wispy filaments versus soft clouds' },
        { type: 'number', key: 'turbulence', label: 'Turbulence', min: 0, max: 2, step: 0.01, default: 0.9, doc: 'Swirly distortion of the gas' },
        { type: 'number', key: 'dust', label: 'Poussière sombre', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Dark dust clouds that hide stars and gas' },
        { type: 'color', key: 'color1', label: 'Couleur 1', default: '#3a5bd9', doc: 'Main gas color (e.g. blue reflection, red hydrogen #c8325a, teal oxygen #2fb8a8)' },
        { type: 'color', key: 'color2', label: 'Couleur 2', default: '#b3367a', doc: 'Secondary gas color' },
        { type: 'color', key: 'color3', label: 'Cœurs chauds', default: '#ffd2a8', doc: 'Color of the brightest dense cores' },
      ],
    },
    {
      key: 'galaxies', label: 'Galaxies lointaines',
      fields: [
        { type: 'int', key: 'count', label: 'Nombre', min: 0, max: 12, default: 3, doc: 'Small distant galaxies scattered in the sky' },
        { type: 'number', key: 'size', label: 'Taille', min: 0.3, max: 3, step: 0.01, default: 1, doc: 'Apparent size of distant galaxies' },
      ],
    },
  ],
};

export interface SkyboxParams {
  seed: number;
  background: string;
  stars: { density: number; brightness: number; size: number; colors: number; glow: number };
  milkyWay: { intensity: number; width: number; tilt: number; rotation: number; core: number; dust: number; dustPattern: number; color: string; coreColor: string };
  nebula: { amount: number; brightness: number; size: number; wisps: number; turbulence: number; dust: number; color1: string; color2: string; color3: string };
  galaxies: { count: number; size: number };
}
