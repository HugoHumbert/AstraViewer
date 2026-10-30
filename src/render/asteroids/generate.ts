import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AsteroidsParams } from '../../../shared/asteroids.ts';
import { fbm3, gauss, rng, simplex3 } from './noise.ts';

/** Nombre de formes différentes ; chaque rocher en réutilise une, à sa taille et son orientation. */
export const VARIANTS = 12;

export type RockKind = 'rock' | 'ice' | 'metal';

export interface Variant {
  /** Nature du dépôt qui recouvre la roche (« rock » : roche nue). */
  kind: RockKind;
  seed: number;
  /** Couleurs (linéaires) propres à ce rocher, tirées de la palette avec la variété demandée. */
  light: THREE.Color;
  dark: THREE.Color;
  /** Part de la surface couverte de glace ou de métal (0 : roche nue, 1 : entièrement recouvert). */
  cover: number;
  coatLight: THREE.Color;
  coatDark: THREE.Color;
}

/** Rugosité et métallicité de la roche nue et des dépôts. */
export const SURFACE: Record<RockKind, { roughness: number; metalness: number }> = {
  rock: { roughness: 0.95, metalness: 0 },
  ice: { roughness: 0.5, metalness: 0 },
  metal: { roughness: 0.35, metalness: 0.85 },
};

/**
 * Recouvrement de chaque rocher glacé ou métallique : réparti autour du réglage `coverage`, du rocher
 * à peine touché à l'entièrement recouvert (rang du rocher parmi ceux de sa nature).
 */
export function coverOf(coverage: number, rank: number, count: number): number {
  const q = count > 1 ? rank / (count - 1) : 0.5;
  return THREE.MathUtils.clamp(coverage + (q - 0.5) * 0.9, 0.04, 1);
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

/**
 * Nature de chaque forme (roche, glace, métal). Le nombre de formes de glace et de métal suit les
 * proportions ; lesquelles dépend de la graine. La glace prend les formes depuis le début d'un ordre
 * mélangé, le métal depuis la fin : changer l'une ne touche pas l'autre (avant, glace puis métal se
 * suivaient dans l'ordre des formes, et augmenter la glace changeait les rochers métalliques en glace).
 */
export function variantKinds(seed: number, ice: number, metal: number): RockKind[] {
  const count = (from: number, to: number) => Array.from({ length: VARIANTS }, (_, i) => (i + 0.5) / VARIANTS).filter((u) => u >= from && u < to).length;
  const nIce = count(0, ice);
  const nMetal = count(ice, ice + metal);
  const order = Array.from({ length: VARIANTS }, (_, i) => i);
  const rand = rng(seed + 23);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const kinds: RockKind[] = Array(VARIANTS).fill('rock');
  order.slice(0, nIce).forEach((v) => (kinds[v] = 'ice'));
  order.slice(VARIANTS - nMetal).forEach((v) => (kinds[v] = 'metal'));
  return kinds;
}

/**
 * Tire les formes : roche de la palette, et pour certaines un dépôt de glace ou de métal (proportions
 * `ice` et `metal`) qui en couvre une part plus ou moins grande (`coverage`).
 */
export function makeVariants(p: AsteroidsParams): Variant[] {
  const rand = rng(p.seed + 11);
  const m = p.material;
  const kinds = variantKinds(p.seed, m.ice, m.metal);
  const out: Variant[] = [];
  for (let i = 0; i < VARIANTS; i++) {
    const kind = kinds[i];
    const same = kinds.filter((k) => k === kind).length;
    const rank = kinds.slice(0, i).filter((k) => k === kind).length;
    // Variété : décalage de teinte et de luminosité par forme.
    const hsl = { h: 0, s: 0, l: 0 };
    const jitter = (c: THREE.Color) => {
      c.getHSL(hsl);
      c.setHSL(hsl.h + (rand() - 0.5) * 0.06 * m.variety, Math.max(0, hsl.s * (1 + (rand() - 0.5) * m.variety)), hsl.l * (1 + (rand() - 0.5) * 0.6 * m.variety));
      return c;
    };
    const coat = kind === 'metal' ? hex(m.metalColor) : hex(m.iceColor);
    out.push({
      kind,
      seed: p.seed * 31 + i * 977,
      light: jitter(hex(m.rock1)),
      dark: jitter(hex(m.rock2)),
      cover: kind === 'rock' ? 0 : coverOf(m.coverage, rank, same),
      coatLight: jitter(coat.clone()),
      coatDark: jitter(coat.clone().multiplyScalar(kind === 'ice' ? 0.75 : 0.55)),
    });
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
    // Très irrégulier : le rayon ne doit jamais s'effondrer sur le centre (surface retournée).
    h = Math.max(h, 0.2);
    heights[i] = h;
    d.multiplyScalar(h).multiply(stretch);
    pos.setXYZ(i, d.x, d.y, d.z);
    maxR = Math.max(maxR, d.length());
  }
  geo.scale(1 / maxR, 1 / maxR, 1 / maxR);
  geo.computeVertexNormals();

  // Couleurs : mélange clair / sombre par un bruit, creux plus sombres ; puis le dépôt (glace ou métal)
  // par plaques sur une part `cover` de la surface. Attribut `cover` : 1 sous le dépôt (rugosité et
  // métallicité du dépôt à l'affichage, voir rockDetail.ts).
  let hMin = Infinity, hMax = -Infinity;
  for (const h of heights) { hMin = Math.min(hMin, h); hMax = Math.max(hMax, h); }
  const n = pos.count;
  const tone = new Float32Array(n);
  const height = new Float32Array(n);
  const patch = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    tone[i] = THREE.MathUtils.clamp((0.5 + 0.5 * fbm3(noise, d.x * 2.5 + 7, d.y * 2.5, d.z * 2.5, 4)) * 1.2 - 0.1, 0, 1);
    height[i] = (heights[i] - hMin) / Math.max(1e-6, hMax - hMin);
    // Givre dans les creux, métal sur les reliefs (roche usée), découpés par un bruit en plaques.
    const blot = 0.5 + 0.5 * fbm3(noise, d.x * 1.7 + 31, d.y * 1.7, d.z * 1.7, 4);
    patch[i] = 0.65 * blot + 0.35 * (v.kind === 'ice' ? 1 - height[i] : height[i]);
  }
  const mask = coverMask(patch, v.cover);
  const colors = new Float32Array(n * 3);
  const c = new THREE.Color();
  const coat = new THREE.Color();
  for (let i = 0; i < n; i++) {
    c.copy(v.dark).lerp(v.light, tone[i]).multiplyScalar(0.55 + 0.45 * height[i]);
    if (mask[i] > 0) {
      coat.copy(v.coatDark).lerp(v.coatLight, tone[i]).multiplyScalar(0.7 + 0.3 * height[i]);
      if (v.kind === 'ice') coat.lerp(v.coatLight, 0.35 * height[i]);
      c.lerp(coat, mask[i]);
    }
    // Pas de conversion ici : les couleurs lues avec setStyle(…, SRGBColorSpace) sont déjà linéaires.
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('cover', new THREE.BufferAttribute(mask, 1));
  return geo;
}

/**
 * Masque du dépôt (0 à 1 par sommet) : les sommets dont `patch` est le plus fort, sur une part `cover`
 * de la surface (seuil au quantile, pour que la part soit exacte quelle que soit la forme), bord adouci.
 */
export function coverMask(patch: Float32Array, cover: number): Float32Array {
  const out = new Float32Array(patch.length);
  if (cover <= 0) return out;
  if (cover >= 0.999) return out.fill(1);
  const sorted = Float32Array.from(patch).sort();
  const threshold = sorted[Math.floor((1 - cover) * (sorted.length - 1))];
  for (let i = 0; i < patch.length; i++) out[i] = THREE.MathUtils.smoothstep(patch[i], threshold - 0.03, threshold + 0.03);
  return out;
}

/**
 * Matériau d'une forme. À l'affichage, rugosité et métallicité suivent le dépôt sommet par sommet
 * (`patchRockMaterial`, d'après `userData.rock` et `userData.coat`) ; le matériau standard exporté en
 * prend la moyenne.
 */
export function rockMaterial(v: Variant): THREE.MeshStandardMaterial {
  const rock = SURFACE.rock;
  const coat = SURFACE[v.kind];
  const material = new THREE.MeshStandardMaterial({
    name: `asteroide_${v.kind}`,
    vertexColors: true,
    roughness: THREE.MathUtils.lerp(rock.roughness, coat.roughness, v.cover),
    metalness: THREE.MathUtils.lerp(rock.metalness, coat.metalness, v.cover),
  });
  material.userData = { rock, coat };
  return material;
}

/**
 * Bloc de décor. Le champ (x, y, z) et la ceinture (x, z) se répètent autour de la caméra avec une
 * période `size` ; l'amas est un essaim fini (aucune répétition).
 */
export interface Block {
  /** Période de répétition par axe (ou étendue, pour l'amas). */
  size: THREE.Vector3;
  /** 1 sur les axes répétés, 0 sinon. */
  wrap: THREE.Vector3;
  count: number;
  /** Distance jusqu'à laquelle des rochers sont visibles autour de la caméra. */
  reach: number;
}

/**
 * Dimensions du bloc pour un espacement donné. Si la machine limite le nombre de rochers
 * (`maxRocks`), c'est la profondeur visible qui diminue, jamais la densité.
 */
export function blockOf(p: AsteroidsParams, maxRocks = Infinity): Block {
  const s = p.space.spacing;
  const density = 1 / (s * s * s);
  if (p.shape === 'cluster') {
    const R = p.cluster.radius;
    // Densité plus forte au centre : environ la moitié du volume d'une boule pleine.
    const count = Math.max(1, Math.round(Math.min(maxRocks, density * (4 / 3) * Math.PI * R ** 3 * 0.5)));
    return { size: new THREE.Vector3(R, R, R), wrap: new THREE.Vector3(0, 0, 0), count, reach: R };
  }
  let L = s * p.space.depth;
  if (p.shape === 'belt') {
    const h = p.belt.thickness;
    // Nombre de rochers : surface de la tuile × épaisseur (profil gaussien ≈ 0,8 × l'épaisseur).
    const countFor = (side: number) => density * side * side * h * 0.8;
    if (countFor(L) > maxRocks) L = Math.sqrt(maxRocks / (density * h * 0.8));
    return { size: new THREE.Vector3(L, h * 2, L), wrap: new THREE.Vector3(1, 0, 1), count: Math.max(1, Math.round(countFor(L))), reach: L / 2 };
  }
  if (density * L ** 3 > maxRocks) L = Math.cbrt(maxRocks / density);
  return { size: new THREE.Vector3(L, L, L), wrap: new THREE.Vector3(1, 1, 1), count: Math.max(1, Math.round(density * L ** 3)), reach: L / 2 };
}

/**
 * Densité de regroupement *périodique* sur le bloc (somme de sinusoïdes de vecteurs d'onde
 * entiers) : aucune couture quand le bloc se répète.
 */
function clumpDensity(p: AsteroidsParams, block: Block) {
  const rand = rng(p.seed + 3);
  const waves = Array.from({ length: 7 }, () => {
    const k = () => Math.floor(rand() * 5) - 2;
    return { kx: k(), ky: k(), kz: k(), phase: rand() * Math.PI * 2 };
  });
  const { x: sx, y: sy, z: sz } = block.size;
  return (x: number, y: number, z: number) => {
    let v = 0;
    for (const w of waves) v += Math.sin(2 * Math.PI * (w.kx * x / sx + w.ky * y / sy + w.kz * z / sz) + w.phase);
    const n = 0.5 + 0.5 * Math.tanh(v / 2.2); // ~[0, 1]
    return 1 - p.space.clumping * 0.95 * n;
  };
}

/** Tirage d'un point du décor, centré sur l'origine (là où démarre la caméra). */
function sampler(p: AsteroidsParams, block: Block, seedOffset: number) {
  const rand = rng(p.seed + seedOffset);
  const density = clumpDensity(p, block);
  const { x: sx, z: sz } = block.size;
  const draw = (): THREE.Vector3 => {
    if (p.shape === 'cluster') {
      const R = p.cluster.radius;
      // Boule, plus dense au centre et s'éclaircissant vers le bord.
      const r = R * Math.pow(rand(), 0.5);
      return new THREE.Vector3(gauss(rand), gauss(rand), gauss(rand)).normalize().multiplyScalar(r);
    }
    if (p.shape === 'belt') {
      let y = gauss(rand) * p.belt.thickness * 0.33;
      y = Math.max(-p.belt.thickness, Math.min(p.belt.thickness, y));
      return new THREE.Vector3((rand() - 0.5) * sx, y, (rand() - 0.5) * sz);
    }
    return new THREE.Vector3((rand() - 0.5) * sx, (rand() - 0.5) * block.size.y, (rand() - 0.5) * sz);
  };
  return {
    rand,
    next: () => {
      for (let tries = 0; tries < 20; tries++) {
        const v = draw();
        if (rand() < density(v.x, v.y, v.z)) return v;
      }
      return draw();
    },
  };
}

/** Rayon d'un rocher : loi de puissance, beaucoup de petits et quelques gros. */
export function rockSize(p: AsteroidsParams, u: number): number {
  const { sizeMin, sizeMax, smallRatio } = p.rocks;
  const hi = Math.max(sizeMax, sizeMin);
  return sizeMin + (hi - sizeMin) * u ** (1 + smallRatio * 6);
}

export function placeRocks(p: AsteroidsParams, block: Block): Placement[] {
  const s = sampler(p, block, 5);
  const rand = s.rand;
  const out: Placement[] = [];
  for (let i = 0; i < block.count; i++) {
    const axis = new THREE.Vector3(gauss(rand), gauss(rand), gauss(rand)).normalize();
    const scale = rockSize(p, rand());
    let position = s.next();
    // Pas de rocher sur la caméra au départ.
    for (let k = 0; k < 10 && position.length() < scale * 2 + p.space.spacing * 0.4; k++) position = s.next();
    out.push({
      variant: Math.floor(rand() * VARIANTS),
      position,
      quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(gauss(rand), gauss(rand), gauss(rand)).normalize(), rand() * Math.PI * 2),
      scale,
      spinAxis: axis,
      spinSpeed: (0.2 + rand()) * (rand() < 0.5 ? -1 : 1),
    });
  }
  return out;
}

/** Points de poussière, répartis dans le même bloc que les rochers. */
export function dustPositions(p: AsteroidsParams, block: Block, count: number): Float32Array {
  const s = sampler({ ...p, space: { ...p.space, clumping: p.space.clumping * 0.5 } }, block, 101);
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) out.set(s.next().toArray(), i * 3);
  return out;
}
