import * as THREE from 'three';
import { whiteBalance, type PhotoSettings } from '../../../shared/photo.ts';

/**
 * Rendu de l'objectif et du capteur, sur l'image HDR (avant le tone mapping) : aberration chromatique
 * (rouge et bleu décalés vers les bords), balance des blancs, vignetage (loi en cos⁴ de l'angle de champ)
 * et grain (bruit d'un pixel de l'image finale, plus fort dans les tons moyens, léger dans les noirs).
 */
export const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBalance: { value: new THREE.Vector3(1, 1, 1) },
    uVignette: { value: 0 },
    uAberration: { value: 0 },
    uGrain: { value: 0 },
    uSeed: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    /** Pixels de rendu par pixel de l'image finale (suréchantillonnage des captures). */
    uGrainScale: { value: 1 },
    uTanHalf: { value: new THREE.Vector2(0.3, 0.3) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 uBalance;
    uniform float uVignette, uAberration, uGrain, uSeed, uGrainScale;
    uniform vec2 uResolution, uTanHalf;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 d = vUv - 0.5;
      vec3 c;
      if (uAberration > 0.0) {
        vec2 o = d * uAberration * 0.012;
        c = vec3(texture2D(tDiffuse, vUv - o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + o).b);
      } else c = texture2D(tDiffuse, vUv).rgb;
      c *= uBalance;
      // Vignetage naturel d'un objectif : éclairement en cos⁴ de l'angle au centre de l'image, accentué.
      vec2 t = d * 2.0 * uTanHalf;
      float cos2 = 1.0 / (1.0 + dot(t, t));
      c *= mix(1.0, cos2 * cos2, uVignette) * mix(1.0, smoothstep(1.25, 0.25, length(d * 2.0)), uVignette * 0.5);
      if (uGrain > 0.0) {
        vec2 px = floor(vUv * uResolution / uGrainScale);
        float n = hash(px + uSeed) + hash(px * 1.7 + uSeed + 3.1) - 1.0;
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = max(c + n * uGrain * (0.35 * c / (1.0 + lum) + 0.006), 0.0);
      }
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/** Le rendu de l'objectif est-il neutre (passe inutile) ? */
export function lensIsNeutral(s: PhotoSettings) {
  return s.vignette === 0 && s.aberration === 0 && s.grain === 0 && Math.abs(s.temperature - 6500) < 50;
}

/** Recopie les réglages dans les uniformes de la passe. */
export function applyLens(uniforms: typeof LensShader.uniforms, s: PhotoSettings, camera: THREE.PerspectiveCamera) {
  uniforms.uBalance.value.set(...whiteBalance(s.temperature));
  uniforms.uVignette.value = s.vignette;
  uniforms.uAberration.value = s.aberration;
  uniforms.uGrain.value = s.grain;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  uniforms.uTanHalf.value.set(tan * camera.aspect, tan);
}
