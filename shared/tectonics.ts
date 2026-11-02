import { random } from './moons.ts';

/** Nombre maximal de plaques (`MAX_PLATES` dans height.frag). */
export const MAX_PLATES = 20;

/** Une plaque tectonique : centre (direction unitaire), rotation propre, nature de sa croûte. */
export interface Plate {
  center: [number, number, number];
  /** Vecteur rotation (axe × vitesse) : la vitesse en un point p est spin × p. */
  spin: [number, number, number];
  continental: boolean;
}

function unit(rand: () => number): [number, number, number] {
  const z = rand() * 2 - 1;
  const a = rand() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), z, r * Math.sin(a)];
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Plaques d'une planète tellurique. Centres bien répartis (meilleur de plusieurs candidats : pas de plaque
 * minuscule), rotations au hasard. Les plaques sont rangées dans un ordre tiré une fois pour toutes ; les
 * premières sont continentales, autant qu'il faut pour couvrir environ `landShare` de la sphère (par
 * nombre de plaques). Changer la part de terres ajoute ou retire des continents sans redistribuer les autres.
 */
export function tectonicPlates(seed: number, count: number, landShare: number): Plate[] {
  const rand = random(seed * 4421 + 97);
  const n = Math.max(2, Math.min(MAX_PLATES, Math.round(count)));
  const centers: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    let best = unit(rand);
    let bestGap = -Infinity;
    for (let k = 0; k < 10; k++) {
      const c = k === 0 ? best : unit(rand);
      // Écart au plus proche centre déjà placé (plus le produit scalaire est petit, plus il est loin).
      const gap = centers.length ? -Math.max(...centers.map((o) => dot(o, c))) : 0;
      if (gap > bestGap) { best = c; bestGap = gap; }
    }
    centers.push(best);
  }
  const continents = landShare <= 0.02 ? 0 : Math.max(1, Math.min(n - 1, Math.round(landShare * n)));
  return centers.map((center, i) => {
    const axis = unit(rand);
    const speed = 0.5 + rand();
    return { center, spin: axis.map((c) => c * speed) as [number, number, number], continental: i < continents };
  });
}
