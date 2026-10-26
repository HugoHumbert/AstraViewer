import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AsteroidsParams } from '../../../shared/asteroids.ts';
import { fbm3, gauss, rng, simplex3 } from './noise.ts';

/** Nombre de formes différentes ; chaque rocher en réutilise une, à sa taille et son orientation. */
export const VARIANTS = 12;

export type RockKind = 'rock' | 'ice' | 'metal';

export interface Variant {
  kind: RockKind;
  seed: number;
  /** Couleurs (sRGB) propres à ce rocher, tirées de la palette avec la variété demandée. */
  light: THREE.Color;
  dark: THREE.Color;
}

export interface Placement {
  variant: number;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
  spinAxis: THREE.Vector3;
  spinSpeed: number;
}

const hex = (h: string) => new THREE.Color().setStyle(h, THREE.SRGBColorSpace);

/** Tire les formes : nature (roche, glace, métal) selon les proportions, et couleurs. */
export function makeVariants(p: AsteroidsParams): Variant[] {
  const rand = rng(p.seed + 11);
  const m = p.material;
  const out: Variant[] = [];
  for (let i = 0; i < VARIANTS; i++) {
    // Répartition déterministe : la part de glace et de métal se lit directement dans le nombre de formes.
    const u = (i + 0.5) / VARIANTS;
    const kind: RockKind = u < m.ice ? 'ice' : u < m.ice + m.metal ? 'metal' : 'rock';
    const base = kind === 'ice' ? hex(m.iceColor) : kind === 'metal' ? hex(m.metalColor) : hex(m.rock1);
    const dark = kind === 'rock' ? hex(m.rock2) : base.clone().multiplyScalar(kind === 'ice' ? 0.75 : 0.55);
    // Variété : décalage de teinte et de luminosité par forme.
    const hsl = { h: 0, s: 0, l: 0 };
    const jitter = (c: THREE.Color) => {
      c.getHSL(hsl);
      c.setHSL(hsl.h + (rand() - 0.5) * 0.06 * m.variety, Math.max(0, hsl.s * (1 + (rand() - 0.5) * m.variety)), hsl.l * (1 + (rand() - 0.5) * 0.6 * m.variety));
      return c;
    };
    out.push({ kind, seed: p.seed * 31 + i * 977, light: jitter(base.clone()), dark: jitter(dark) });
  }
  return out;
}

/**
 * Géométrie d'un rocher : icosphère (détail 1 à 5) déformée par du bruit, allongée et cratérisée,
 * avec des couleurs par sommet. Rayon maximal ramené à 1.
 */
export function rockGeometry(p: AsteroidsParams, v: Variant, detail: number): THREE.BufferGeometry {
  const r = p.rocks;
  const geo = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'));
  const noise = simplex3(v.seed);
  const rand = rng(v.seed);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  // Allongement selon un axe aléatoire.
  const stretch = new THREE.Vector3(1 + r.elongation * (0.4 + rand() * 0.9), 1, 1 - r.elongation * 0.25 * rand());
  const craterCount = Math.round(r.craters * (4 + rand() * 10));
  // Tirages déterministes (pas de Math.random) : la même graine redonne le même rocher.
  const craters = Array.from({ length: craterCount }, () => ({
    dir: new THREE.Vector3(gauss(rand), gauss(rand), gauss(rand)).normalize(),
    size: 0.15 + rand() * 0.45,
    depth: 0.05 + rand() * 0.1,
  }));

  const d = new THREE.Vector3();
  const heights = new Float32Array(pos.count);
  let maxR = 0;
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    let h = 1;
    h += r.irregularity * 0.45 * fbm3(noise, d.x * 1.1, d.y * 1.1, d.z * 1.1, 3);
    h += 0.07 * fbm3(noise, d.x * 4 + 20, d.y * 4, d.z * 4, 4) * (0.4 + r.irregularity);
    for (const c of craters) {
      const a = d.distanceTo(c.dir) / c.size;
      if (a < 1.3) {
        const bowl = a < 1 ? a * a - 1 : 0;
        const rim = Math.exp(-(((a - 1) * 4) ** 2)) * 0.3;
        h += (bowl + rim) * c.depth * r.craters;
      }
    }
    heights[i] = h;
    d.multiplyScalar(h).multiply(stretch);
    pos.setXYZ(i, d.x, d.y, d.z);
    maxR = Math.max(maxR, d.length());
  }
  geo.scale(1 / maxR, 1 / maxR, 1 / maxR);
  geo.computeVertexNormals();

  // Couleurs : mélange clair / sombre par un bruit, creux plus sombres, veines pour le métal.
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  let hMin = Infinity, hMax = -Infinity;
  for (const h of heights) { hMin = Math.min(hMin, h); hMax = Math.max(hMax, h); }
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const mix = 0.5 + 0.5 * fbm3(noise, d.x * 2.5 + 7, d.y * 2.5, d.z * 2.5, 4);
    c.copy(v.dark).lerp(v.light, THREE.MathUtils.clamp(mix * 1.2 - 0.1, 0, 1));
    const cavity = (heights[i] - hMin) / Math.max(1e-6, hMax - hMin);
    c.multiplyScalar(0.55 + 0.45 * cavity);
    if (v.kind === 'ice') c.lerp(v.light, 0.35 * cavity);
    // Pas de conversion ici : les couleurs lues avec setStyle(…, SRGBColorSpace) sont déjà linéaires.
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Matériau d'une forme : la rugosité et la métallicité dépendent de sa nature. */
export function rockMaterial(v: Variant): THREE.MeshStandardMaterial {
  // Le relief fin (rockDetail.ts) est ajouté par l'affichage ; l'export garde ce matériau standard.
  return new THREE.MeshStandardMaterial({
    name: `asteroide_${v.kind}`,
    vertexColors: true,
    roughness: v.kind === 'metal' ? 0.35 : v.kind === 'ice' ? 0.5 : 0.95,
    metalness: v.kind === 'metal' ? 0.85 : 0,
  });
}

/** Position aléatoire d'un point de la distribution (ceinture ou amas). */
function sampler(p: AsteroidsParams) {
  const rand = rng(p.seed + 5);
  const noise = simplex3(p.seed + 3);
  const { clumping } = p.layout;
  // Densité selon la position : zones plus denses et lacunes.
  const density = (x: number, y: number, z: number) =>
    1 - clumping * 0.92 * (0.5 + 0.5 * fbm3(noise, x * 0.35, y * 0.35, z * 0.35, 3));

  const belt = () => {
    const inner = p.belt.inner;
    const outer = Math.max(p.belt.outer, inner + 0.2);
    // Bords adoucis : rayon tiré entre inner et outer, puis perturbé.
    const rr = Math.sqrt(inner * inner + rand() * (outer * outer - inner * inner)) + gauss(rand) * (outer - inner) * 0.06;
    const a = rand() * Math.PI * 2;
    // L'épaisseur diminue vers les bords de la ceinture.
    const edge = 1 - Math.abs(((rr - inner) / (outer - inner)) * 2 - 1) * 0.6;
    return new THREE.Vector3(Math.cos(a) * rr, gauss(rand) * p.belt.thickness * 0.5 * edge, Math.sin(a) * rr);
  };
  const centers = Array.from({ length: 5 }, () => new THREE.Vector3(gauss(rand), gauss(rand) * (1 - p.cluster.flatness), gauss(rand)).multiplyScalar(p.cluster.size * 0.22));
  const cluster = () => {
    const s = p.cluster.size * 0.5;
    const v = new THREE.Vector3(gauss(rand), gauss(rand) * (1 - p.cluster.flatness * 0.9), gauss(rand)).multiplyScalar(s * 0.45);
    // Une partie des rochers se regroupe autour de quelques centres.
    if (rand() < clumping) v.multiplyScalar(0.35).add(centers[Math.floor(rand() * centers.length)]);
    return v;
  };
  const draw = p.shape === 'belt' ? belt : cluster;
  return { rand, next: () => {
    for (let tries = 0; tries < 20; tries++) {
      const v = draw();
      if (rand() < density(v.x, v.y, v.z)) return v;
    }
    return draw();
  } };
}

/** Rayon d'un rocher : loi de puissance, beaucoup de petits et quelques gros. */
export function rockSize(p: AsteroidsParams, u: number): number {
  const { sizeMin, sizeMax, smallRatio } = p.rocks;
  const hi = Math.max(sizeMax, sizeMin);
  return sizeMin + (hi - sizeMin) * u ** (1 + smallRatio * 6);
}

export function placeRocks(p: AsteroidsParams, count = p.layout.count): Placement[] {
  const s = sampler(p);
  const rand = s.rand;
  const out: Placement[] = [];
  for (let i = 0; i < count; i++) {
    const axis = new THREE.Vector3(gauss(rand), gauss(rand), gauss(rand)).normalize();
    out.push({
      variant: Math.floor(rand() * VARIANTS),
      position: s.next(),
      quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(gauss(rand), gauss(rand), gauss(rand)).normalize(), rand() * Math.PI * 2),
      scale: rockSize(p, rand()),
      spinAxis: axis,
      spinSpeed: (0.2 + rand()) * (rand() < 0.5 ? -1 : 1),
    });
  }
  return out;
}

/** Points de poussière, répartis comme les rochers mais plus diffus. */
export function dustPositions(p: AsteroidsParams, count: number): Float32Array {
  const s = sampler({ ...p, seed: p.seed + 101, layout: { ...p.layout, clumping: p.layout.clumping * 0.5 }, belt: { ...p.belt, thickness: p.belt.thickness * 1.8 } });
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) out.set(s.next().toArray(), i * 3);
  return out;
}

/** Rayon englobant de la distribution. */
export function extentOf(p: AsteroidsParams): number {
  return p.shape === 'belt' ? Math.max(p.belt.outer, p.belt.inner + 0.2) + p.rocks.sizeMax : p.cluster.size * 0.6 + p.rocks.sizeMax;
}
