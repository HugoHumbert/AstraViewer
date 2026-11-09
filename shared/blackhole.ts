import type { ObjectSpec, Params } from './spec.ts';

/** Perturbations limitées à une région du disque : son angle et sa distance comptent (sinon, curseurs masqués). */
const localRegion = (p: Params) => {
  const d = p.disk as Record<string, number> | undefined;
  return !!d && d.perturbation > 0 && d.perturbationExtent < 1;
};

export const blackholeSpec: ObjectSpec = {
  type: 'blackhole',
  label: 'Trou noir',
  version: 1,
  // Dé : sans disque, l'image est presque vide (une ombre sur les étoiles). Le dé l'éteignait une fois sur
  // quatre ; il ne le fait plus qu'une fois sur douze environ (choix d'Hugo, 2026-11-09).
  constrain: (p, rand) => {
    const disk = p.disk as Record<string, unknown>;
    if (disk.enabled === false && rand() < 0.67) disk.enabled = true;
  },
  root: [
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 314, doc: 'Random seed for the accretion disk structure' },
    { type: 'number', key: 'massLog10', label: 'Masse', readout: 'solarMassLog10', min: 0.5, max: 10.5, step: 0.1, default: 1, doc: 'Mass as a power of ten in solar masses: 1 = 10 suns (stellar black hole), 6.6 = Sagittarius A*, 9.8 = M87*; used for scale in scenes', help: 'controls.scaleNote' },
  ],
  groups: [
    {
      key: 'disk', label: "Disque d'accrétion",
      fields: [
        { type: 'bool', key: 'enabled', label: 'Activé', default: true, doc: 'Whether the black hole has a glowing accretion disk' },
        { type: 'number', key: 'inner', label: 'Rayon intérieur', min: 1.5, max: 10, step: 0.05, default: 3, doc: 'Inner disk edge in Schwarzschild radii (3 = innermost stable orbit)' },
        { type: 'number', key: 'outer', label: 'Rayon extérieur', min: 4, max: 40, step: 0.1, default: 14, doc: 'Outer disk edge in Schwarzschild radii' },
        { type: 'number', key: 'temperature', label: 'Température (K)', min: 1500, max: 40000, step: 50, default: 4500, random: [2500, 12000], doc: 'Peak temperature near the inner edge, sets the colors: 3000 orange-red, 4500 golden (Interstellar), 7000 white, 15000+ blue-white' },
        { type: 'number', key: 'brightness', label: 'Luminosité', min: 0, max: 5, step: 0.01, default: 1, random: [0.6, 1.5], doc: 'Disk brightness' },
        { type: 'number', key: 'opacity', label: 'Opacité', min: 0, max: 1, step: 0.01, default: 0.9, doc: 'How opaque the disk gas is' },
        { type: 'number', key: 'turbulence', label: 'Turbulence', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Streaks, arcs and clumps in the swirling gas' },
        { type: 'number', key: 'perturbation', label: 'Perturbations', min: 0, max: 1, step: 0.01, default: 0, doc: 'Rough, churning relief of the disk gas: clumps and ridges stretched along the orbit, catching the light (like Gargantua close up in Interstellar). 0 = smooth flat disk, 0.4-0.7 = clearly turbulent, 1 = wild' },
        { type: 'number', key: 'perturbationSize', label: 'Taille des perturbations', min: 0.3, max: 3, step: 0.01, default: 1, doc: 'Size of the clumps and ridges: 0.3 = fine grain, 1 = medium, 3 = large swells' },
        { type: 'number', key: 'perturbationExtent', label: 'Étendue des perturbations', min: 0.05, max: 1, step: 0.01, default: 1, doc: 'How much of the disk is disturbed: 1 = the whole disk, lower = only one region (placed by angle and distance)' },
        { type: 'number', key: 'perturbationAngle', label: 'Angle des perturbations (°)', min: 0, max: 360, step: 1, default: 0, doc: 'Where the disturbed region is around the disk, degrees (only when the extent is below 1)', visibleIf: (p) => localRegion(p) },
        { type: 'number', key: 'perturbationDistance', label: 'Distance des perturbations', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Distance of the disturbed region from the black hole: 0 = inner edge of the disk, 1 = outer edge (only when the extent is below 1)', visibleIf: (p) => localRegion(p) },
        { type: 'number', key: 'tilt', label: 'Inclinaison (°)', min: -90, max: 90, step: 0.5, default: 6, doc: 'Sideways tilt of the disk plane in the image (roll), degrees' },
        { type: 'number', key: 'pitch', label: 'Bascule (°)', min: -90, max: 90, step: 0.5, default: 0, doc: 'Tips the disk towards the viewer around the horizontal axis, degrees, without moving the camera (the background stays the same): 0 = nearly edge-on, 20-45 = seen from above like a tilted ring, 90 = face-on; negative = seen from below' },
        { type: 'number', key: 'speed', label: 'Vitesse de rotation', min: 0, max: 2, step: 0.01, default: 0.5, doc: 'Speed at which the disk spins on itself in the viewer (animation only)' },
        { type: 'color', key: 'tint', label: 'Couleur', default: '#ffffff', doc: 'Disk color: white keeps the physical temperature colors; any other color replaces them, the more saturated the stronger', note: 'controls.tintNote' },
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
        { type: 'number', key: 'intensity', label: 'Intensité', min: 0, max: 3, step: 0.01, default: 1, random: [0.4, 1.5], doc: 'Jet brightness' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#8fb4ff', doc: 'Jet color (synchrotron light is bluish)' },
      ],
    },
  ],
};

export interface BlackholeParams {
  seed: number;
  massLog10: number;
  disk: { enabled: boolean; inner: number; outer: number; temperature: number; brightness: number; opacity: number; turbulence: number; perturbation: number; perturbationSize: number; perturbationExtent: number; perturbationAngle: number; perturbationDistance: number; tilt: number; pitch: number; speed: number; tint: string };
  relativity: { lensing: number; doppler: number; redshift: number };
  jets: { enabled: boolean; length: number; width: number; intensity: number; color: string };
}
