import * as THREE from 'three';
import type { AsteroidsParams } from '../../../shared/asteroids.ts';
import { addRockDetail } from './rockDetail.ts';
import { dustPositions, extentOf, makeVariants, placeRocks, rockGeometry, rockMaterial, VARIANTS, type Placement } from './generate.ts';

/** Grain de poussière rond et doux (au lieu du carré par défaut des points). */
function dustSprite(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Seuils de taille (part du plus gros rocher) des niveaux de détail : gros, moyens, petits. */
const TIERS = [0.55, 0.2, 0];

export interface FieldQuality {
  maxRocks: number;
  /** Détail de l'icosphère pour les gros, moyens et petits rochers. */
  detail: [number, number, number];
  /** Relief fin au rendu (affichage seulement). */
  surfaceDetail?: boolean;
  /** Particules de poussière (affichage ; non exportées). */
  dust?: boolean;
}

/**
 * Champ d'astéroïdes : une douzaine de formes, chacune en deux niveaux de détail, instanciées
 * en milliers de rochers. Ce qui est affiché est exactement ce qui est exporté.
 */
export class AsteroidField extends THREE.Group {
  private spin = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private placements: { mesh: THREE.InstancedMesh; index: number; p: Placement }[] = [];
  private dust: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;
  private time = 0;
  private sprite: THREE.Texture | null = null;
  /** Formes déjà calculées : changer la répartition, la poussière ou le mouvement ne les refait pas. */
  private cache = new Map<string, THREE.BufferGeometry>();
  params!: AsteroidsParams;

  constructor() {
    super();
    this.add(this.spin);
  }

  /** (Re)construit le champ. `count` borne le nombre affiché (qualité), sans changer la répartition. */
  build(p: AsteroidsParams, q: FieldQuality, count = Math.min(p.layout.count, q.maxRocks)) {
    this.params = p;
    this.clear3d();
    const variants = makeVariants(p);
    const all = placeRocks(p);
    // Sous-échantillon régulier : quand on affiche moins de rochers, la répartition reste la même.
    const step = all.length / count;
    const shown = Array.from({ length: count }, (_, i) => all[Math.floor(i * step)]);
    const top = Math.max(p.rocks.sizeMax, p.rocks.sizeMin);
    const tierOf = (scale: number) => TIERS.findIndex((t) => scale >= top * t);
    // Champ très dense : un cran de détail en moins pour les gros rochers (ils sont nombreux).
    const detail = [...q.detail];
    if (count > 6000) detail[0] = Math.max(detail[1], detail[0] - 1);

    const m = new THREE.Matrix4();
    for (let v = 0; v < VARIANTS; v++) {
      const material = rockMaterial(variants[v]);
      if (q.surfaceDetail) addRockDetail(material);
      for (let tier = 0; tier < TIERS.length; tier++) {
        const group = shown.filter((r) => r.variant === v && tierOf(r.scale) === tier);
        if (!group.length) continue;
        const geo = this.geometry(p, variants, v, detail[tier]);
        const mesh = new THREE.InstancedMesh(geo, material, group.length);
        mesh.name = `asteroides_${v}_${['gros', 'moyens', 'petits'][tier]}`;
        mesh.castShadow = mesh.receiveShadow = true;
        group.forEach((r, i) => {
          m.compose(r.position, r.quaternion, new THREE.Vector3().setScalar(r.scale));
          mesh.setMatrixAt(i, m);
          this.placements.push({ mesh, index: i, p: r });
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        this.meshes.push(mesh);
        this.spin.add(mesh);
      }
    }

    if (p.dust.amount > 0 && q.dust !== false) {
      const n = Math.round(p.dust.amount * 40000 * Math.min(1, count / p.layout.count + 0.25));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(dustPositions(p, n), 3));
      const color = new THREE.Color().setStyle(p.dust.color, THREE.SRGBColorSpace).multiplyScalar(p.dust.brightness * 0.6);
      this.sprite ??= dustSprite();
      this.dust = new THREE.Points(geo, new THREE.PointsMaterial({
        color, map: this.sprite, size: Math.max(p.rocks.sizeMin * 1.2, 0.012), sizeAttenuation: true,
        transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      this.dust.name = 'poussiere';
      this.spin.add(this.dust);
    }
  }

  private geometry(p: AsteroidsParams, variants: ReturnType<typeof makeVariants>, v: number, detail: number) {
    // Seuls la graine, les rochers et la matière définissent une forme.
    const key = JSON.stringify([p.seed, p.rocks.irregularity, p.rocks.elongation, p.rocks.craters, p.material, v, detail]);
    let geo = this.cache.get(key);
    if (!geo) {
      geo = rockGeometry(p, variants[v], detail);
      this.cache.set(key, geo);
      // Taille bornée : les formes d'anciens réglages sont libérées.
      if (this.cache.size > 120) {
        const [oldKey, old] = this.cache.entries().next().value!;
        if (!this.meshes.some((m) => m.geometry === old)) old.dispose();
        this.cache.delete(oldKey);
      }
    }
    return geo;
  }

  get extent(): number {
    return this.params ? extentOf(this.params) : 8;
  }

  /** Nombre de rochers affichés et de triangles, pour les mesures. */
  get stats() {
    let triangles = 0;
    for (const mesh of this.meshes) triangles += (mesh.geometry.index!.count / 3) * mesh.count;
    return { rocks: this.placements.length, triangles };
  }

  tick(dt: number) {
    if (!this.params) return;
    this.time += dt;
    this.spin.rotation.y += dt * this.params.motion.orbit * 0.05;
    // Rotation propre de chaque rocher ; coûteux en processeur, donc limité aux champs raisonnables.
    const speed = this.params.motion.spin;
    if (speed <= 0 || this.placements.length > 8000) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    for (const { mesh, index, p } of this.placements) {
      q.setFromAxisAngle(p.spinAxis, this.time * p.spinSpeed * speed).multiply(p.quaternion);
      mesh.setMatrixAt(index, m.compose(p.position, q, s.setScalar(p.scale)));
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }

  private clear3d() {
    const materials = new Set<THREE.Material>();
    for (const mesh of this.meshes) {
      // Les géométries restent en cache ; elles sont libérées par dispose().
      materials.add(mesh.material as THREE.Material);
      mesh.dispose();
      this.spin.remove(mesh);
    }
    for (const mat of materials) mat.dispose();
    this.meshes = [];
    this.placements = [];
    if (this.dust) {
      this.dust.geometry.dispose();
      this.dust.material.dispose();
      this.spin.remove(this.dust);
      this.dust = null;
    }
  }

  dispose() {
    this.clear3d();
    for (const geo of this.cache.values()) geo.dispose();
    this.cache.clear();
    this.sprite?.dispose();
  }
}
