import * as THREE from 'three';

/**
 * Ombre des anneaux sur la planète, calculée par rayon vers le soleil : elle suit la
 * densité réelle des anneaux (les ombres portées de three.js seraient tout ou rien).
 */
export function createRingShadowUniforms() {
  return {
    uRingMap: { value: null as THREE.Texture | null },
    uRingEnabled: { value: 0 },
    uRingCenter: { value: new THREE.Vector3() },
    uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
    uRingInner: { value: 1.3 },
    uRingOuter: { value: 2.3 },
    uRingSunDir: { value: new THREE.Vector3(1, 0, 0) },
  };
}
export type RingShadowUniforms = ReturnType<typeof createRingShadowUniforms>;

const FRAGMENT_HEADER = /* glsl */ `
varying vec3 vRingWorld;
uniform sampler2D uRingMap;
uniform float uRingEnabled;
uniform vec3 uRingCenter, uRingNormal, uRingSunDir;
uniform float uRingInner, uRingOuter;
float ringShadow() {
  if (uRingEnabled < 0.5) return 1.0;
  float denom = dot(uRingSunDir, uRingNormal);
  if (abs(denom) < 1e-4) return 1.0;
  float t = dot(uRingCenter - vRingWorld, uRingNormal) / denom;
  if (t <= 0.0) return 1.0;
  float r = length(vRingWorld + uRingSunDir * t - uRingCenter);
  float u = (r - uRingInner) / (uRingOuter - uRingInner);
  if (u < 0.0 || u > 1.0) return 1.0;
  // Niveau explicite : on est dans une branche, les dérivées implicites y sont indéfinies.
  return 1.0 - textureLod(uRingMap, vec2(u, 0.5), 0.0).a * 0.92;
}
`;

export function addRingShadow(material: THREE.Material, uniforms: RingShadowUniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRingWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRingWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT_HEADER)
      .replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= ringShadow();',
        ),
      );
  };
}
