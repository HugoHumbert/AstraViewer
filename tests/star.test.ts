import { describe, expect, it } from 'vitest';
import { blackbody, eruptionLoops, starSpec, type StarParams } from '../shared/star.ts';
import { sanitize } from '../shared/spec.ts';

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

describe('arcs d’éruption', () => {
  const star = (eruptions: Partial<StarParams['eruptions']> = {}) => {
    const p = sanitize(starSpec, {}) as unknown as StarParams;
    p.eruptions = { ...p.eruptions, ...eruptions };
    return p;
  };

  it('autant d’arcs que demandé, pieds sur la sphère, dans les latitudes actives', () => {
    const loops = eruptionLoops(star({ count: 8, span: 0.3 }));
    expect(loops).toHaveLength(8);
    for (const l of loops) {
      for (const f of [l.a, l.b]) {
        expect(Math.hypot(...f)).toBeCloseTo(1, 6);
        const lat = (Math.asin(Math.abs(f[1])) * 180) / Math.PI;
        expect(lat).toBeGreaterThan(3);
        expect(lat).toBeLessThan(50);
      }
      // Écartement des pieds de l'ordre du réglage (corde sur la sphère unité).
      const chord = Math.hypot(l.a[0] - l.b[0], l.a[1] - l.b[1], l.a[2] - l.b[2]);
      expect(chord).toBeGreaterThan(0.3 * 0.5);
      expect(chord).toBeLessThan(0.3 * 1.5);
      expect(l.height).toBeGreaterThan(0);
    }
  });

  it('même graine, mêmes arcs ; aucun arc à 0', () => {
    expect(eruptionLoops(star())).toEqual(eruptionLoops(star()));
    expect(eruptionLoops(star({ count: 0 }))).toEqual([]);
  });

  it('une ancienne fiche sans éruptions en reçoit par défaut', () => {
    const p = sanitize(starSpec, { temperature: 4000 }) as unknown as StarParams;
    expect(p.eruptions.count).toBe(3);
    expect(p.surface.granulation).toBe(0.2);
  });
});
