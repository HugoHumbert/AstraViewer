import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stationLayout, type StationMat, type StationNode, type StationParams } from '../../../shared/station.ts';

const Y = new THREE.Vector3(0, 1, 0);
/** Motif procédural par matériau : -1 aucun, 0 plaques, 1 plaques et hublots, 2 cellules solaires. */
const PATTERN: Record<StationMat, number> = { hull: 0, habitat: 1, accent: 0, frame: -1, solar: 2, radiator: 0, glow: -1, glass: -1, mirror: -1 };
/** Taille des plaques : cellules par unité du plan (la station mesure environ 2 unités). */
const PATTERN_SCALE: Record<StationMat, number> = { hull: 45, habitat: 60, accent: 50, frame: 1, solar: 80, radiator: 30, glow: 1, glass: 1, mirror: 1 };

const PATTERN_HEADER = /* glsl */ `
varying vec3 vStPos;
varying vec3 vStNor;
uniform float uStScale, uStPlate, uStWear, uStWindows, uStSeed;
uniform vec3 uStWindowColor;
uniform int uStKind;
float stHash(vec3 p) {
  p = fract(p * 0.1031 + uStSeed * 0.013);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Motif sur un plan : ligne entre les plaques (1 sur la ligne), deux tirages par plaque, hublot.
vec4 stCell(vec2 q, float axis) {
  vec2 s = q * uStScale * vec2(1.0, 2.0);
  vec2 id = floor(s);
  vec2 f = fract(s);
  vec2 w = max(fwidth(s), vec2(1e-4));
  // Plaques plus petites qu'un pixel : le motif s'efface au lieu de scintiller.
  float fade = clamp(1.5 - max(w.x, w.y) * 2.5, 0.0, 1.0);
  vec2 e = min(f, 1.0 - f) / w;
  float line = (1.0 - clamp(min(e.x, e.y) - 0.5, 0.0, 1.0)) * fade;
  vec2 d = abs(f - 0.5);
  vec2 ew = (vec2(0.2, 0.13) - d) / w;
  float win = clamp(min(ew.x, ew.y), 0.0, 1.0) * fade;
  return vec4(line, stHash(vec3(id, axis)), stHash(vec3(id.yx + 17.0, axis + 5.0)), win);
}
vec4 stPattern() {
  vec3 n = abs(normalize(vStNor));
  vec3 bw = n * n * n * n;
  bw /= bw.x + bw.y + bw.z;
  return stCell(vStPos.zy, 0.0) * bw.x + stCell(vStPos.xz, 1.0) * bw.y + stCell(vStPos.xy, 2.0) * bw.z;
}
`;

/**
 * Matériau standard avec le motif de la station, calculé dans le repère de la station (taille des
 * plaques identique sur toutes les pièces) : teinte et usure par plaque, joints, hublots allumés
 * au hasard (habitats), cellules et quadrillage argenté (panneaux solaires).
 */
function patterned(mat: THREE.MeshStandardMaterial, kind: number, uniforms: Record<string, THREE.IUniform>) {
  if (kind < 0) return mat;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uStKind: { value: kind } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStPos;\nvarying vec3 vStNor;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStPos = position;\nvStNor = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PATTERN_HEADER)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 st = stPattern();
        if (uStKind == 2) {
          diffuseColor.rgb *= 0.85 + 0.3 * st.y;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.56, 0.58), st.x * 0.8);
        } else {
          float tint = 1.0 + (st.y - 0.5) * 0.18 * uStPlate;
          // Usure : plaques ternies ou remplacées, plus sombres ou d'une autre teinte.
          float worn = step(1.0 - uStWear * 0.5, st.z);
          tint *= 1.0 - worn * (0.25 + 0.35 * st.y);
          diffuseColor.rgb *= tint * (1.0 - st.x * 0.4 * uStPlate);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.95, 0.85, 0.7), worn * uStWear * 0.6);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (0.8 + 0.4 * st.y) + uStWear * 0.15 * st.z, 0.04, 1.0);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uStKind == 1) totalEmissiveRadiance += uStWindowColor * st.w * step(1.0 - uStWindows, st.z * 0.999) * 4.0;`,
      );
  };
  mat.customProgramCacheKey = () => `station-${kind}`;
  return mat;
}

function geometryOf(n: StationNode): THREE.BufferGeometry {
  const s = n.size ?? [0.1];
  switch (n.geo) {
    case 'box':
      return new THREE.BoxGeometry(s[0], s[1], s[2]);
    case 'cylinder': {
      const r = Math.max(s[0], s[1]);
      const seg = r > 0.15 ? 64 : r > 0.04 ? 32 : 12;
      return new THREE.CylinderGeometry(s[0], s[1], s[2], s[4] !== undefined ? Math.max(8, Math.round((seg * s[4]) / (Math.PI * 2))) : seg, 1, s[4] !== undefined, s[3] ?? 0, s[4] ?? Math.PI * 2);
    }
    case 'torus': {
      const g = new THREE.TorusGeometry(s[0], s[1], s[1] > 0.02 ? 16 : 8, s[0] > 0.3 ? 160 : 64);
      return g.rotateX(Math.PI / 2);
    }
    default: {
      const r = s[0];
      return r > 0.15 ? new THREE.SphereGeometry(r, 64, 32) : new THREE.SphereGeometry(r, 20, 12);
    }
  }
}

function localMatrix(n: StationNode): THREE.Matrix4 {
  const q = new THREE.Quaternion();
  if (n.dir) q.setFromUnitVectors(Y, new THREE.Vector3(...n.dir).normalize());
  else if (n.rot) q.setFromEuler(new THREE.Euler(...n.rot));
  return new THREE.Matrix4().compose(new THREE.Vector3(...(n.pos ?? [0, 0, 0])), q, new THREE.Vector3(1, 1, 1));
}

const BEACON_COLORS = { red: 0xff2a1a, green: 0x2aff5a, white: 0xffffff };

/**
 * Station spatiale affichée : le plan (`stationLayout`) converti en maillages, fusionnés par
 * matériau et par partie tournante. Mise à l'échelle pour tenir dans un rayon de 1.
 */
export class StationObject extends THREE.Group {
  /** Contenu à l'échelle (exporté en GLB). */
  readonly inner = new THREE.Group();
  private materials: Partial<Record<StationMat, THREE.MeshStandardMaterial>> = {};
  private spinners: { object: THREE.Object3D; speed: number }[] = [];
  private beacons: { mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>; color: THREE.Color; phase: number }[] = [];
  private uniforms = {
    uStScale: { value: 30 },
    uStPlate: { value: 0.5 },
    uStWear: { value: 0.3 },
    uStWindows: { value: 0.5 },
    uStSeed: { value: 0 },
    uStWindowColor: { value: new THREE.Color() },
  };
  private time = 0;
  private spinSpeed = 0;
  params: StationParams | null = null;

  constructor() {
    super();
    this.add(this.inner);
  }

  update(p: StationParams) {
    this.params = p;
    this.clearBuild();
    this.makeMaterials(p);
    const buckets = new Map<THREE.Object3D, Map<StationMat, THREE.BufferGeometry[]>>();
    const content = new THREE.Group();
    content.name = 'station';
    const walk = (n: StationNode, parent: THREE.Matrix4, out: THREE.Object3D) => {
      let world = parent.clone().multiply(localMatrix(n));
      if (n.spin) {
        // Partie tournante : son propre groupe, ses pièces dans son repère.
        const g = new THREE.Group();
        g.name = 'habitat_tournant';
        world.decompose(g.position, g.quaternion, g.scale);
        out.add(g);
        this.spinners.push({ object: g, speed: n.spin });
        out = g;
        world = new THREE.Matrix4();
      }
      if (n.geo && n.beacon) {
        const mat = new THREE.MeshBasicMaterial({ color: BEACON_COLORS[n.beacon] });
        const mesh = new THREE.Mesh(geometryOf(n) as THREE.SphereGeometry, mat);
        mesh.name = `feu_${n.beacon}`;
        world.decompose(mesh.position, mesh.quaternion, mesh.scale);
        out.add(mesh);
        this.beacons.push({ mesh, color: new THREE.Color(BEACON_COLORS[n.beacon]), phase: n.beacon === 'white' ? 0.5 : 0 });
      } else if (n.geo && n.mat) {
        let byMat = buckets.get(out);
        if (!byMat) buckets.set(out, (byMat = new Map()));
        const list = byMat.get(n.mat) ?? [];
        list.push(geometryOf(n).applyMatrix4(world));
        byMat.set(n.mat, list);
      }
      for (const ch of n.children ?? []) walk(ch, world, out);
    };
    walk(stationLayout(p), new THREE.Matrix4(), content);
    for (const [out, byMat] of buckets) {
      for (const [mat, geos] of byMat) {
        const merged = mergeGeometries(geos);
        for (const g of geos) g.dispose();
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, this.materials[mat]);
        mesh.name = mat;
        mesh.castShadow = mat !== 'glow';
        mesh.receiveShadow = mat !== 'glow';
        out.add(mesh);
      }
    }
    // Centrée et ramenée dans un rayon de 1.
    const sphere = new THREE.Box3().setFromObject(content).getBoundingSphere(new THREE.Sphere());
    const k = 1 / Math.max(1e-3, sphere.radius);
    content.position.copy(sphere.center).multiplyScalar(-k);
    content.scale.setScalar(k);
    this.inner.add(content);
    this.spinSpeed = p.motion.spin;
  }

  private makeMaterials(p: StationParams) {
    const srgb = (hex: string) => new THREE.Color().setStyle(hex, THREE.SRGBColorSpace);
    const h = p.hull;
    const u = this.uniforms;
    u.uStPlate.value = h.plates;
    u.uStWear.value = h.wear;
    u.uStWindows.value = p.lights.windows;
    u.uStSeed.value = p.seed % 1000;
    u.uStWindowColor.value.copy(srgb(p.lights.windowColor));
    const std = (mat: StationMat, o: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial({ name: mat, ...o });
      const own = { ...u, uStScale: { value: PATTERN_SCALE[mat] } };
      this.materials[mat] = patterned(m, PATTERN[mat], own);
    };
    std('hull', { color: srgb(h.color), metalness: h.metalness, roughness: 0.55 });
    std('habitat', { color: srgb(h.color), metalness: h.metalness * 0.8, roughness: 0.6, emissive: 0x000000 });
    std('accent', { color: srgb(h.accent), metalness: Math.min(1, h.metalness + 0.35), roughness: 0.38 });
    std('frame', { color: srgb(h.frame), metalness: 0.6, roughness: 0.5 });
    std('solar', { color: srgb(h.solarColor), metalness: 0.4, roughness: 0.25, side: THREE.DoubleSide });
    std('radiator', { color: srgb('#e6e6e1'), metalness: 0, roughness: 0.75, side: THREE.DoubleSide });
    std('glow', { color: 0x000000, emissive: srgb(p.lights.glowColor), emissiveIntensity: 0.5 + 5 * p.lights.glow });
    std('mirror', { color: srgb('#b4bcc6'), metalness: 0.75, roughness: 0.12, side: THREE.DoubleSide });
    // Verrières : verre sombre et bleuté, reflet net du soleil.
    std('glass', { color: srgb('#2c3d57'), metalness: 0.6, roughness: 0.12 });
  }

  tick(dt: number) {
    this.time += dt;
    for (const s of this.spinners) s.object.rotation.y += dt * this.spinSpeed * 0.25 * s.speed;
    // Feux de position : un éclat bref toutes les 1,5 s.
    for (const b of this.beacons) {
      const t = (this.time / 1.5 + b.phase) % 1;
      const on = t < 0.12 ? 1 : 0.04;
      b.mesh.material.color.copy(b.color).multiplyScalar(on * 12);
    }
  }

  /** Rayon englobant en unités de scène. */
  get extent() {
    return 1;
  }

  private clearBuild() {
    this.inner.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (o.material instanceof THREE.MeshBasicMaterial) o.material.dispose();
      }
    });
    this.inner.clear();
    for (const m of Object.values(this.materials)) m.dispose();
    this.materials = {};
    this.spinners = [];
    this.beacons = [];
  }

  dispose() {
    this.clearBuild();
  }
}
