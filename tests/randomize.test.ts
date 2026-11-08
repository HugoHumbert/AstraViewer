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

/**
 * Réglages que le dé laisse exprès à leur valeur par défaut. Tout autre réglage doit varier : un réglage
 * ajouté et oublié par le tirage fait échouer le test.
 */
const KEPT: Record<string, string> = {
  'planet:clouds.volumetric': 'expérimental et coûteux (`constrain` le remet à faux)',
  'planet:clouds.color': 'nuages blancs',
  'star:look.tint': 'blanc = couleur physique, qui suit la température tirée',
  'blackhole:disk.tint': 'blanc = couleur physique, qui suit la température tirée',
  'skybox:.background': 'fond de l’espace noir',
};

describe.each(Object.values(specs).filter((s) => s.type !== 'view'))('le dé n’oublie rien : $type', (spec) => {
  it('chaque réglage varie d’un tirage à l’autre', () => {
    const rand = seeded(7);
    const draws = Array.from({ length: 300 }, () => randomize(spec, rand, { name: 'Essai' }));
    const value = (p: Record<string, unknown>, group: string | null, key: string) =>
      JSON.stringify(group ? (p[group] as Record<string, unknown>)[key] : p[key]);
    const fields = [...spec.root.map((f) => [null, f] as const), ...spec.groups.flatMap((g) => g.fields.map((f) => [g.key, f] as const))];
    const frozen = fields
      .filter(([g, f]) => new Set(draws.map((p) => value(p, g, f.key))).size < 2)
      .map(([g, f]) => `${spec.type}:${g ?? ''}.${f.key}`)
      .filter((k) => !KEPT[k]);
    expect(frozen).toEqual([]);
  });
});

describe('le dé : lunes et compagnons', () => {
  const draws = (type: 'planet' | 'star', child = false) => {
    const rand = seeded(11);
    // Lunes et compagnons : listes (donnée hors curseurs), lues sans le typage générique des fiches.
    return Array.from({ length: 200 }, () => randomize(specs[type], rand, { name: 'Kepler', child }) as Record<string, any>);
  };

  it('une planète sur deux environ a des lunes (au plus 3), valides et nommées d’après elle', () => {
    const all = draws('planet');
    const counts = all.map((p) => (p.moons as unknown[]).length);
    const share = counts.filter((n) => n > 0).length / counts.length;
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.65);
    expect(Math.max(...counts)).toBeLessThanOrEqual(3);
    const withMoons = all.find((p) => (p.moons as unknown[]).length >= 2)!;
    expect((withMoons.moons as { name: string }[]).map((m) => m.name).slice(0, 2)).toEqual(['Kepler I', 'Kepler II']);
    for (const p of all) expect(sanitize(specs.planet, p)).toEqual(p);
    // Aspects variés : pas toujours la même lune grise.
    const styles = new Set(all.flatMap((p) => (p.moons as { style: string }[]).map((m) => m.style)));
    expect(styles.size).toBeGreaterThan(2);
  });

  it('une étoile sur trois environ a un ou deux compagnons (étoiles, parfois trous noirs), valides', () => {
    const all = draws('star');
    const counts = all.map((p) => (p.companions as unknown[]).length);
    const share = counts.filter((n) => n > 0).length / counts.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.5);
    expect(Math.max(...counts)).toBe(2);
    const kinds = new Set(all.flatMap((p) => (p.companions as { kind: string }[]).map((c) => c.kind)));
    expect([...kinds].sort()).toEqual(['blackhole', 'star']);
    expect((all.find((p) => (p.companions as unknown[]).length)!.companions as { name: string }[])[0].name).toBe('Kepler B');
    for (const p of all) expect(sanitize(specs.star, p)).toEqual(p);
  });

  it('une lune ou un compagnon tiré au dé n’a ni lunes ni compagnons', () => {
    expect(draws('planet', true).every((p) => (p.moons as unknown[]).length === 0)).toBe(true);
    expect(draws('star', true).every((p) => (p.companions as unknown[]).length === 0)).toBe(true);
  });
});
