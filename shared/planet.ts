import type { ObjectSpec, Params, Value } from './spec.ts';

const isRocky = (p: Params) => p.kind === 'terrestrial';
const isGas = (p: Params) => p.kind === 'gas';

export const planetSpec: ObjectSpec = {
  type: 'planet',
  label: 'Planète',
  version: 5,
  root: [
    {
      type: 'enum', key: 'kind', label: 'Type', default: 'terrestrial',
      doc: 'terrestrial = solid surface (rocky, ocean, desert, ice, lava worlds, moons); gas = gas giant with bands',
      options: [
        { value: 'terrestrial', label: 'Tellurique' },
        { value: 'gas', label: 'Géante gazeuse' },
      ],
    },
    { type: 'int', key: 'seed', label: 'Graine', min: 0, max: 99999, default: 1234, doc: 'Random seed; change it for a different layout with the same style' },
    { type: 'number', key: 'radiusKm', label: 'Rayon (km)', min: 200, max: 150000, step: 100, default: 6371, doc: 'Physical radius in km (Earth 6371, Moon 1737, Jupiter 69911); used for scale in scenes', note: 'controls.scaleNote' },
  ],
  // Avant la version 5, les tempêtes gazeuses étaient deux champs du groupe « gas ».
  migrate: (src) => {
    const gas = src.gas as Record<string, unknown> | undefined;
    if (!gas || src.gasStorms || (gas.storms === undefined && gas.storm === undefined)) return src;
    const count = typeof gas.storms === 'number' ? gas.storms : 2;
    return { ...src, gasStorms: { count, great: count > 0 ? 1.6 : 0, greatLatitude: -22, greatLongitude: 0, size: 1, stretch: 0.4, swirl: 0.67, latitude: 46, color: gas.storm, strength: 0.85 } };
  },
  constrain: (p, rand) => {
    const g = (k: string) => p[k] as Record<string, Value>;
    // Anneaux : un vrai anneau (extérieur bien au-delà de l'intérieur), dans un seul plan le plus souvent.
    const r = g('rings');
    if ((r.outer as number) < (r.inner as number) + 0.4) r.outer = Math.min(6, (r.inner as number) + 0.4 + rand() * 1.2);
    if (rand() < 0.85) r.tiltSpread = 0;
  },
  groups: [
    {
      key: 'terrain', label: 'Relief', visibleIf: isRocky,
      fields: [
        { type: 'number', key: 'size', label: 'Taille des continents', min: 0.25, max: 4, step: 0.01, default: 1, doc: 'Size of landmasses: 0.3 = many small islands, 1 = Earth-like continents, 3+ = a few huge supercontinents' },
        { type: 'int', key: 'detail', label: 'Détail', min: 2, max: 10, default: 7, doc: 'Noise octaves; more = finer coastlines and terrain' },
        { type: 'number', key: 'warp', label: 'Torsion', min: 0, max: 2, step: 0.01, default: 0.6, doc: 'Domain warping: swirly, organic, eroded-looking shapes' },
        { type: 'number', key: 'mountains', label: 'Montagnes', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Amount of mountain ranges on land' },
        { type: 'number', key: 'ridges', label: 'Crêtes', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Sharpness of mountain ridges' },
        { type: 'number', key: 'craters', label: 'Cratères', min: 0, max: 1, step: 0.01, default: 0, doc: 'Impact craters. 0 for worlds with oceans or thick atmosphere (erosion erases them); 0.3-0.9 for moons and airless rocks' },
        { type: 'number', key: 'craterSize', label: 'Taille des cratères', min: 0.3, max: 3, step: 0.01, default: 1, doc: 'Size of craters: 0.3 = many small pits, 1 = typical, 3 = a few giant impact basins' },
        { type: 'number', key: 'north', label: 'Terres au nord / au sud', min: -1, max: 1, step: 0.01, default: 0, doc: 'Where land gathers: 1 = mostly in the northern hemisphere, -1 = mostly in the south, 0 = anywhere' },
        { type: 'number', key: 'equator', label: 'Terres à l’équateur / aux pôles', min: -1, max: 1, step: 0.01, default: 0, doc: 'Where land gathers: 1 = a continental belt around the equator, -1 = polar continents with an equatorial ocean, 0 = anywhere' },
        { type: 'number', key: 'relief', label: 'Intensité du relief', min: 0, max: 3, step: 0.01, default: 1, doc: 'Visual strength of surface bumps (normal map); 1 typical' },
      ],
    },
    {
      key: 'ocean', label: 'Océans', visibleIf: isRocky,
      fields: [
        { type: 'number', key: 'level', label: 'Niveau', min: 0, max: 1, step: 0.01, default: 0.55, doc: 'Ocean coverage: 0 = no ocean (dry world), 0.5 = half, 1 = water world' },
        { type: 'color', key: 'deep', label: 'Profond', default: '#06213d', doc: 'Deep ocean color, much darker than the shallow color (Earth: #06213d)' },
        { type: 'color', key: 'shallow', label: 'Côtier', default: '#1c6a85', doc: 'Shallow coastal water color (Earth: #1c6a85)' },
      ],
    },
    {
      key: 'land', label: 'Couleurs du sol', visibleIf: isRocky,
      fields: [
        { type: 'color', key: 'lowland', label: 'Plaines', default: '#3f5f2a', doc: 'Low altitude color (vegetation, sand, basalt...)' },
        { type: 'color', key: 'dry', label: 'Zones sèches', default: '#a68b5b', doc: 'Arid regions color, mixed with lowland by a moisture pattern' },
        { type: 'color', key: 'highland', label: 'Plateaux', default: '#6b5a44', doc: 'Mid altitude color' },
        { type: 'color', key: 'rock', label: 'Roche', default: '#77716b', doc: 'High altitude bare rock color' },
        { type: 'color', key: 'snow', label: 'Sommets', default: '#eef1f5', doc: 'Peak color (snow or pale rock)' },
        { type: 'number', key: 'moisture', label: 'Humidité', min: 0, max: 1, step: 0.01, default: 0.55, doc: '0 = everything uses the dry color, 1 = everything uses the lowland color' },
        { type: 'number', key: 'snowLine', label: 'Limite des neiges', min: 0, max: 1, step: 0.01, default: 0.75, doc: 'Relative altitude where the peak color starts; 0.7-0.85 typical; low values paint most of the land with the peak color; 1 = none' },
      ],
    },
    {
      key: 'ice', label: 'Glace', visibleIf: isRocky,
      fields: [
        { type: 'number', key: 'caps', label: 'Calottes polaires', min: 0, max: 1, step: 0.01, default: 0.25, doc: 'Polar ice caps extent; 1 = fully frozen world' },
        { type: 'number', key: 'balance', label: 'Calotte nord / sud', min: -1, max: 1, step: 0.01, default: 0, doc: 'Cap asymmetry: 1 = only a north cap (double size), -1 = only a south cap, 0 = equal caps' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#e6eef7', doc: 'Ice color' },
      ],
    },
    {
      key: 'lava', label: 'Lave', visibleIf: isRocky,
      fields: [
        { type: 'number', key: 'amount', label: 'Quantité', min: 0, max: 1, step: 0.01, default: 0, doc: 'Glowing lava cracks in low terrain. 0 for most planets; 0.1-0.3 = a few volcanic regions; 0.5-0.8 = hellish lava world; above 0.75 basins become lava seas' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#ff5a1a', doc: 'Lava glow color' },
        { type: 'number', key: 'intensity', label: 'Intensité', min: 0, max: 10, step: 0.1, default: 3, doc: 'Lava glow brightness' },
      ],
    },
    {
      key: 'cities', label: 'Villes', visibleIf: isRocky,
      fields: [
        { type: 'number', key: 'amount', label: 'Urbanisation', min: 0, max: 1, step: 0.01, default: 0, doc: 'City lights on the night side: 0 = uninhabited, 0.3 = Earth today, 0.7+ = heavily urbanized, 1 = ecumenopolis' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#ffb066', doc: 'City light color (sodium orange #ffb066, LED white #fff2dd, sci-fi cyan #66e0ff)' },
        { type: 'number', key: 'intensity', label: 'Intensité', min: 0, max: 3, step: 0.01, default: 1, doc: 'City light brightness' },
        { type: 'number', key: 'day', label: 'Marque de jour', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'How visible cities are on the day side (grey urban patches following the night lights pattern); 0 = invisible by day' },
        { type: 'color', key: 'dayColor', label: 'Couleur de jour', default: '#85827d', doc: 'Color of urban areas seen by day (concrete grey #85827d, sandstone #b39a76, alien metal #6f8ea0)' },
      ],
    },
    {
      key: 'gas', label: 'Bandes gazeuses', visibleIf: isGas,
      fields: [
        { type: 'int', key: 'bands', label: 'Nombre de bandes', min: 2, max: 40, default: 14, doc: 'Number of latitude bands' },
        { type: 'number', key: 'turbulence', label: 'Turbulence', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Swirls and eddies along bands' },
        { type: 'number', key: 'contrast', label: 'Contraste', min: 0, max: 1, step: 0.01, default: 0.6, doc: 'Color difference between bands' },
        { type: 'color', key: 'color1', label: 'Couleur 1', default: '#e3d3b4', doc: 'Band palette color 1 (light zones)' },
        { type: 'color', key: 'color2', label: 'Couleur 2', default: '#b9875a', doc: 'Band palette color 2 (dark belts)' },
        { type: 'color', key: 'color3', label: 'Couleur 3', default: '#8c5a3c', doc: 'Band palette color 3' },
      ],
    },
    {
      key: 'gasStorms', label: 'Tempêtes', visibleIf: isGas,
      fields: [
        { type: 'int', key: 'count', label: 'Nombre', min: 0, max: 16, default: 3, doc: 'Number of oval storms; the first one is the great storm' },
        { type: 'number', key: 'great', label: 'Grande tempête', min: 0, max: 3, step: 0.01, default: 1.3, doc: 'Size of the great storm (like Jupiter\'s Great Red Spot); 0 = no great storm' },
        { type: 'number', key: 'greatLatitude', label: 'Latitude de la grande tempête (°)', min: -70, max: 70, step: 0.5, default: -22, doc: 'Latitude of the great storm: negative = southern hemisphere (Jupiter\'s Great Red Spot: -22)' },
        { type: 'number', key: 'greatLongitude', label: 'Longitude de la grande tempête (°)', min: -180, max: 180, step: 1, default: 0, doc: 'Longitude of the great storm around the planet' },
        { type: 'number', key: 'size', label: 'Taille des autres', min: 0.2, max: 3, step: 0.01, default: 1, doc: 'Size of the other storms' },
        { type: 'number', key: 'stretch', label: 'Allongement', min: 0, max: 1, step: 0.01, default: 0.4, doc: 'How elongated the ovals are along the bands' },
        { type: 'number', key: 'swirl', label: 'Tourbillon', min: 0, max: 1.5, step: 0.01, default: 0.7, doc: 'Strength of the swirl winding the bands around each storm' },
        { type: 'number', key: 'latitude', label: 'Latitude max (°)', min: 5, max: 75, step: 1, default: 45, doc: 'The other storms appear between this latitude north and south' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#c0583a', doc: 'Storm color (Great Red Spot #c0583a, white ovals #ece6da, dark storms #3a2a3a)' },
        { type: 'number', key: 'strength', label: 'Intensité de la couleur', min: 0, max: 1, step: 0.01, default: 0.85, doc: 'How strongly the storm color shows (0 = storms only visible by their swirl)' },
      ],
    },
    {
      key: 'clouds', label: 'Nuages', visibleIf: isRocky,
      fields: [
        { type: 'number', key: 'coverage', label: 'Couverture', min: 0, max: 1, step: 0.01, default: 0.45, doc: 'Cloud coverage; 0 = no clouds' },
        { type: 'number', key: 'size', label: 'Taille', min: 0.3, max: 5, step: 0.01, default: 1, doc: 'Size of cloud systems: small = scattered fine clouds, large = big cloud masses' },
        { type: 'number', key: 'swirl', label: 'Tourbillons', min: 0, max: 2, step: 0.01, default: 0.8, doc: 'Swirly, cyclone-like distortion of clouds' },
        { type: 'number', key: 'opacity', label: 'Opacité', min: 0, max: 1, step: 0.01, default: 0.9, doc: 'Cloud opacity' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#ffffff', doc: 'Cloud color' },
        { type: 'number', key: 'equator', label: 'Nuages à l’équateur / aux pôles', min: -1, max: 1, step: 0.01, default: 0, doc: 'Where clouds gather: 1 = mostly over the equator, -1 = mostly over the poles, 0 = everywhere' },
        { type: 'number', key: 'bands', label: 'Bandes de latitude', min: 0, max: 1, step: 0.01, default: 0.3, doc: 'Organizes clouds in latitude bands like Earth (equatorial belt, mid-latitude storm tracks, clear subtropics)' },
      ],
    },
    {
      key: 'storms', label: 'Cyclones', visibleIf: isRocky,
      fields: [
        { type: 'int', key: 'count', label: 'Nombre de cyclones', min: 0, max: 12, default: 0, doc: 'Number of visible cyclones / hurricanes (spiral cloud systems with a clear eye); 0 = none, 1-3 typical, 8+ = stormy world' },
        { type: 'number', key: 'size', label: 'Taille', min: 0.2, max: 3, step: 0.01, default: 1, doc: 'Cyclone size (1 = large hurricane)' },
        { type: 'number', key: 'latitude', label: 'Latitude (°)', min: 0, max: 80, step: 1, default: 20, doc: 'Typical latitude of cyclones in degrees (tropical cyclones 10-30, polar storms 60-80)' },
      ],
    },
    {
      key: 'atmosphere', label: 'Atmosphère',
      fields: [
        { type: 'bool', key: 'enabled', label: 'Activée', default: true, doc: 'Whether the planet has a visible atmosphere' },
        { type: 'color', key: 'color', label: 'Couleur', default: '#5c9dff', doc: 'Scattered sky color seen from space (Earth: blue); sunsets get the complementary tint' },
        { type: 'number', key: 'density', label: 'Densité', min: 0, max: 4, step: 0.01, default: 1, doc: 'Atmosphere density / glow strength; Earth 1, thin 0.3, very thick 2-3' },
        { type: 'number', key: 'thickness', label: 'Épaisseur', min: 0.01, max: 0.3, step: 0.005, default: 0.05, doc: 'Atmosphere height relative to planet radius; Earth-like 0.04-0.06' },
      ],
    },
    {
      key: 'rings', label: 'Anneaux',
      fields: [
        { type: 'bool', key: 'enabled', label: 'Activés', default: false, doc: 'Whether the planet has rings' },
        { type: 'number', key: 'inner', label: 'Rayon intérieur', min: 1.05, max: 4, step: 0.01, default: 1.35, doc: 'Inner ring radius, in planet radii' },
        { type: 'number', key: 'outer', label: 'Rayon extérieur', min: 1.1, max: 6, step: 0.01, default: 2.3, doc: 'Outer ring radius, in planet radii (must exceed inner)' },
        { type: 'color', key: 'color1', label: 'Couleur 1', default: '#dccbaa', doc: 'Ring main color' },
        { type: 'color', key: 'color2', label: 'Couleur 2', default: '#7d6e5c', doc: 'Ring secondary color' },
        { type: 'number', key: 'opacity', label: 'Opacité', min: 0, max: 1, step: 0.01, default: 0.85, doc: 'Ring opacity' },
        { type: 'number', key: 'gaps', label: 'Divisions', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'Amount of thin bands and gaps' },
        { type: 'int', key: 'count', label: 'Nombre de ceintures', min: 1, max: 4, default: 1, doc: 'Number of separate ring belts with empty space between them (Saturn-like systems: 2-3)' },
        { type: 'number', key: 'separation', label: 'Vide entre ceintures', min: 0, max: 0.8, step: 0.01, default: 0.25, doc: 'Width of the empty gaps between belts, as a share of each belt slot' },
        { type: 'number', key: 'tiltSpread', label: 'Écart d’inclinaison (°)', min: 0, max: 60, step: 0.5, default: 0, doc: 'Different tilt for each belt, in degrees. Not physically stable (real rings share one plane): keep 0 unless the user wants fantasy', note: 'controls.fantasyNote' },
      ],
    },
    {
      key: 'moons', label: 'Lunes',
      fields: [
        { type: 'int', key: 'count', label: 'Nombre', min: 0, max: 4, default: 0, doc: 'Number of nearby moons shown with the planet (they help show its scale); 0 = none. Only when asked or clearly fitting' },
        { type: 'number', key: 'size', label: 'Taille', min: 0.03, max: 0.6, step: 0.01, default: 0.27, doc: 'Diameter of the largest moon as a share of the planet diameter (Moon/Earth 0.27, Ganymede/Jupiter 0.04, Charon/Pluto 0.5)' },
        { type: 'number', key: 'variety', label: 'Écart de taille', min: 0, max: 1, step: 0.01, default: 0.5, doc: 'How much smaller the other moons are: 0 = all the same size, 1 = very different' },
        { type: 'number', key: 'distance', label: 'Distance', min: 1.5, max: 12, step: 0.1, default: 3.5, doc: 'Orbit of the nearest moon, in planet radii (real moons are much farther, e.g. Moon 60: this is compressed for framing)', note: 'controls.moonDistanceNote' },
        { type: 'number', key: 'inclination', label: 'Inclinaison des orbites (°)', min: 0, max: 45, step: 0.5, default: 6, doc: 'Spread of the orbits around the equatorial plane, in degrees' },
        { type: 'number', key: 'angle', label: 'Position (°)', min: -180, max: 180, step: 1, default: 0, doc: 'Turns all moons around the planet (to bring one in view)' },
        {
          type: 'enum', key: 'style', label: 'Aspect', default: 'rocky',
          doc: 'Look of the moons: rocky = grey cratered (Moon), icy = white with cracks (Europa), rust = reddish dust (Phobos), sulfur = yellow volcanic (Io), mixed = a different look for each',
          options: [
            { value: 'rocky', label: 'Roche grise' },
            { value: 'icy', label: 'Glace' },
            { value: 'rust', label: 'Poussière rouille' },
            { value: 'sulfur', label: 'Soufre volcanique' },
            { value: 'mixed', label: 'Variées' },
          ],
        },
      ],
    },
    {
      key: 'orientation', label: 'Orientation',
      fields: [
        { type: 'number', key: 'tilt', label: 'Inclinaison (°)', min: 0, max: 90, step: 0.5, default: 18, doc: 'Axial tilt in degrees (also tilts the rings)' },
        { type: 'number', key: 'spin', label: 'Rotation', min: 0, max: 1, step: 0.01, default: 0.1, doc: 'Rotation speed in the viewer (visual only)' },
      ],
    },
  ],
};

export interface PlanetParams {
  kind: 'terrestrial' | 'gas';
  seed: number;
  radiusKm: number;
  terrain: { size: number; detail: number; warp: number; mountains: number; ridges: number; craters: number; craterSize: number; north: number; equator: number; relief: number };
  ocean: { level: number; deep: string; shallow: string };
  land: { lowland: string; dry: string; highland: string; rock: string; snow: string; moisture: number; snowLine: number };
  ice: { caps: number; balance: number; color: string };
  lava: { amount: number; color: string; intensity: number };
  cities: { amount: number; color: string; intensity: number; day: number; dayColor: string };
  gas: { bands: number; turbulence: number; contrast: number; color1: string; color2: string; color3: string };
  gasStorms: { count: number; great: number; greatLatitude: number; greatLongitude: number; size: number; stretch: number; swirl: number; latitude: number; color: string; strength: number };
  clouds: { coverage: number; size: number; swirl: number; opacity: number; color: string; equator: number; bands: number };
  storms: { count: number; size: number; latitude: number };
  atmosphere: { enabled: boolean; color: string; density: number; thickness: number };
  rings: { enabled: boolean; inner: number; outer: number; color1: string; color2: string; opacity: number; gaps: number; count: number; separation: number; tiltSpread: number };
  moons: { count: number; size: number; variety: number; distance: number; inclination: number; angle: number; style: MoonStyle };
  orientation: { tilt: number; spin: number };
}

export type MoonStyle = 'rocky' | 'icy' | 'rust' | 'sulfur' | 'mixed';
