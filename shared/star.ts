import type { ObjectSpec } from './spec.ts';

export const starSpec: ObjectSpec = {
  type: 'star',
  label: 'Étoile',
  version: 1,
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 777, doc: 'Random seed; change it for a different surface layout with the same style' },
    { type: 'number', key: 'temperature', label: 'Température (K)', min: 1800, max: 40000, step: 50, default: 5800, doc: 'Surface temperature in kelvin, sets the color: red dwarf 3000, orange 4500, Sun 5800, white 9000, blue giant 20000-40000' },
    { type: 'number', key: 'radiusSolar', label: 'Rayon (soleils)', min: 0.05, max: 1500, step: 0.05, default: 1, doc: 'Physical radius in solar radii (red dwarf 0.3, Sun 1, blue giant 10, red supergiant 500-1000); used for scale in scenes', note: 'controls.scaleNote' },
  ],
  groups: [
    {
      key: 'look', label: 'Couleur et éclat',
      fields: [
        { type: 'color', key: 'tint', label: 'Teinte artistique', default: '#ffffff', doc: 'Artistic tint multiplied with the temperature color; keep #ffffff for a physically plausible star' },
        { type: 'number', key: 'tintAmount', label: 'Force de la teinte', min: 0, max: 1, step: 0.01, default: 0, doc: 'How much the artistic tint replaces the temperature color' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0.2, max: 5, step: 0.01, default: 1, doc: 'Overall brightness of the star; above 1.5 the disk saturates to white' },
        { type: 'number', key: 'limbDarkening', label: 'Assombrissement du bord', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Darker, redder edge of the disk (0.6 for the Sun)' },
      ],
    },
    {
      key: 'surface', label: 'Surface',
      fields: [
        { type: 'number', key: 'granulation', label: 'Granulation', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Contrast of convection cells (boiling surface)' },
        { type: 'number', key: 'cellSize', label: 'Taille des cellules', min: 0.2, max: 3, step: 0.01, default: 1, doc: 'Size of convection cells; giants have huge cells (2-3)' },
        { type: 'number', key: 'spots', label: 'Taches', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Amount of dark starspots in mid latitudes; 0 = quiet star' },
        { type: 'number', key: 'turbulence', label: 'Turbulence', min: 0, max: 2, step: 0.01, default: 0.8, doc: 'Swirly plasma flows on the surface' },
        { type: 'number', key: 'speed', label: 'Animation', min: 0, max: 2, step: 0.01, default: 0.5, doc: 'Speed of the boiling surface animation in the viewer' },
      ],
    },
    {
      key: 'corona', label: 'Couronne',
      fields: [
        { type: 'number', key: 'intensity', label: 'Intensité', min: 0, max: 3, step: 0.01, default: 1, doc: 'Brightness of the glowing corona around the star' },
        { type: 'number', key: 'size', label: 'Étendue', min: 1.2, max: 6, step: 0.01, default: 2.5, doc: 'Corona extent in star radii' },
        { type: 'number', key: 'streamers', label: 'Jets coronaux', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Radial streamers and rays in the corona' },
        { type: 'number', key: 'prominences', label: 'Protubérances', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'Flame-like plasma arcs on the edge of the disk' },
      ],
    },
    {
      key: 'flare', label: 'Effets de lentille',
      fields: [
        { type: 'number', key: 'glow', label: 'Halo', min: 0, max: 2, step: 0.01, default: 0.6, doc: 'Wide soft glow around the star, as seen through a camera lens' },
        { type: 'int', key: 'spikes', label: 'Aigrettes', min: 0, max: 8, default: 0, doc: 'Number of diffraction spikes (0, 4, 6 or 8); cinematic but not physical' },
        { type: 'number', key: 'streak', label: 'Traînée anamorphique', min: 0, max: 1, step: 0.01, default: 0, doc: 'Horizontal anamorphic lens streak, very cinematic (Mass Effect, J.J. Abrams style)' },
      ],
    },
  ],
};

export interface StarParams {
  seed: number;
  temperature: number;
  radiusSolar: number;
  look: { tint: string; tintAmount: number; brightness: number; limbDarkening: number };
  surface: { granulation: number; cellSize: number; spots: number; turbulence: number; speed: number };
  corona: { intensity: number; size: number; streamers: number; prominences: number };
  flare: { glow: number; spikes: number; streak: number };
}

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
