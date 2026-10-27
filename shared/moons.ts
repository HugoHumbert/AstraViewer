import { defaults } from './spec.ts';
import { planetSpec, type MoonStyle, type PlanetParams } from './planet.ts';

/** Une lune placée : sa fiche (une petite planète), son rayon et son orbite, en rayons de la planète. */
export interface MoonPlacement {
  params: PlanetParams;
  /** Rayon de la lune (planète = 1). */
  radius: number;
  /** Distance au centre de la planète. */
  orbit: number;
  /** Position sur l'orbite, en radians (0 = à droite de la planète vue de face). */
  angle: number;
  /** Inclinaison de l'orbite sur le plan de l'équateur, en radians. */
  inclination: number;
}

const STYLES: Exclude<MoonStyle, 'mixed'>[] = ['rocky', 'icy', 'rust', 'sulfur'];

/** Générateur pseudo-aléatoire déterministe (mulberry32) : mêmes lunes pour la même graine. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fiche d'une lune : un monde sans air, sans eau ni nuages, dont l'aspect dépend du style. */
export function moonParams(style: Exclude<MoonStyle, 'mixed'>, seed: number, radiusKm: number): PlanetParams {
  const p = defaults(planetSpec) as unknown as PlanetParams;
  p.kind = 'terrestrial';
  p.seed = seed;
  p.radiusKm = Math.max(200, Math.round(radiusKm / 100) * 100);
  p.ocean.level = 0;
  p.clouds.coverage = 0;
  p.atmosphere.enabled = false;
  p.ice.caps = 0;
  p.cities.amount = 0;
  p.rings.enabled = false;
  p.moons.count = 0;
  p.orientation = { tilt: 4, spin: 0.03 };
  p.terrain = { ...p.terrain, size: 1.4, mountains: 0.25, ridges: 0.3, craters: 0.75, craterSize: 1, relief: 1.2 };
  const land = (lowland: string, dry: string, highland: string, rock: string) => {
    p.land = { ...p.land, lowland, dry, highland, rock, moisture: 0.2, snowLine: 1 };
  };
  switch (style) {
    case 'rocky':
      land('#5d5a56', '#8a8580', '#a39e98', '#6f6b66');
      break;
    case 'icy':
      // Europe : glace claire, fissures brunes (crêtes), peu de cratères.
      land('#d9d4c8', '#c9b69a', '#efece6', '#a8876a');
      p.terrain = { ...p.terrain, craters: 0.15, ridges: 0.9, mountains: 0.1, warp: 1.4, relief: 0.6 };
      break;
    case 'rust':
      land('#6b4a36', '#8f6446', '#a57c5b', '#5a4236');
      p.terrain = { ...p.terrain, craters: 0.6, craterSize: 1.6 };
      break;
    case 'sulfur':
      // Io : soufre jaune, plaines orangées, quelques volcans actifs.
      land('#c9a640', '#d8c063', '#b88a3a', '#7d5a2e');
      p.terrain = { ...p.terrain, craters: 0.05, mountains: 0.35 };
      p.lava = { ...p.lava, amount: 0.04, color: '#ff7a1a', intensity: 2 };
      break;
  }
  return p;
}

/**
 * Lunes d'une planète : tailles décroissantes, orbites espacées au-delà des anneaux,
 * positions plutôt sur les côtés (loin de la caméra de face), tirées de la graine de la planète.
 */
export function moonLayout(p: PlanetParams): MoonPlacement[] {
  const m = p.moons;
  if (!m || m.count <= 0) return [];
  const rand = random(p.seed * 7919 + 17);
  const ringOuter = p.rings.enabled ? Math.max(p.rings.outer, p.rings.inner + 0.05) : 1;
  const out: MoonPlacement[] = [];
  let orbit = 0;
  for (let i = 0; i < m.count; i++) {
    // La première est la plus grande ; les suivantes rapetissent selon l'écart de taille.
    const shrink = i === 0 ? 1 : 1 - m.variety * (0.35 + 0.5 * rand());
    const radius = Math.max(0.01, (m.size / 2) * shrink * (i === 0 ? 1 : Math.pow(0.85, i - 1)));
    // Orbites : la première à la distance demandée, jamais dans les anneaux ni contre la planète ;
    // les suivantes plus loin, sans se chevaucher.
    const minOrbit = Math.max(ringOuter, 1) + radius + 0.15;
    orbit = i === 0 ? Math.max(m.distance, minOrbit) : Math.max(orbit * (1.2 + 0.2 * rand()), out[i - 1].orbit + out[i - 1].radius + radius + 0.2);
    // Côtés alternés, légèrement en arrière de la planète : elles restent visibles depuis l'avant.
    const back = (rand() * 2 - 1) * 0.8 + 0.3;
    const angle = (i % 2 === 0 ? back : Math.PI - back) + (m.angle * Math.PI) / 180;
    const inclination = ((rand() * 2 - 1) * m.inclination * Math.PI) / 180;
    const style = m.style === 'mixed' ? STYLES[Math.floor(rand() * STYLES.length)] : m.style;
    const seed = Math.floor(rand() * 100000);
    out.push({ params: moonParams(style, seed, p.radiusKm * radius), radius, orbit, angle, inclination });
  }
  return out;
}

/** Position d'une lune dans le repère de l'équateur de la planète (y = axe de rotation). */
export function moonPosition(m: MoonPlacement): [number, number, number] {
  const flat = m.orbit * Math.cos(m.inclination);
  return [Math.cos(m.angle) * flat, Math.sin(m.inclination) * m.orbit * Math.sin(m.angle), -Math.sin(m.angle) * flat];
}
