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

/** Texture radiale des anneaux : u = 0 au bord intérieur, 1 au bord extérieur. */
export function ringCanvas(p: PlanetParams, width = 2048): HTMLCanvasElement {
  const r = p.rings;
  const rand = rng(p.seed + 77);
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
export function ringGeometry(inner: number, outer: number): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(inner, outer, 256, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    uv.setXY(i, (v.length() - inner) / (outer - inner), 0.5);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}
