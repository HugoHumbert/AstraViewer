import { describe, expect, it } from 'vitest';
import {
  BASE_H, BASE_W, MAX_POINTS, MAX_STROKE_POINTS, PaintRaster, clearLayer, paintSignature, consolidate, decodeBase, decodePoints,
  emptyPaint, encodeBase, encodePoints, hasPaint, paintPoints, paintShown, sanitizePaint, type LatLon, type Paint, type Stroke,
} from '../shared/paint.ts';
import { defaults, sanitize } from '../shared/spec.ts';
import { planetSpec, type PlanetParams } from '../shared/planet.ts';
import { randomize } from '../shared/randomize.ts';
import { visibleParams } from '../server/llm.ts';

const rad = (deg: number) => (deg * Math.PI) / 180;
const pt = (lat: number, lon: number): LatLon => ({ lat: rad(lat), lon: rad(lon) });
const stroke = (points: LatLon[], o: Partial<Stroke> = {}): Stroke => ({ layer: 'cities', erase: false, size: 0.1, strength: 1, points: encodePoints(points), ...o });

/** Valeur de la carte au point (lat, lon) en degrés (convention de `dirFromUv`). */
function at(r: PaintRaster, lat: number, lon: number) {
  const u = (((rad(lon) / (2 * Math.PI)) % 1) + 1) % 1;
  const v = 1 - (Math.PI / 2 - rad(lat)) / Math.PI;
  return r.values[Math.min(r.height - 1, Math.floor(v * r.height)) * r.width + Math.min(r.width - 1, Math.floor(u * r.width))];
}

describe('retouches peintes : encodage', () => {
  it('points : aller-retour au centième de degré, longitudes ramenées entre -180 et 180', () => {
    const pts = [pt(45.123, 2.35), pt(-89.99, -179.5), pt(0, 190)];
    const back = decodePoints(encodePoints(pts));
    expect(back).toHaveLength(3);
    expect(back[0].lat).toBeCloseTo(rad(45.12), 3);
    expect(back[0].lon).toBeCloseTo(rad(2.35), 3);
    expect(back[2].lon).toBeCloseTo(rad(-170), 3);
  });

  it('image de base : plages compactes et aller-retour fidèle', () => {
    const v = new Float32Array(BASE_W * BASE_H);
    v.fill(1, 1000, 5000);
    v.fill(-1, 200000, 200100);
    const text = encodeBase(v);
    expect(text.length).toBeLessThan(100);
    const back = decodeBase(text)!;
    expect(back[1000]).toBeCloseTo(1, 2);
    expect(back[200050]).toBeCloseTo(-1, 2);
    expect(back[0]).toBe(0);
  });

  it('image de base invalide (taille, texte) : refusée', () => {
    expect(decodeBase('????')).toBeNull();
    expect(decodeBase(encodeBase(new Float32Array(10)))).toBeNull();
  });
});

describe('retouches peintes : validation', () => {
  it('garde les coups valides, ignore le reste', () => {
    const ok = stroke([pt(10, 10), pt(12, 12)]);
    const p = sanitizePaint({
      strokes: [ok, { ...ok, layer: 'lava' }, { ...ok, points: 'pas du base64 !' }, { ...ok, size: 99, erase: 'oui' }],
      base: { cities: 'abc', forests: encodeBase(new Float32Array(BASE_W * BASE_H)) },
      hidden: ['ice', 'nuages'],
    });
    expect(p.strokes).toHaveLength(2);
    expect(p.strokes[1].size).toBe(0.6);
    expect(p.strokes[1].erase).toBe(false);
    expect(Object.keys(p.base)).toEqual(['forests']);
    expect(p.hidden).toEqual(['ice']);
  });

  it('plafonds : un coup trop long ou au-delà du total est ignoré', () => {
    const long = Array.from({ length: MAX_STROKE_POINTS + 1 }, (_, i) => pt(0, i * 0.01));
    expect(sanitizePaint({ strokes: [stroke(long)] }).strokes).toHaveLength(0);
    const chunk = Array.from({ length: MAX_STROKE_POINTS }, (_, i) => pt(0, i * 0.01));
    const many = Array.from({ length: Math.ceil(MAX_POINTS / MAX_STROKE_POINTS) + 2 }, () => stroke(chunk));
    expect(paintPoints(sanitizePaint({ strokes: many }))).toBeLessThanOrEqual(MAX_POINTS);
  });

  it('fiche de planète : retouche vide par défaut, validée, remise à zéro par le dé', () => {
    expect((defaults(planetSpec) as unknown as PlanetParams).paint).toEqual(emptyPaint());
    const painted = { ...defaults(planetSpec), paint: { strokes: [stroke([pt(1, 1)])], base: {}, hidden: [] } };
    expect((sanitize(planetSpec, painted) as unknown as PlanetParams).paint.strokes).toHaveLength(1);
    expect((randomize(planetSpec, Math.random) as unknown as PlanetParams).paint).toEqual(emptyPaint());
  });

  it("jamais envoyée à l'IA", () => {
    const params = { ...defaults(planetSpec), paint: { strokes: [stroke([pt(1, 1)])], base: {}, hidden: [] } };
    const seen = visibleParams(planetSpec, params);
    expect('paint' in seen).toBe(false);
    expect('moons' in seen).toBe(false);
    expect('cities' in seen).toBe(true);
  });
});

describe('retouches peintes : carte', () => {
  it('le pinceau peint autour du tracé et nulle part ailleurs', () => {
    const r = new PaintRaster(512, 256);
    r.applyStroke({ erase: false, size: 0.1, strength: 1 }, [pt(20, 30), pt(20, 50)]);
    expect(at(r, 20, 30)).toBeCloseTo(1, 2);
    expect(at(r, 20, 40)).toBeCloseTo(1, 2); // entre deux points du tracé
    expect(at(r, 20, 90)).toBe(0);
    expect(at(r, -40, 40)).toBe(0);
  });

  it('la gomme mène vers -1, le dernier coup l\'emporte', () => {
    const r = new PaintRaster(512, 256);
    r.applyStroke({ erase: false, size: 0.2, strength: 1 }, [pt(0, 0)]);
    r.applyStroke({ erase: true, size: 0.08, strength: 1 }, [pt(0, 0)]);
    expect(at(r, 0, 0)).toBeCloseTo(-1, 2);
    expect(at(r, 0, 6.5)).toBeCloseTo(1, 2); // hors de la gomme, la peinture reste
  });

  it('près du pôle et à travers la longitude 180° : le pinceau fait le tour', () => {
    const r = new PaintRaster(512, 256);
    r.applyStroke({ erase: false, size: 0.15, strength: 1 }, [pt(89, 0)]);
    expect(at(r, 88, 120)).toBeCloseTo(1, 2);
    expect(at(r, 88, -120)).toBeCloseTo(1, 2);
    r.clear();
    r.applyStroke({ erase: false, size: 0.1, strength: 1 }, [pt(0, 179)]);
    expect(at(r, 0, -178)).toBeCloseTo(1, 2);
  });

  it("part de la sphère peinte, pondérée par l'aire", () => {
    const r = new PaintRaster(256, 128);
    r.values.fill(1);
    expect(r.coverage().added).toBeCloseTo(1, 3);
    r.clear();
    r.applyStroke({ erase: false, size: 0.3, strength: 1 }, [pt(0, 0)]);
    // Calotte de 0,3 rad ≈ (1 − cos 0,3) / 2 de la sphère, un peu moins avec le bord adouci.
    const cap = (1 - Math.cos(0.3)) / 2;
    expect(r.coverage().added).toBeGreaterThan(cap * 0.6);
    expect(r.coverage().added).toBeLessThan(cap * 1.1);
  });

  it('build : image de base puis coups de la couche, dans l’ordre', () => {
    const paint: Paint = { strokes: [stroke([pt(0, 0)]), stroke([pt(0, 0)], { layer: 'forests', erase: true })], base: {}, hidden: [] };
    const r = new PaintRaster(256, 128);
    r.build(paint, 'cities');
    expect(at(r, 0, 0)).toBeCloseTo(1, 2);
    r.build(paint, 'forests');
    expect(at(r, 0, 0)).toBeCloseTo(-1, 2);
  });
});

describe('retouches peintes : regroupement et effacement', () => {
  it('au-delà du plafond, les plus anciens coups passent dans l’image de base, sans changer le rendu', () => {
    const chunk = Array.from({ length: 1000 }, (_, i) => pt(-60 + (i % 100) * 1.2, Math.floor(i / 100) * 30));
    const strokes = Array.from({ length: 30 }, (_, i) => stroke(chunk, { erase: i % 2 === 1, size: 0.05 }));
    const paint: Paint = { strokes, base: {}, hidden: [] };
    const merged = consolidate(paint);
    expect(paintPoints(merged)).toBeLessThanOrEqual(MAX_POINTS / 2);
    expect(merged.base.cities).toBeTruthy();
    // Même carte (à la quantification de l'image de base près).
    const a = new PaintRaster(BASE_W, BASE_H);
    a.build(paint, 'cities');
    const b = new PaintRaster(BASE_W, BASE_H);
    b.build(merged, 'cities');
    let worst = 0;
    for (let i = 0; i < a.values.length; i++) worst = Math.max(worst, Math.abs(a.values[i] - b.values[i]));
    expect(worst).toBeLessThan(0.02);
    expect(consolidate({ strokes: strokes.slice(0, 2), base: {}, hidden: [] }).strokes).toHaveLength(2);
  });

  it('effacer une couche ne touche pas aux autres', () => {
    const paint: Paint = { strokes: [stroke([pt(0, 0)]), stroke([pt(0, 0)], { layer: 'ice' })], base: { cities: 'x' }, hidden: ['cities'] };
    const cleared = clearLayer(paint, 'cities');
    expect(hasPaint(cleared, 'cities')).toBe(false);
    expect(hasPaint(cleared, 'ice')).toBe(true);
    expect(cleared.hidden).toEqual([]);
    expect(paintShown(paint, 'cities')).toBe(false);
    expect(paintShown(paint, 'ice')).toBe(true);
  });
});

describe('retouches peintes : coup prolongé morceau par morceau', () => {
  it('même résultat que le coup entier, sans accumulation aux raccords', () => {
    const pts = [pt(0, 0), pt(0, 4), pt(2, 8), pt(5, 10)];
    const whole = new PaintRaster(512, 256);
    whole.applyStroke({ erase: false, size: 0.08, strength: 0.6 }, pts);
    const pieces = new PaintRaster(512, 256);
    const before = pieces.values.slice();
    pieces.applyStroke({ erase: false, size: 0.08, strength: 0.6 }, [pts[0]], before);
    for (let i = 1; i < pts.length; i++) pieces.applyStroke({ erase: false, size: 0.08, strength: 0.6 }, [pts[i - 1], pts[i]], before);
    let worst = 0;
    for (let i = 0; i < whole.values.length; i++) worst = Math.max(worst, Math.abs(whole.values[i] - pieces.values[i]));
    expect(worst).toBeLessThan(1e-5);
    expect(at(pieces, 0, 4)).toBeCloseTo(0.6, 3);
  });
});

describe('retouches peintes : empreinte', () => {
  it('change avec le contenu, pas avec la copie', () => {
    const a: Paint = { strokes: [stroke([pt(0, 0)])], base: {}, hidden: [] };
    expect(paintSignature(structuredClone(a))).toBe(paintSignature(a));
    expect(paintSignature({ ...a, hidden: ['cities'] })).not.toBe(paintSignature(a));
    expect(paintSignature({ ...a, strokes: [stroke([pt(0, 1)])] })).not.toBe(paintSignature(a));
    expect(paintSignature(emptyPaint())).toBe('');
  });
});

