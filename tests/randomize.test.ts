import { describe, expect, it } from 'vitest';
import { randomize, shiftHue } from '../shared/randomize.ts';
import { sanitize } from '../shared/spec.ts';
import { specs } from '../shared/registry.ts';

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe.each(Object.values(specs).filter((s) => s.type !== 'view'))('tirage aléatoire $type', (spec) => {
  it('produit des fiches valides, différentes à chaque tirage', () => {
    const a = randomize(spec, seeded(1));
    const b = randomize(spec, seeded(2));
    expect(sanitize(spec, a)).toEqual(a);
    expect(a).not.toEqual(b);
  });
});

describe('tirage aléatoire', () => {
  it('les options absentes par défaut apparaissent environ 4 fois sur 10', () => {
    let lava = 0;
    for (let i = 0; i < 400; i++) if ((randomize(specs.planet, seeded(i)).lava as Record<string, number>).amount > 0) lava++;
    expect(lava / 400).toBeGreaterThan(0.3);
    expect(lava / 400).toBeLessThan(0.5);
  });

  it('rotation de teinte : garde la luminosité, laisse le noir et le blanc intacts', () => {
    expect(shiftHue('#000000', 0.4, () => 0.5)).toBe('#000000');
    expect(shiftHue('#ffffff', 0.4, () => 0.5)).toBe('#ffffff');
    expect(shiftHue('#ff0000', 1 / 3, () => 0.5)).toBe('#00ff00');
  });
});

describe('tirage aléatoire : contraintes entre champs', () => {
  it('anneaux : extérieur au-delà de l’intérieur, inclinaisons différentes rares', () => {
    let tilted = 0;
    for (let i = 0; i < 300; i++) {
      const r = randomize(specs.planet, seeded(i)).rings as Record<string, number>;
      expect(r.outer).toBeGreaterThanOrEqual(r.inner + 0.4 - 1e-9);
      if (r.tiltSpread > 0) tilted++;
    }
    expect(tilted / 300).toBeLessThan(0.15);
  });

  it('astéroïdes : rochers plus petits que l’espacement', () => {
    for (let i = 0; i < 300; i++) {
      const p = randomize(specs.asteroids, seeded(i));
      const space = p.space as Record<string, number>;
      const rocks = p.rocks as Record<string, number>;
      expect(rocks.sizeMax).toBeLessThanOrEqual(Math.max(0.2, space.spacing * 0.45) + 1e-9);
      expect(rocks.sizeMin).toBeLessThanOrEqual(rocks.sizeMax);
    }
  });
});
