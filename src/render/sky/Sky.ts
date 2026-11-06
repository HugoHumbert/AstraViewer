import * as THREE from 'three';
import type { SkyboxParams } from '../../../shared/skybox.ts';
import { seedVector } from '../planet/bake.ts';
import { HdrWriter } from '../../export/hdr.ts';
import noiseSrc from '../glsl/noise.glsl?raw';
import skySrc from './glsl/sky.glsl?raw';
import bakeSrc from './glsl/bake.frag?raw';

// uUvRect (x, y, largeur, hauteur) : portion de l'image complète rendue dans la cible,
// pour produire un grand panorama par bandes dans une petite cible.
const QUAD_VERTEX = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
uniform vec4 uUvRect;
void main() { vUv = uUvRect.xy + uv * uUvRect.zw; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const LIVE_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const LIVE_FRAGMENT = /* glsl */ `
#include <noise>
#include <sky>
varying vec3 vDir;
uniform sampler2D uDiffuse;
uniform vec2 uDiffuseSize;
uniform float uPixelAngle;
uniform bool uDiffuseOnly;

// Filtrage bicubique (B-spline) en 4 lectures bilinéaires : lisse l'agrandissement du panorama.
vec4 cubicWeights(float v) {
  vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
  vec4 s = n * n * n;
  float x = s.x;
  float y = s.y - 4.0 * s.x;
  float z = s.z - 4.0 * s.y + 6.0 * s.x;
  return vec4(x, y, z, 6.0 - x - y - z) / 6.0;
}
vec4 textureBicubic(sampler2D tex, vec2 uv, vec2 size) {
  vec2 p = uv * size - 0.5;
  vec2 f = fract(p);
  p -= f;
  vec4 xc = cubicWeights(f.x);
  vec4 yc = cubicWeights(f.y);
  vec4 c = p.xxyy + vec2(-0.5, 1.5).xyxy;
  vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
  vec4 o = (c + vec4(xc.yw, yc.yw) / s) / size.xxyy;
  vec4 s0 = texture2D(tex, o.xz), s1 = texture2D(tex, o.yz), s2 = texture2D(tex, o.xw), s3 = texture2D(tex, o.yw);
  float sx = s.x / (s.x + s.y);
  float sy = s.z / (s.z + s.w);
  return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
}

void main() {
  vec3 dir = normalize(vDir);
#ifdef LIVE_DIFFUSE
  vec4 d = skyDiffuse(dir); // calculé à la résolution de l'écran : aucun texel visible
#else
  vec4 d = textureBicubic(uDiffuse, equirectUv(dir), uDiffuseSize);
#endif
  // Capture pour un trou noir : le fond diffus et sa transmission seuls (il calcule les étoiles).
  gl_FragColor = uDiffuseOnly ? d : vec4(d.rgb + stars(dir, uPixelAngle) * d.a, 1.0);
}
`;

const expand = (src: string) => src.replace('#include <noise>', noiseSrc).replace('#include <sky>', skySrc);
const color = (hex: string) => new THREE.Color(hex);

/** Rangées rendues puis relues à la fois : évite les longues commandes GPU (délai Windows). */
const STRIP_ROWS = 256;

export interface SkyMode {
  mode: 0 | 1 | 2;
  face: number;
  pixelAngle: number;
  exposure: number;
}

/** Ciel affiché autour de la caméra, et ses exports (panorama HDR/PNG, cubemap). */
export class Sky extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  private uniforms: Record<string, THREE.IUniform>;
  private bakeMat: THREE.RawShaderMaterial;
  private quadScene = new THREE.Scene();
  private quadCamera = new THREE.Camera();
  private diffuse: THREE.WebGLRenderTarget | null = null;
  params!: SkyboxParams;
  private live = false;
  private lastWidth = 2048;

  constructor(private renderer: THREE.WebGLRenderer) {
    const uniforms: Record<string, THREE.IUniform> = Object.fromEntries(
      ['uSeed', 'uBackground', 'uStarDensity', 'uStarBrightness', 'uStarSize', 'uStarColors', 'uStarGlow', 'uMwIntensity',
        'uMwWidth', 'uMwCore', 'uMwDust', 'uMwDustSeed', 'uMwNormal', 'uMwCoreDir', 'uMwColor', 'uMwCoreColor', 'uNebAmount',
        'uNebBrightness', 'uNebScale', 'uNebWisps', 'uNebTurbulence', 'uNebDust', 'uNeb1', 'uNeb2', 'uNeb3',
        'uGalaxies', 'uGalaxySize'].map((k) => [k, { value: null as unknown }]),
    );
    super(
      new THREE.SphereGeometry(500, 64, 32),
      new THREE.ShaderMaterial({
        vertexShader: LIVE_VERTEX,
        fragmentShader: expand(LIVE_FRAGMENT),
        uniforms: {
          ...uniforms, uDiffuse: { value: null }, uDiffuseSize: { value: new THREE.Vector2(1, 1) }, uPixelAngle: { value: 0.001 },
          uDiffuseOnly: { value: false },
        },
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.uniforms = uniforms;
    this.renderOrder = -10;
    this.frustumCulled = false;

    this.bakeMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: QUAD_VERTEX,
      fragmentShader: expand(bakeSrc),
      uniforms: {
        ...uniforms,
        uMode: { value: 0 }, uFace: { value: -1 }, uPixelAngle: { value: 0.001 }, uExposure: { value: 1 },
        uUvRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      },
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bakeMat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  private setUniforms(p: SkyboxParams) {
    const u = this.uniforms;
    const set = (k: string, v: unknown) => (u[k].value = v);
    set('uSeed', seedVector(p.seed));
    set('uBackground', color(p.background));
    set('uStarDensity', p.stars.density);
    set('uStarBrightness', p.stars.brightness);
    set('uStarSize', p.stars.size);
    set('uStarColors', p.stars.colors);
    set('uStarGlow', p.stars.glow);
    const m = p.milkyWay;
    // Le plan de la galaxie : incliné autour de X, puis tourné autour de la verticale.
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(m.tilt), THREE.MathUtils.degToRad(m.rotation), 0, 'YXZ'));
    set('uMwNormal', new THREE.Vector3(0, 1, 0).applyQuaternion(q));
    set('uMwCoreDir', new THREE.Vector3(0, 0, -1).applyQuaternion(q));
    set('uMwIntensity', m.intensity);
    set('uMwWidth', m.width);
    set('uMwCore', m.core);
    set('uMwDust', m.dust);
    // Motif des poussières : décalage du bruit, propre à chaque valeur (0 = le motif d'origine).
    set('uMwDustSeed', new THREE.Vector3(7.13, 3.71, 5.29).multiplyScalar(m.dustPattern));
    set('uMwColor', color(m.color));
    set('uMwCoreColor', color(m.coreColor));
    const n = p.nebula;
    set('uNebAmount', n.amount);
    set('uNebBrightness', n.brightness);
    set('uNebScale', n.size);
    set('uNebWisps', n.wisps);
    set('uNebTurbulence', n.turbulence);
    set('uNebDust', n.dust);
    set('uNeb1', color(n.color1));
    set('uNeb2', color(n.color2));
    set('uNeb3', color(n.color3));
    set('uGalaxies', p.galaxies.count);
    set('uGalaxySize', p.galaxies.size);
  }

  /**
   * Fond diffus calculé en direct à chaque image (net à toute résolution, GPU de bureau)
   * plutôt que lu dans un panorama précalculé (mobile).
   */
  setLiveDiffuse(live: boolean) {
    // Pas encore de panorama (voir `prime`) : le mode précalculé doit le calculer.
    if (live === this.live && (live || this.diffuse)) return;
    this.live = live;
    if (live) this.material.defines.LIVE_DIFFUSE = '';
    else delete this.material.defines.LIVE_DIFFUSE;
    this.material.needsUpdate = true;
    if (!live && this.params) this.update(this.params, this.lastWidth);
  }

  /**
   * Retient le ciel sans rien calculer : `setLiveDiffuse` fera le précalcul si le mode choisi l'exige
   * (sur ordinateur, le ciel est calculé en direct : le panorama de départ ne servait à rien).
   */
  prime(p: SkyboxParams, width: number) {
    this.params = p;
    this.lastWidth = width;
    this.setUniforms(p);
  }

  /** Met à jour le ciel ; en mode précalculé, `width` est la largeur du panorama. */
  update(p: SkyboxParams, width: number) {
    this.params = p;
    this.lastWidth = width;
    this.setUniforms(p);
    if (this.live) return;
    if (!this.diffuse || this.diffuse.width !== width) {
      this.diffuse?.dispose();
      // Pas de mipmaps : le contenu est doux, et cela évite une couture au raccord du panorama.
      this.diffuse = new THREE.WebGLRenderTarget(width, width / 2, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping,
        depthBuffer: false,
      });
    }
    this.render(this.diffuse, { mode: 0, face: -1, pixelAngle: 0, exposure: 1 });
    this.material.uniforms.uDiffuse.value = this.diffuse.texture;
    this.material.uniforms.uDiffuseSize.value.set(width, width / 2);
  }

  /** Compile d'avance le shader du précalcul (voir `Viewer.warmUp`). */
  warmUp(): Promise<void> {
    return this.renderer.compileAsync(this.quadScene, this.quadCamera).then(() => undefined);
  }

  /** Uniformes du ciel (partagés par référence) : un autre shader peut l'évaluer à l'identique. */
  get sharedUniforms(): Record<string, THREE.IUniform> {
    return { ...this.uniforms, uPixelAngle: this.material.uniforms.uPixelAngle };
  }

  /** Rendu du fond diffus seul, transmission en alpha (capture pour un trou noir, `captureSky`). */
  set diffuseOnly(on: boolean) {
    this.material.uniforms.uDiffuseOnly.value = on;
  }

  /** Taille angulaire d'un pixel de l'image finale : fixe la netteté des étoiles. */
  setPixelAngle(a: number) {
    this.material.uniforms.uPixelAngle.value = a;
  }

  private render(target: THREE.WebGLRenderTarget, m: SkyMode) {
    const b = this.bakeMat.uniforms;
    b.uMode.value = m.mode;
    b.uFace.value = m.face;
    b.uPixelAngle.value = m.pixelAngle;
    b.uExposure.value = m.exposure;
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCamera);
    this.renderer.setRenderTarget(prev);
  }

  /**
   * Rend une image width × height par bandes de STRIP_ROWS lignes dans une petite cible
   * réutilisée : peu de mémoire GPU et des commandes courtes (délai GPU de Windows).
   * `onStrip(y, rows, pixels)` reçoit les lignes y..y+rows (comptées depuis le bas).
   */
  private renderStrips<T extends Float32Array | Uint8Array>(
    width: number,
    height: number,
    m: SkyMode,
    options: { type: THREE.TextureDataType; colorSpace?: THREE.ColorSpace },
    pixels: T,
    onStrip: (y: number, rows: number, pixels: T) => void,
  ) {
    const rows = Math.min(STRIP_ROWS, height);
    const rt = new THREE.WebGLRenderTarget(width, rows, { ...options, depthBuffer: false });
    const rect = this.bakeMat.uniforms.uUvRect.value as THREE.Vector4;
    try {
      for (let y = 0; y < height; y += rows) {
        const n = Math.min(rows, height - y);
        // La cible fait `rows` lignes : la dernière bande, plus courte, en occupe le bas.
        rect.set(0, y / height, 1, rows / height);
        this.render(rt, m);
        this.renderer.readRenderTargetPixels(rt, 0, 0, width, n, pixels);
        onStrip(y, n, pixels);
      }
    } finally {
      rect.set(0, 0, 1, 1);
      rt.dispose();
    }
  }

  /** Panorama HDR équirectangulaire (.hdr), étoiles comprises. */
  exportHdr(width: number): Blob {
    const height = width / 2;
    const writer = new HdrWriter(width, height);
    const mode: SkyMode = { mode: 1, face: -1, pixelAngle: (2 * Math.PI) / width, exposure: 1 };
    this.renderStrips(width, height, mode, { type: THREE.FloatType }, new Float32Array(width * STRIP_ROWS * 4), (y, rows, strip) => {
      // Les lignes WebGL vont du bas vers le haut.
      writer.writeRows(height - y - rows, rows, strip, true);
    });
    return new Blob([writer.bytes as BlobPart], { type: 'image/vnd.radiance' });
  }

  /** Image tonemappée (panorama si face = -1, sinon une face de cubemap carrée). */
  exportCanvas(width: number, height: number, face: number, exposure: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(width, height);
    const row = width * 4;
    // Avec des pixels carrés, la taille angulaire vaut 2π/largeur (panorama) ou ~(π/2)/côté (cube).
    const pixelAngle = face < 0 ? (2 * Math.PI) / width : Math.PI / 2 / width;
    const mode: SkyMode = { mode: 2, face, pixelAngle, exposure };
    const options = { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace };
    this.renderStrips(width, height, mode, options, new Uint8Array(width * STRIP_ROWS * 4), (y, rows, strip) => {
      for (let r = 0; r < rows; r++) img.data.set(strip.subarray(r * row, (r + 1) * row), (height - 1 - (y + r)) * row);
    });
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  dispose() {
    this.diffuse?.dispose();
    this.bakeMat.dispose();
    this.material.dispose();
    this.geometry.dispose();
  }
}
