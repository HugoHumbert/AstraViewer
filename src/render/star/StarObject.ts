import * as THREE from 'three';
import { blackbody, eruptionLoops, type StarParams } from '../../../shared/star.ts';
import { eruptionGeometry, eruptionKey, eruptionMaterial, MAX_FEET } from './eruptions.ts';
import { seedVector } from '../planet/bake.ts';
import noiseSrc from '../glsl/noise.glsl?raw';
import starSrc from './glsl/star.glsl?raw';
import haloSrc from './glsl/halo.glsl?raw';

const expand = (src: string) => src.replace('#include <noise>', noiseSrc).replace('#include <star>', starSrc);
const [haloVertex, haloFragment] = haloSrc.split('//#fragment');

/** Facteur entre la luminosité réglée et l'émission HDR de la photosphère. */
const EMISSION = 0.9;

const SURFACE_VERTEX = /* glsl */ `
varying vec3 vDir;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vDir = normalize(position);
  vNormalV = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const SURFACE_FRAGMENT = /* glsl */ `
#include <noise>
#include <star>
varying vec3 vDir;
varying vec3 vNormalV;
varying vec3 vViewPos;
uniform float uTime, uBrightness, uLimb;
void main() {
  // Assombrissement centre-bord : le bord du disque est plus sombre et plus rouge.
  float mu = clamp(dot(normalize(vNormalV), normalize(-vViewPos)), 0.0, 1.0);
  float limb = 1.0 - uLimb * (1.0 - pow(mu, 0.6));
  vec3 redden = mix(vec3(1.0), vec3(1.0, 0.62, 0.38), uLimb * pow(1.0 - mu, 2.0));
  vec3 col = starSurface(normalize(vDir), uTime) * limb * redden * uBrightness * ${EMISSION.toFixed(1)};
  gl_FragColor = vec4(col, 1.0);
}
`;

const BAKE_VERTEX = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const BAKE_FRAGMENT = /* glsl */ `
precision highp float;
#include <noise>
#include <star>
in vec2 vUv;
out vec4 outColor;
void main() { outColor = vec4(clamp(starSurface(dirFromUv(vUv), 0.0), 0.0, 1.0), 1.0); }
`;

/**
 * Couleur de la photosphère : corps noir à la température donnée. Une couleur choisie saturée la
 * remplace (en gardant la luminance) ; le blanc laisse la couleur physique.
 */
export function starColor(p: StarParams): THREE.Color {
  const [r, g, b] = blackbody(p.temperature);
  const physical = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  const tint = new THREE.Color(p.look.tint);
  const hi = Math.max(tint.r, tint.g, tint.b);
  const chroma = hi - Math.min(tint.r, tint.g, tint.b);
  if (hi <= 0 || chroma <= 0) return physical;
  const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const pure = tint.clone().multiplyScalar(1 / hi);
  const tinted = pure.multiplyScalar(lum(physical) / Math.max(lum(pure), 0.05));
  return physical.lerp(tinted, Math.min(1, chroma * 1.2));
}

/** Étoile : photosphère animée, couronne et effets de lentille. Rayon 1 en unités de scène. */
export class StarObject extends THREE.Group {
  private uniforms: Record<string, THREE.IUniform>;
  private surface: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private corona: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private lens: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  /** Arcs d'éruption (géométrie refaite seulement quand `eruptionKey` change). */
  readonly eruptions: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private eruptionKey = '';
  private time = 0;
  params!: StarParams;

  constructor(private renderer: THREE.WebGLRenderer) {
    super();
    // Uniformes partagés par la surface, les panneaux et le précalcul.
    const u: Record<string, THREE.IUniform> = {
      uSeed: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color() },
      uGranulation: { value: 0 }, uCellSize: { value: 1 }, uSpots: { value: 0 }, uTurbulence: { value: 0 },
      uTime: { value: 0 }, uBrightness: { value: 1 }, uLimb: { value: 0.6 },
      uCorona: { value: 1 }, uCoronaSize: { value: 2.5 }, uStreamers: { value: 0 }, uProminences: { value: 0 },
      uGlow: { value: 0 }, uSpikes: { value: 0 }, uStreak: { value: 0 },
      uFeet: { value: Array.from({ length: MAX_FEET }, () => new THREE.Vector3()) }, uFeetCount: { value: 0 },
      uFlash: { value: 0 }, uFlashSize: { value: 0.03 },
      uEruptColor: { value: new THREE.Color() }, uEruptIntensity: { value: 1 },
    };
    this.uniforms = u;

    this.surface = new THREE.Mesh(
      new THREE.SphereGeometry(1, 192, 96),
      new THREE.ShaderMaterial({ vertexShader: SURFACE_VERTEX, fragmentShader: expand(SURFACE_FRAGMENT), uniforms: u }),
    );
    this.add(this.surface);

    // Arcs d'éruption : enfants de la photosphère, ils tournent avec elle.
    this.eruptions = new THREE.Mesh(new THREE.BufferGeometry(), eruptionMaterial(u));
    this.eruptions.renderOrder = 0.5;
    this.surface.add(this.eruptions);

    const halo = (kind: number, extent: number, order: number) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({
          vertexShader: haloVertex,
          fragmentShader: expand(haloFragment),
          uniforms: { ...u, uKind: { value: kind }, uExtent: { value: extent } },
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
        }),
      );
      m.frustumCulled = false;
      m.renderOrder = order;
      this.add(m);
      return m;
    };
    this.corona = halo(0, 6, 1);
    this.lens = halo(1, 30, 2);
  }

  update(p: StarParams) {
    this.params = p;
    const u = this.uniforms;
    u.uSeed.value.copy(seedVector(p.seed));
    u.uColor.value.copy(starColor(p));
    u.uGranulation.value = p.surface.granulation;
    u.uCellSize.value = p.surface.cellSize;
    u.uSpots.value = p.surface.spots;
    u.uTurbulence.value = p.surface.turbulence;
    u.uBrightness.value = p.look.brightness;
    u.uLimb.value = p.look.limbDarkening;
    u.uCorona.value = p.corona.intensity;
    u.uCoronaSize.value = p.corona.size;
    u.uStreamers.value = p.corona.streamers;
    u.uProminences.value = p.corona.prominences;
    u.uGlow.value = p.flare.glow;
    u.uSpikes.value = p.flare.spikes;
    u.uStreak.value = p.flare.streak;
    this.updateEruptions(p);
    this.corona.material.uniforms.uExtent.value = Math.max(p.corona.size * 1.3, 1.6);
    this.corona.visible = p.corona.intensity > 0 || p.corona.prominences > 0;
    this.lens.visible = p.flare.glow > 0 || p.flare.spikes > 0 || p.flare.streak > 0;
  }

  private updateEruptions(p: StarParams) {
    const e = p.eruptions;
    const u = this.uniforms;
    u.uEruptColor.value.set(e.color);
    u.uEruptIntensity.value = e.intensity;
    u.uFlash.value = e.flash;
    u.uFlashSize.value = 0.012 + 0.012 * e.thickness + 0.04 * e.span;
    const key = eruptionKey(p.seed, e);
    if (key === this.eruptionKey) return;
    this.eruptionKey = key;
    const loops = eruptionLoops(p);
    loops.forEach((l, i) => {
      u.uFeet.value[2 * i].set(...l.a);
      u.uFeet.value[2 * i + 1].set(...l.b);
    });
    u.uFeetCount.value = Math.min(MAX_FEET, loops.length * 2);
    this.eruptions.geometry.dispose();
    this.eruptions.geometry = eruptionGeometry(loops, e.thickness, p.seed) ?? new THREE.BufferGeometry();
    this.eruptions.visible = loops.length > 0;
  }

  /** Rayon englobant pour cadrer la caméra. */
  get extent(): number {
    if (!this.params) return 2.5;
    const arcs = this.params.eruptions.count > 0 ? 1 + this.params.eruptions.height * 1.4 : 0;
    return Math.max(1.5, this.params.corona.size, arcs);
  }

  tick(dt: number) {
    if (!this.params) return;
    this.time += dt * this.params.surface.speed;
    this.uniforms.uTime.value = this.time;
    this.surface.rotation.y += dt * 0.01 * this.params.surface.speed;
  }

  /** Texture équirectangulaire de la photosphère (sans assombrissement du bord), pour l'export. */
  bakeSurface(width: number): HTMLCanvasElement {
    const height = width / 2;
    const rt = new THREE.WebGLRenderTarget(width, height, { colorSpace: THREE.SRGBColorSpace, depthBuffer: false });
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: BAKE_VERTEX, fragmentShader: expand(BAKE_FRAGMENT), uniforms: this.uniforms });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    const scene = new THREE.Scene().add(quad);
    const prev = this.renderer.getRenderTarget();
    const px = new Uint8Array(width * height * 4);
    try {
      this.renderer.setRenderTarget(rt);
      this.renderer.render(scene, new THREE.Camera());
      this.renderer.readRenderTargetPixels(rt, 0, 0, width, height, px);
    } finally {
      this.renderer.setRenderTarget(prev);
      rt.dispose();
      mat.dispose();
      quad.geometry.dispose();
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(width, height);
    const row = width * 4;
    for (let y = 0; y < height; y++) img.data.set(px.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  /** Intensité d'émission à appliquer à la texture exportée. */
  get emissionStrength(): number {
    return this.params.look.brightness * EMISSION;
  }
}
