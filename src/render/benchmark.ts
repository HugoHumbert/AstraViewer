import * as THREE from 'three';
import noiseSrc from './glsl/noise.glsl?raw';

// Mesure rapide de la puissance du GPU, quand le navigateur masque le nom de la carte graphique.
// Charge typique de l'outil (bruit fBm) sur une petite cible, répétée dans un budget de temps.

const FRAGMENT = /* glsl */ `
precision highp float;
${noiseSrc}
in vec2 vUv;
out vec4 outColor;
uniform float uSeed;
void main() {
  vec3 p = vec3(vUv * 8.0, uSeed);
  float n = 0.0;
  for (int i = 0; i < 4; i++) n += fbm(p + float(i) * 3.1 + n, 8);
  outColor = vec4(vec3(n), 1.0);
}
`;

const VERTEX = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/**
 * Renvoie le temps GPU moyen d'une passe, en millisecondes (512 × 512 pixels, 32 octaves de bruit).
 * Durée totale bornée (~150 ms) même sur une machine très lente.
 */
export function benchmarkGpu(renderer: THREE.WebGLRenderer, budgetMs = 120): number {
  const gl = renderer.getContext();
  const rt = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false });
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uSeed: { value: 0 } } });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const camera = new THREE.Camera();
  const pixel = new Uint8Array(4);
  const prev = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(rt);
    // Compilation et premier rendu hors mesure.
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, pixel);
    let passes = 0;
    const t0 = performance.now();
    let elapsed = 0;
    while (passes < 200 && elapsed < budgetMs) {
      mat.uniforms.uSeed.value = passes * 0.37;
      renderer.render(scene, camera);
      passes++;
      // Lire un pixel force l'attente de la fin du travail GPU.
      if (passes % 4 === 0 || passes === 1) {
        renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, pixel);
        elapsed = performance.now() - t0;
      }
    }
    gl.finish();
    renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, pixel);
    return (performance.now() - t0) / passes;
  } finally {
    renderer.setRenderTarget(prev);
    rt.dispose();
    mat.dispose();
    quad.geometry.dispose();
  }
}
