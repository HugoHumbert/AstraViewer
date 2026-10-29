import { describe, expect, it } from 'vitest';
import { sanitize } from '../shared/spec.ts';
import { armPitch, galaxySpec, galaxyStarCount, MAP_HALF, sampleGalaxyStars, type GalaxyParams } from '../shared/galaxy.ts';
import { random } from '../shared/moons.ts';
import { randomize } from '../shared/randomize.ts';

const galaxy = (patch: Partial<GalaxyParams> = {}) => ({ ...(sanitize(galaxySpec, {}) as unknown as GalaxyParams), ...patch });
const WHITE: [number, number, number] = [1, 1, 1];

/** Carte de test : un seul pixel lumineux (à droite du centre), sans poussière. */
function onePixelMap(size: number, px: number, py: number) {
  const map = new Float32Array(size * size * 4);
  map.set([1, 0.5, 0.25, 0], (py * size + px) * 4);
  return map;
}

describe('galaxie', () => {
  it('fiche par défaut valide et tirages aléatoires dans les bornes', () => {
    const p = galaxy();
    expect(p.shape).toBe('spiral');
    expect(p.arms.count).toBe(2);
    for (let i = 0; i < 20; i++) {
      const r = sanitize(galaxySpec, randomize(galaxySpec, random(i + 1))) as unknown as GalaxyParams;
      expect(r.arms.count).toBeGreaterThanOrEqual(1);
      expect(r.arms.count).toBeLessThanOrEqual(6);
    }
  });

  it('bras plus serrés quand l’enroulement augmente', () => {
    expect(armPitch(0)).toBeGreaterThan(armPitch(0.5));
    expect(armPitch(0.5)).toBeGreaterThan(armPitch(1));
    expect(armPitch(1)).toBeGreaterThan(0);
  });

  it('les étoiles du disque tombent là où la carte est lumineuse, avec sa couleur', () => {
    const size = 16;
    const p = galaxy({ core: { size: 0, brightness: 0, color: '#ffffff' } });
    const s = sampleGalaxyStars(p, onePixelMap(size, 12, 8), size, 500, random(3), WHITE, WHITE);
    const cell = (2 * MAP_HALF) / size;
    let disk = 0;
    for (let i = 0; i < 500; i++) {
      const [x, y, z] = [s.positions[i * 3], s.positions[i * 3 + 1], s.positions[i * 3 + 2]];
      if (Math.hypot(x, z) < 0.25) continue; // bulbe (une part des étoiles, près du centre)
      disk++;
      expect(x).toBeGreaterThanOrEqual(-MAP_HALF + 12 * cell - 1e-6);
      expect(x).toBeLessThanOrEqual(-MAP_HALF + 13 * cell + 1e-6);
      expect(z).toBeGreaterThanOrEqual(-MAP_HALF + 8 * cell - 1e-6);
      expect(z).toBeLessThanOrEqual(-MAP_HALF + 9 * cell + 1e-6);
      expect(Math.abs(y)).toBeLessThan(0.5);
      // Couleur du pixel (rouge dominant).
      expect(s.colors[i * 3]).toBeGreaterThan(s.colors[i * 3 + 2]);
    }
    expect(disk).toBeGreaterThan(350);
  });

  it('une elliptique répartit ses étoiles dans un ellipsoïde aplati, sans carte', () => {
    const p = galaxy({ shape: 'elliptical', elliptical: { flattening: 0.6, concentration: 0.5 } });
    const s = sampleGalaxyStars(p, null, 0, 2000, random(5), WHITE, WHITE);
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < 2000; i++) {
      sx += s.positions[i * 3] ** 2;
      sy += s.positions[i * 3 + 1] ** 2;
    }
    expect(sy).toBeLessThan(sx * 0.4);
    expect(galaxyStarCount(galaxy({ stars: { amount: 0, brightness: 1, young: '#fff', old: '#fff' } }))).toBe(0);
  });
});
