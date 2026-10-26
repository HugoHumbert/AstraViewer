import * as THREE from 'three';
import type { PlanetParams } from '../../../shared/planet.ts';

function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bruit de valeur 1D lissé, sur [0, 1]. */
function valueNoise(rand: () => number, n: number) {
  const pts = Array.from({ length: n + 1 }, rand);
  return (x: number) => {
    const f = x * n;
    const i = Math.min(n - 1, Math.floor(f));
    const t = f - i;
    const s = t * t * (3 - 2 * t);
    return pts[i] * (1 - s) + pts[i + 1] * s;
  };
}

const srgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** Une ceinture d'anneaux : rayons (en rayons planétaires) et inclinaison propre. */
export interface RingBelt {
  inner: number;
  outer: number;
  /** Inclinaison par rapport au plan équatorial, et orientation de cette inclinaison (radians). */
  tilt: number;
  yaw: number;
}

/**
 * Découpe [intérieur, extérieur] en `count` ceintures séparées par des vides. Avec un écart
 * d'inclinaison, chaque ceinture penche un peu différemment (fantaisie : peu réaliste).
 */
export function ringBelts(p: PlanetParams): RingBelt[] {
  const r = p.rings;
  const inner = r.inner;
  const outer = Math.max(r.outer, r.inner + 0.05);
  const n = Math.max(1, Math.round(r.count));
  const rand = rng(p.seed + 131);
  const slot = (outer - inner) / n;
  const gap = n > 1 ? slot * r.separation : 0;
  return Array.from({ length: n }, (_, i) => {
    const a = inner + i * slot + (i > 0 ? gap / 2 : 0);
    const b = inner + (i + 1) * slot - (i < n - 1 ? gap / 2 : 0);
    const spread = THREE.MathUtils.degToRad(r.tiltSpread);
    return { inner: a, outer: Math.max(b, a + 0.02), tilt: n > 1 ? spread * (i / (n - 1) - 0.5) * 2 * (0.6 + 0.4 * rand()) : 0, yaw: rand() * Math.PI * 2 };
  });
}

/** Hauteur d'une rangée de l'atlas : assez pour que les mipmaps ne mélangent pas les ceintures. */
export const RING_ROW = 32;

/** Atlas des ceintures : rangée i = texture radiale de la ceinture i. */
export function ringAtlas(p: PlanetParams, belts: RingBelt[], width = 2048): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = RING_ROW * belts.length;
  const ctx = canvas.getContext('2d')!;
  belts.forEach((_, i) => ctx.drawImage(ringCanvas(p, width, i), 0, RING_ROW * i, width, RING_ROW));
  return canvas;
}

/** Texture radiale d'une ceinture : u = 0 au bord intérieur, 1 au bord extérieur. */
export function ringCanvas(p: PlanetParams, width = 2048, belt = 0): HTMLCanvasElement {
  const r = p.rings;
  const rand = rng(p.seed + 77 + belt * 1009);
  const broad = valueNoise(rand, 12);
  const mid = valueNoise(rand, 60);
  const fine = valueNoise(rand, 400);
  const tint = valueNoise(rand, 25);
  const gaps = Array.from({ length: 2 + Math.floor(r.gaps * 6) }, () => ({ at: 0.1 + rand() * 0.85, w: 0.004 + rand() * 0.03 * r.gaps }));

  // Interpolation directement en sRGB : le canvas est une image sRGB.
  const c1 = new THREE.Color().setRGB(...srgb(r.color1), THREE.LinearSRGBColorSpace);
  const c2 = new THREE.Color().setRGB(...srgb(r.color2), THREE.LinearSRGBColorSpace);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 4;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, 4);
  const c = new THREE.Color();

  for (let x = 0; x < width; x++) {
    const u = x / (width - 1);
    let d = 0.35 + 0.65 * broad(u);
    d *= 1 - r.gaps * 0.6 * (1 - mid(u));
    d *= 1 - r.gaps * 0.4 * fine(u);
    for (const g of gaps) {
      const k = Math.abs(u - g.at) / g.w;
      if (k < 1) d *= 0.1 + 0.9 * k * k;
    }
    d *= Math.min(1, u / 0.04) * Math.min(1, (1 - u) / 0.06);
    c.copy(c1).lerp(c2, tint(u) * 0.8 + fine(u) * 0.2);
    const a = Math.max(0, Math.min(1, d * r.opacity));
    for (let y = 0; y < 4; y++) {
      const i = (y * width + x) * 4;
      img.data[i] = c.r * 255;
      img.data[i + 1] = c.g * 255;
      img.data[i + 2] = c.b * 255;
      img.data[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Anneau plat dans le plan XZ, avec des UV radiales. */
export function ringGeometry(inner: number, outer: number, v = 0.5): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(inner, outer, 256, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    uv.setXY(i, (p.length() - inner) / (outer - inner), v);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}
