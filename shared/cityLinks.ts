import { random } from './moons.ts';

/** Direction d'un site de ville (vecteur unitaire). */
export interface Dir { x: number; y: number; z: number }

/** Les villes flottantes ne s'installent pas près des pôles (même seuil que `floatingCities`). */
export const POLAR_LIMIT = 0.85;
/** Écart angulaire maximal d'une liaison (radians) : on ne relie que des voisines. */
export const LINK_ANGLE = 0.5;

/**
 * Liaisons des villes flottantes (géantes gazeuses) : chaque ville peut être reliée à la plus proche des
 * villes nées avant elle, et parfois à une seconde, si elles sont assez proches. Toutes ne le sont pas.
 * Renvoie, pour chaque site, les deux voisins reliés (-1 = aucun). Le réseau grandit donc avec les villes.
 */
export function cityLinks(sites: Dir[], seed: number): [number, number][] {
  const rand = random(seed * 7919 + 13);
  const ok = (s: Dir) => Math.abs(s.y) <= POLAR_LIMIT;
  const dot = (a: Dir, b: Dir) => a.x * b.x + a.y * b.y + a.z * b.z;
  const near = Math.cos(LINK_ANGLE);
  return sites.map((s, i) => {
    const first = rand(), second = rand();
    if (!ok(s)) return [-1, -1];
    const older = sites
      .map((o, j) => ({ j, d: dot(s, o) }))
      .filter(({ j, d }) => j < i && ok(sites[j]) && d > near)
      .sort((a, b) => b.d - a.d);
    const a = older[0] && first < 0.8 ? older[0].j : -1;
    const b = older[1] && second < 0.35 ? older[1].j : -1;
    return [a, b];
  });
}
