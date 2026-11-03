import * as THREE from 'three';
import { armPitch, bulgeRadius, diskHeight, galaxyStarCount, sampleGalaxyStars, type GalaxyParams } from '../../../shared/galaxy.ts';
import { random } from '../../../shared/moons.ts';
import { seedVector } from '../planet/bake.ts';
import noiseSrc from '../glsl/noise.glsl?raw';
import mapSrc from './glsl/map.glsl?raw';
import volumeSrc from './glsl/volume.glsl?raw';
import { depthProxy } from '../depthProxy.ts';

const [volumeVertex, volumeFragment] = volumeSrc.split('//#fragment');

const SHAPES = { spiral: 0, barred: 1, elliptical: 2, irregular: 3 } as const;

const MAP_VERTEX = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const MAP_FRAGMENT = /* glsl */ `
precision highp float;
${noiseSrc}
${mapSrc}
in vec2 vUv;
out vec4 outColor;
void main() { outColor = galaxyMap(vUv); }
`;

const STAR_VERTEX = /* glsl */ `
attribute float aSize;
varying vec3 vColor;
uniform float uPixelRatio, uBright;
void main() {
  vColor = color * uBright;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio;
}
`;

const STAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 4.0) * (1.0 - smoothstep(0.8, 1.0, d));
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

/** Taille de la carte relue pour placer les étoiles (le rendu, lui, utilise la carte complète). */
const SAMPLE_MAP = 256;

/**
 * Galaxie : volume de gaz et d'étoiles (lancer de rayons dans une boîte, d'après une carte vue de
 * dessus précalculée) et étoiles en points tirées d'après la même carte. Rayon du disque = 1.
 */
export class GalaxyObject extends THREE.Group {
  /** Pivot incliné selon `orientation.tilt` ; la galaxie tourne autour de son axe à l'intérieur. */
  private readonly spin = new THREE.Group();
  /** Profondeur du disque (profondeur de champ) : le volume, transparent, n'en écrit pas. */
  private depth = depthProxy(new THREE.CircleGeometry(1.1, 64), { side: THREE.DoubleSide });
  /** Cartes vues de dessus : couche jeune et mince (avec la poussière), disque épais des vieilles étoiles. */
  private maps: THREE.WebGLRenderTarget[] = [];
  private mapUniforms: Record<string, THREE.IUniform>;
  private volume: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
  private stars: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private mapKey = '';
  private starKey = '';
  private time = 0;
  params!: GalaxyParams;

  constructor(private renderer: THREE.WebGLRenderer, private mapSize = 1024, steps = 96) {
    super();
    this.add(this.spin);
    this.mapUniforms = {
      uSeed: { value: new THREE.Vector3() },
      uShape: { value: 0 },
      uLayer: { value: 0 },
      uArms: { value: 2 }, uPitch: { value: 0.3 }, uArmWidth: { value: 0.5 }, uContrast: { value: 0.7 }, uChaos: { value: 0.3 },
      uBarLen: { value: 0.3 }, uBarWidth: { value: 0.1 }, uExtent: { value: 0.5 },
      uNebula: { value: 0.5 }, uDust: { value: 0.5 },
      uYoung: { value: new THREE.Color() }, uOld: { value: new THREE.Color() }, uNebColor: { value: new THREE.Color() },
    };
    this.volume = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.ShaderMaterial({
        vertexShader: volumeVertex,
        fragmentShader: volumeFragment,
        uniforms: {
          uMapYoung: { value: null },
          uMapOld: { value: null },
          uCamLocal: { value: new THREE.Vector3() },
          uBound: { value: new THREE.Vector3(1.25, 0.3, 1.25) },
          uShape: { value: 0 },
          uSteps: { value: steps },
          uH: { value: 0.03 }, uBulgeR: { value: 0.1 }, uCoreBright: { value: 1 },
          uBarLen: { value: 0.3 }, uBarW: { value: 0.1 }, uFlatten: { value: 0.3 }, uConc: { value: 0.5 },
          uBright: { value: 1 }, uTime: { value: 0 },
          uCoreColor: { value: new THREE.Color() }, uOld: { value: new THREE.Color() }, uDustColor: { value: new THREE.Color() },
        },
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        // Couleur prémultipliée : la poussière masque le fond (alpha), le gaz s'y ajoute.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.volume.frustumCulled = false;
    this.volume.renderOrder = 1;
    this.volume.onBeforeRender = (_r, _s, camera) => {
      // Caméra dans le repère de la galaxie (pour le lancer de rayons).
      this.volume.updateMatrixWorld();
      const local = this.volume.worldToLocal(camera.getWorldPosition(new THREE.Vector3()));
      const scale = this.volume.scale;
      this.volume.material.uniforms.uCamLocal.value.set(local.x * scale.x, local.y * scale.y, local.z * scale.z);
    };
    this.spin.add(this.volume);

    this.stars = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERTEX,
        fragmentShader: STAR_FRAGMENT,
        uniforms: { uPixelRatio: { value: 1 }, uBright: { value: 1 } },
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.stars.frustumCulled = false;
    this.stars.renderOrder = 2;
    this.spin.add(this.stars);
    this.depth.rotation.x = -Math.PI / 2;
    this.spin.add(this.depth);
  }

  /** Qualité d'affichage : taille de la carte et nombre de pas du lancer de rayons. */
  setQuality(mapSize: number, steps: number) {
    this.volume.material.uniforms.uSteps.value = steps;
    if (mapSize !== this.mapSize) {
      this.mapSize = mapSize;
      this.mapKey = '';
      if (this.params) this.update(this.params);
    }
  }

  update(p: GalaxyParams) {
    this.params = p;
    const mu = this.mapUniforms;
    mu.uSeed.value.copy(seedVector(p.seed));
    mu.uShape.value = SHAPES[p.shape];
    mu.uArms.value = p.arms.count;
    mu.uPitch.value = armPitch(p.arms.twist);
    mu.uArmWidth.value = p.arms.width;
    mu.uContrast.value = p.arms.contrast;
    mu.uChaos.value = p.shape === 'irregular' ? Math.max(0.6, p.arms.chaos) : p.arms.chaos;
    mu.uBarLen.value = p.bar.length;
    mu.uBarWidth.value = p.bar.width;
    mu.uExtent.value = p.disk.extent;
    mu.uNebula.value = p.nebulae.amount;
    mu.uDust.value = p.dust.amount;
    mu.uYoung.value.set(p.stars.young);
    mu.uOld.value.set(p.stars.old);
    mu.uNebColor.value.set(p.nebulae.color);

    const h = diskHeight(p);
    const rb = bulgeRadius(p);
    const u = this.volume.material.uniforms;
    u.uShape.value = SHAPES[p.shape];
    u.uH.value = h;
    u.uBulgeR.value = rb;
    u.uCoreBright.value = p.core.brightness;
    u.uBarLen.value = p.bar.length;
    u.uBarW.value = p.bar.width;
    u.uFlatten.value = p.elliptical.flattening;
    u.uConc.value = p.elliptical.concentration;
    u.uBright.value = p.stars.brightness;
    u.uCoreColor.value.set(p.core.color);
    u.uOld.value.set(p.stars.old);
    u.uDustColor.value.set(p.dust.color);
    // Boîte englobante : un disque mince (avec son bulbe), ou l'ellipsoïde.
    const bound = p.shape === 'elliptical'
      ? new THREE.Vector3(1.2, 1.2 * (1 - p.elliptical.flattening) + 0.05, 1.2)
      : new THREE.Vector3(1.25, Math.max(h * 9, rb * 1.6, p.shape === 'barred' ? p.bar.width * 1.5 : 0) + 0.02, 1.25);
    u.uBound.value.copy(bound);
    this.volume.scale.copy(bound);
    this.spin.rotation.set(0, this.spin.rotation.y, 0);
    // Inclinaison : 90 = vue de dessus (vers la caméra, qui regarde selon -z), 0 = par la tranche.
    this.rotation.set(THREE.MathUtils.degToRad(p.orientation.tilt), 0, 0);

    const mapKey = JSON.stringify([p.seed, p.shape, p.arms, p.bar, p.disk.extent, p.nebulae, p.dust.amount, p.stars.young, p.stars.old, this.mapSize]);
    if (mapKey !== this.mapKey) {
      this.mapKey = mapKey;
      this.bakeMap();
    }
    const starKey = JSON.stringify([mapKey, p.core, p.disk.thickness, p.elliptical, p.stars.amount]);
    if (starKey !== this.starKey) {
      this.starKey = starKey;
      this.buildStars();
    }
    this.stars.material.uniforms.uBright.value = p.stars.brightness;
  }

  /** Compile d'avance le shader des cartes, sans bloquer la page (voir `Editor.warmUp`). */
  warmUpMaps(): Promise<void> {
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: MAP_VERTEX, fragmentShader: MAP_FRAGMENT, uniforms: this.mapUniforms });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    // Le programme reste en cache (même source) une fois le matériau libéré.
    return this.renderer.compileAsync(new THREE.Scene().add(quad), new THREE.Camera()).then(() => {
      mat.dispose();
      quad.geometry.dispose();
    });
  }

  /** Rend une couche de la carte (`layer`) dans une cible de `size` pixels (flottante si on doit la relire). */
  private renderMap(size: number, readable: boolean, layer = 0): { target: THREE.WebGLRenderTarget; pixels: Float32Array | null } {
    this.mapUniforms.uLayer.value = layer;
    const target = new THREE.WebGLRenderTarget(size, size, {
      type: readable ? THREE.FloatType : THREE.HalfFloatType,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: MAP_VERTEX, fragmentShader: MAP_FRAGMENT, uniforms: this.mapUniforms });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    const scene = new THREE.Scene().add(quad);
    const prev = this.renderer.getRenderTarget();
    let pixels: Float32Array | null = null;
    try {
      this.renderer.setRenderTarget(target);
      this.renderer.render(scene, new THREE.Camera());
      if (readable) {
        pixels = new Float32Array(size * size * 4);
        this.renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
      }
    } finally {
      this.renderer.setRenderTarget(prev);
      mat.dispose();
      quad.geometry.dispose();
    }
    return { target, pixels };
  }

  private bakeMap() {
    for (const m of this.maps) m.dispose();
    this.maps = [0, 1].map((layer) => this.renderMap(this.mapSize, false, layer).target);
    this.volume.material.uniforms.uMapYoung.value = this.maps[0].texture;
    this.volume.material.uniforms.uMapOld.value = this.maps[1].texture;
  }

  private buildStars() {
    const p = this.params;
    const count = galaxyStarCount(p);
    let map: Float32Array | null = null;
    if (count > 0 && p.shape !== 'elliptical') {
      // Les deux couches réunies : émission totale, poussière de la couche mince.
      const [young, old] = [0, 1].map((layer) => {
        const small = this.renderMap(SAMPLE_MAP, true, layer);
        small.target.dispose();
        return small.pixels!;
      });
      map = young;
      for (let i = 0; i < map.length; i++) if (i % 4 !== 3) map[i] += old[i];
    }
    const lin = (hex: string): [number, number, number] => {
      const c = new THREE.Color(hex);
      return [c.r, c.g, c.b];
    };
    const s = sampleGalaxyStars(p, map, SAMPLE_MAP, count, random(p.seed * 31 + 5), lin(p.core.color), lin(p.stars.old));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(s.colors, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(s.sizes, 1));
    this.stars.geometry.dispose();
    this.stars.geometry = g;
    this.stars.visible = count > 0;
  }

  tick(dt: number) {
    if (!this.params) return;
    this.time += dt;
    this.volume.material.uniforms.uTime.value = this.time;
    this.stars.material.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    // Rotation lente (sens direct vu de dessus : les bras traînent derrière).
    this.spin.rotation.y += dt * 0.02 * this.params.orientation.speed;
  }

  dispose() {
    for (const m of this.maps) m.dispose();
    this.volume.geometry.dispose();
    this.volume.material.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
    this.depth.geometry.dispose();
    this.depth.material.dispose();
  }
}
