import type { ObjectSpec } from './spec.ts';

export const blackholeSpec: ObjectSpec = {
  type: 'blackhole',
  label: 'Trou noir',
  version: 1,
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 314, doc: 'Random seed for the accretion disk structure' },
    { type: 'number', key: 'massLog10', label: 'Masse (10^x soleils)', min: 0.5, max: 10.5, step: 0.1, default: 1, doc: 'Mass as a power of ten in solar masses: 1 = 10 suns (stellar black hole), 6.6 = Sagittarius A*, 9.8 = M87*; used for scale in scenes', note: 'controls.scaleNote' },
  ],
  groups: [
    {
      key: 'disk', label: "Disque d'accrétion",
      fields: [
        { type: 'bool', key: 'enabled', label: 'Activé', default: true, doc: 'Whether the black hole has a glowing accretion disk' },
        { type: 'number', key: 'inner', label: 'Rayon intérieur', min: 1.5, max: 10, step: 0.05, default: 3, doc: 'Inner disk edge in Schwarzschild radii (3 = innermost stable orbit)' },
        { type: 'number', key: 'outer', label: 'Rayon extérieur', min: 4, max: 40, step: 0.1, default: 14, doc: 'Outer disk edge in Schwarzschild radii' },
        { type: 'number', key: 'temperature', label: 'Température (K)', min: 1500, max: 40000, step: 50, default: 4500, doc: 'Peak temperature near the inner edge, sets the colors: 3000 orange-red, 4500 golden (Interstellar), 7000 white, 15000+ blue-white' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0, max: 5, step: 0.01, default: 1, doc: 'Disk brightness' },
        { type: 'number', key: 'opacity', label: 'Opacité', min: 0, max: 1, step: 0.01, default: 0.9, doc: 'How opaque the disk gas is' },
        { type: 'number', key: 'turbulence', label: 'Turbulence', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Streaks, arcs and clumps in the swirling gas' },
        { type: 'number', key: 'tilt', label: 'Inclinaison (°)', min: -90, max: 90, step: 0.5, default: 6, doc: 'Tilt of the disk plane, degrees' },
        { type: 'number', key: 'speed', label: 'Rotation', min: 0, max: 2, step: 0.01, default: 0.5, doc: 'Speed of the disk rotation in the viewer' },
        { type: 'color', key: 'tint', label: 'Teinte artistique', default: '#ffffff', doc: 'Artistic tint over the temperature colors; keep #ffffff for physical colors' },
        { type: 'number', key: 'tintAmount', label: 'Force de la teinte', min: 0, max: 1, step: 0.01, default: 0, doc: 'How much the artistic tint replaces the temperature colors' },
      ],
    },
    {
      key: 'relativity', label: 'Effets relativistes',
      fields: [
        { type: 'number', key: 'lensing', label: 'Lentille gravitationnelle', min: 0, max: 1.5, step: 0.01, default: 1, doc: 'Strength of light bending; 1 = physical' },
        { type: 'number', key: 'doppler', label: 'Effet Doppler', min: 0, max: 1, step: 0.01, default: 0.7, doc: 'The side of the disk coming toward the camera is brighter and bluer; 1 = physical, Interstellar used about 0' },
        { type: 'number', key: 'redshift', label: 'Décalage gravitationnel', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Light from near the horizon is dimmer and redder' },
      ],
    },
    {
      key: 'jets', label: 'Jets relativistes',
      fields: [
        { type: 'bool', key: 'enabled', label: 'Activés', default: false, doc: 'Twin plasma jets along the rotation axis (quasars, active black holes)' },
        { type: 'number', key: 'length', label: 'Longueur', min: 5, max: 60, step: 0.5, default: 30, doc: 'Jet length in Schwarzschild radii' },
        { type: 'number', key: 'width', label: 'Largeur', min: 0.1, max: 3, step: 0.01, default: 0.6, doc: 'Jet width' },
        { type: 'number', key: 'intensity', label: 'Intensité', min: 0, max: 3, step: 0.01, default: 1, doc: 'Jet brightness' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#8fb4ff', doc: 'Jet color (synchrotron light is bluish)' },
      ],
    },
  ],
};

export interface BlackholeParams {
  seed: number;
  massLog10: number;
  disk: { enabled: boolean; inner: number; outer: number; temperature: number; brightness: number; opacity: number; turbulence: number; tilt: number; speed: number; tint: string; tintAmount: number };
  relativity: { lensing: number; doppler: number; redshift: number };
  jets: { enabled: boolean; length: number; width: number; intensity: number; color: string };
}
