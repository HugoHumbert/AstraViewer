import * as THREE from 'three';
import type { SkyboxParams } from '../../../shared/skybox.ts';
import { seedVector } from '../planet/bake.ts';
import { HdrWriter } from '../../export/hdr.ts';
import noiseSrc from '../glsl/noise.glsl?raw';
import skySrc from './glsl/sky.glsl?raw';
import bakeSrc from './glsl/bake.frag?raw';

const QUAD_VERTEX = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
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
uniform float uPixelAngle;
void main() {
  vec3 dir = normalize(vDir);
  vec4 d = texture2D(uDiffuse, equirectUv(dir));
  gl_FragColor = vec4(d.rgb + stars(dir, uPixelAngle) * d.a, 1.0);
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

  constructor(private renderer: THREE.WebGLRenderer) {
    const uniforms: Record<string, THREE.IUniform> = Object.fromEntries(
      ['uSeed', 'uBackground', 'uStarDensity', 'uStarBrightness', 'uStarSize', 'uStarColors', 'uStarGlow', 'uMwIntensity',
        'uMwWidth', 'uMwCore', 'uMwDust', 'uMwNormal', 'uMwCoreDir', 'uMwColor', 'uMwCoreColor', 'uNebAmount',
        'uNebBrightness', 'uNebScale', 'uNebWisps', 'uNebTurbulence', 'uNebDust', 'uNeb1', 'uNeb2', 'uNeb3',
        'uGalaxies', 'uGalaxySize'].map((k) => [k, { value: null as unknown }]),
    );
    super(
      new THREE.SphereGeometry(500, 64, 32),
      new THREE.ShaderMaterial({
        vertexShader: LIVE_VERTEX,
        fragmentShader: expand(LIVE_FRAGMENT),
        uniforms: { ...uniforms, uDiffuse: { value: null }, uPixelAngle: { value: 0.001 } },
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
      uniforms: { ...uniforms, uMode: { value: 0 }, uFace: { value: -1 }, uPixelAngle: { value: 0.001 }, uExposure: { value: 1 } },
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

  /** Recalcule le fond diffus (largeur du panorama précalculé). */
  update(p: SkyboxParams, width: number) {
    this.params = p;
    this.setUniforms(p);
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
  }

  /** Taille angulaire d'un pixel de l'image finale : fixe la netteté des étoiles. */
  setPixelAngle(a: number) {
    this.material.uniforms.uPixelAngle.value = a;
  }

  private render(target: THREE.WebGLRenderTarget, m: SkyMode, onStrip?: (y: number, rows: number) => void) {
    const b = this.bakeMat.uniforms;
    b.uMode.value = m.mode;
    b.uFace.value = m.face;
    b.uPixelAngle.value = m.pixelAngle;
    b.uExposure.value = m.exposure;
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(target);
    if (!onStrip) this.renderer.render(this.quadScene, this.quadCamera);
    else {
      target.scissorTest = true;
      for (let y = 0; y < target.height; y += STRIP_ROWS) {
        const rows = Math.min(STRIP_ROWS, target.height - y);
        target.scissor.set(0, y, target.width, rows);
        this.renderer.setRenderTarget(target);
        this.renderer.render(this.quadScene, this.quadCamera);
        onStrip(y, rows);
      }
      target.scissorTest = false;
      target.scissor.set(0, 0, target.width, target.height);
    }
    this.renderer.setRenderTarget(prev);
  }

  /** Panorama HDR équirectangulaire (.hdr), étoiles comprises. */
  exportHdr(width: number): Blob {
    const height = width / 2;
    const rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false });
    const writer = new HdrWriter(width, height);
    const strip = new Float32Array(width * STRIP_ROWS * 4);
    try {
      this.render(rt, { mode: 1, face: -1, pixelAngle: (2 * Math.PI) / width, exposure: 1 }, (y, rows) => {
        this.renderer.readRenderTargetPixels(rt, 0, y, width, rows, strip);
        // Les lignes WebGL vont du bas vers le haut.
        writer.writeRows(height - y - rows, rows, strip, true);
      });
    } finally {
      rt.dispose();
    }
    return new Blob([writer.bytes as BlobPart], { type: 'image/vnd.radiance' });
  }

  /** Image tonemappée (panorama si face = -1, sinon une face de cubemap carrée). */
  exportCanvas(width: number, height: number, face: number, exposure: number): HTMLCanvasElement {
    const rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, depthBuffer: false });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(width, height);
    const strip = new Uint8Array(width * STRIP_ROWS * 4);
    const row = width * 4;
    // Avec des pixels carrés, la taille angulaire vaut 2π/largeur (panorama) ou ~(π/2)/côté (cube).
    const pixelAngle = face < 0 ? (2 * Math.PI) / width : Math.PI / 2 / width;
    try {
      this.render(rt, { mode: 2, face, pixelAngle, exposure }, (y, rows) => {
        this.renderer.readRenderTargetPixels(rt, 0, y, width, rows, strip);
        for (let r = 0; r < rows; r++) img.data.set(strip.subarray(r * row, (r + 1) * row), (height - 1 - (y + r)) * row);
      });
    } finally {
      rt.dispose();
    }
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
