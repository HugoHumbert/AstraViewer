import { describe, expect, it } from 'vitest';
import { blackbody } from '../shared/star.ts';

describe('couleur du corps noir', () => {
  it('rouge pour les étoiles froides, bleutée pour les chaudes, presque blanche pour le Soleil', () => {
    const [r1, , b1] = blackbody(3000);
    expect(r1).toBe(1);
    expect(b1).toBeLessThan(0.5);
    const [r2, g2, b2] = blackbody(5800);
    expect(Math.min(r2, g2, b2)).toBeGreaterThan(0.85);
    const [r3, , b3] = blackbody(25000);
    expect(b3).toBe(1);
    expect(r3).toBeLessThan(0.8);
  });

  it('le bleu croît avec la température et les valeurs restent dans [0, 1]', () => {
    let prev = -1;
    for (let k = 1500; k <= 40000; k += 500) {
      const c = blackbody(k);
      for (const v of c) expect(v >= 0 && v <= 1).toBe(true);
      expect(c[2]).toBeGreaterThanOrEqual(prev);
      prev = c[2];
    }
  });
});
