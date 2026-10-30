import * as THREE from 'three';

/** Nombre maximal de ceintures d'anneaux. */
const MAX_RINGS = 4;

/**
 * Ombre des anneaux sur la planète, calculée par rayon vers le soleil : elle suit la densité réelle
 * des anneaux (les ombres portées de three.js seraient tout ou rien). Une ceinture par rangée de la
 * texture `uRingMap` (rangée i au centre de la bande [i/n, (i+1)/n]).
 */
export function createRingShadowUniforms() {
  return {
    uRingMap: { value: null as THREE.Texture | null },
    uRingCount: { value: 0 },
    uRingCenter: { value: new THREE.Vector3() },
    uRingNormals: { value: Array.from({ length: MAX_RINGS }, () => new THREE.Vector3(0, 1, 0)) },
    uRingInner: { value: new Array(MAX_RINGS).fill(1.3) },
    uRingOuter: { value: new Array(MAX_RINGS).fill(2.3) },
    uRingSunDir: { value: new THREE.Vector3(1, 0, 0) },
    // Villes : direction du soleil (monde), texture et intensité des lumières de nuit.
    uCityMap: { value: null as THREE.Texture | null },
    uCityIntensity: { value: 0 },
  };
}
export type RingShadowUniforms = ReturnType<typeof createRingShadowUniforms>;

/**
 * Anneaux en GLSL (repère du monde) : uniformes et transmission d'un rayon à travers les ceintures.
 * Partagé par les matériaux de la planète (ombre) et par l'atmosphère (ombre et anneaux devant elle).
 */
export const RING_GLSL = /* glsl */ `
uniform sampler2D uRingMap;
uniform int uRingCount;
uniform vec3 uRingCenter, uRingSunDir;
uniform vec3 uRingNormals[${MAX_RINGS}];
uniform float uRingInner[${MAX_RINGS}];
uniform float uRingOuter[${MAX_RINGS}];
// Part de lumière qui traverse les anneaux entre p et p + dir * tMax (dir unitaire).
// shadow : part de l'opacité qui bloque (0,92 pour une ombre : les anneaux ne bloquent jamais tout).
float ringTransmit(vec3 p, vec3 dir, float tMax, float shadow) {
  float light = 1.0;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    if (i >= uRingCount) break;
    float denom = dot(dir, uRingNormals[i]);
    if (abs(denom) < 1e-4) continue;
    float t = dot(uRingCenter - p, uRingNormals[i]) / denom;
    if (t <= 0.0 || t > tMax) continue;
    float r = length(p + dir * t - uRingCenter);
    float u = (r - uRingInner[i]) / (uRingOuter[i] - uRingInner[i]);
    if (u < 0.0 || u > 1.0) continue;
    // Niveau explicite : on est dans une branche, les dérivées implicites y sont indéfinies.
    float v = (float(i) + 0.5) / float(uRingCount);
    light *= 1.0 - textureLod(uRingMap, vec2(u, v), 0.0).a * shadow;
  }
  return light;
}
`;

const FRAGMENT_HEADER = /* glsl */ `
varying vec3 vRingWorld;
varying vec3 vCityNormal;
varying vec2 vCityUv;
${RING_GLSL}
uniform sampler2D uCityMap;
uniform float uCityIntensity;
float ringShadow() {
  return ringTransmit(vRingWorld, uRingSunDir, 1e9, 0.92);
}
`;

/**
 * Ombre des anneaux (et, si `cities`, lumières des villes sur la face de nuit) dans un matériau
 * standard. Les villes ne s'allument que là où le soleil est couché.
 */
export function addRingShadow(material: THREE.Material, uniforms: RingShadowUniforms, cities = false) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRingWorld;\nvarying vec3 vCityNormal;\nvarying vec2 vCityUv;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvCityNormal = normalize(mat3(modelMatrix) * objectNormal);\nvCityUv = uv;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRingWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    let fragment = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT_HEADER)
      .replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= ringShadow();',
        ),
      );
    if (cities) {
      fragment = fragment.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uCityIntensity > 0.0) {
          // Nuit : le soleil est sous l'horizon local (transition douce au crépuscule).
          float night = 1.0 - smoothstep(-0.12, 0.08, dot(normalize(vCityNormal), uRingSunDir));
          // Coordonnée propre : vMapUv n'existe que si le matériau a déjà une texture.
          vec4 city = texture2D(uCityMap, vCityUv);
          totalEmissiveRadiance += city.rgb * city.a * uCityIntensity * night;
        }`,
      );
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `ring-shadow-${cities}`;
}
