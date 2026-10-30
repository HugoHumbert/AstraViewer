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
    // Nuages : rotation de leur couche par rapport au sol (pour lire les villes situées dessous).
    uCloudTurn: { value: 0 },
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
varying vec3 vCityDir;
${RING_GLSL}
uniform sampler2D uCityMap;
uniform float uCityIntensity;
uniform float uCloudTurn;
float ringShadow() {
  return ringTransmit(vRingWorld, uRingSunDir, 1e9, 0.92);
}
`;

/**
 * Ombre des anneaux dans un matériau standard, et selon `night` :
 * - `surface` : lumières des villes, allumées seulement là où le soleil est couché ;
 * - `clouds` : nuages de nuit, à peine éclairés par le ciel et par la lueur des villes situées dessous
 *   (sans cela, noirs sur fond noir, ils disparaissaient la nuit).
 */
export function addRingShadow(material: THREE.Material, uniforms: RingShadowUniforms, night: 'surface' | 'clouds' | null = null) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRingWorld;\nvarying vec3 vCityNormal;\nvarying vec2 vCityUv;\nvarying vec3 vCityDir;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvCityNormal = normalize(mat3(modelMatrix) * objectNormal);\nvCityUv = uv;\nvCityDir = position;')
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
    if (night === 'clouds') {
      fragment = fragment.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float night = 1.0 - smoothstep(-0.12, 0.08, dot(normalize(vCityNormal), uRingSunDir));
          // Clair de ciel : juste assez pour deviner les nuages sur la face de nuit.
          vec3 glow = vec3(0.006, 0.0075, 0.011);
          if (uCityIntensity > 0.0) {
            // Point du sol sous le nuage : la couche des nuages tourne par rapport au sol.
            vec3 d = normalize(vCityDir);
            float c = cos(uCloudTurn), s = sin(uCloudTurn);
            d = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
            vec2 uv = vec2(fract(atan(d.z, -d.x) / 6.28318530718), 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359);
            // Niveau de détail fixe : lueur diffuse (et pas de couture là où atan saute).
            vec4 city = textureLod(uCityMap, uv, 4.0);
            glow += city.rgb * city.a * uCityIntensity * 0.35;
          }
          totalEmissiveRadiance += diffuseColor.rgb * glow * night;
        }`,
      );
    }
    if (night === 'surface') {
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
  material.customProgramCacheKey = () => `ring-shadow-${night}`;
}
