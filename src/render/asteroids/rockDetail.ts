import * as THREE from 'three';
import noiseSrc from '../glsl/noise.glsl?raw';

/** Uniformes de répétition du décor, partagés par tous les rochers et la poussière. */
export function createWrapUniforms() {
  return {
    /** Position de la caméra (repère du champ) : chaque rocher est ramené à sa copie la plus proche. */
    uWrapCenter: { value: new THREE.Vector3() },
    uWrapSize: { value: new THREE.Vector3(1, 1, 1) },
    uWrapMask: { value: new THREE.Vector3(1, 1, 1) },
    /** Décalage de dérive de tout le champ. */
    uWrapDrift: { value: new THREE.Vector3() },
  };
}
export type WrapUniforms = ReturnType<typeof createWrapUniforms>;

const WRAP_HEADER = /* glsl */ `
uniform vec3 uWrapCenter, uWrapSize, uWrapMask, uWrapDrift;
// Ramène un point à sa copie la plus proche de la caméra ; renvoie aussi un facteur
// qui rétrécit les rochers près du bord du bloc (pas d'apparition brutale).
vec3 wrapPoint(vec3 p, out float fade) {
  vec3 rel = p + uWrapDrift - uWrapCenter;
  rel -= uWrapSize * floor(rel / uWrapSize + 0.5) * uWrapMask;
  vec3 e = abs(rel) / (0.5 * uWrapSize) * uWrapMask;
  fade = 1.0 - smoothstep(0.72, 1.0, max(max(e.x, e.y), e.z));
  return uWrapCenter + rel;
}
`;

/** Répétition dans le shader d'un matériau de rocher instancié. */
function patchRockVertex(shader: THREE.WebGLProgramParametersWithUniforms, wrap: WrapUniforms) {
  Object.assign(shader.uniforms, wrap);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${WRAP_HEADER}\nvarying vec3 vRockPos;\nattribute float cover;\nvarying float vCover;`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockPos = position;\nvCover = cover;')
    .replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  // (« im » est déjà pris par three.js pour les instances.)
  mat4 wrapIm = instanceMatrix;
  float fade;
  wrapIm[3].xyz = wrapPoint(wrapIm[3].xyz, fade);
  wrapIm[0].xyz *= fade; wrapIm[1].xyz *= fade; wrapIm[2].xyz *= fade;
  mvPosition = wrapIm * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,
    );
}

/**
 * Relief fin des rochers calculé au rendu : un bruit 3D dans le repère propre du rocher perturbe
 * la normale (bump sans tangentes, comme le bumpMap de three.js). Effet d'affichage seulement.
 */
function patchRockFragment(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vRockPos;
${noiseSrc}
// Chaque octave apporte autant de pente que la précédente : une octave plus fine que le pixel donne
// des pentes au hasard d'un pixel à l'autre (points brillants qui scintillent sur le métal). On ne
// garde que les octaves d'au moins six pixels de long (\`lod\` : nombre d'octaves, fondu sur la dernière).
// Sur le métal, seuil doublé (revue visuelle du 2026-11-09) : la pente prise par carré de 2×2 pixels (dFdx)
// y dessinait un damier de reflets ; doublé partout, la roche perdait son grain.
float rockFbm(vec3 p, float lod) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  for (int i = 0; i < 5; i++) {
    float w = clamp(lod - float(i), 0.0, 1.0);
    norm += amp;
    if (w > 0.0) sum += amp * w * snoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 4.1);
    amp *= 0.5;
  }
  return sum / norm;
}
float rockRidged(vec3 p, float lod) {
  float sum = 0.0, amp = 0.5, norm = 0.0, prev = 1.0;
  for (int i = 0; i < 3; i++) {
    float w = clamp(lod - float(i), 0.0, 1.0);
    norm += amp;
    if (w > 0.0) {
      float n = pow(1.0 - abs(snoise(p)), 2.2);
      sum += amp * w * n * prev;
      prev = clamp(n * 1.5, 0.0, 1.0);
    }
    p = p * 2.1 + vec3(5.3, 1.3, 7.7);
    amp *= 0.5;
  }
  return sum / norm;
}
// Grain de la roche + petites cuvettes ; \`px\` : taille d'un pixel sur le rocher.
float rockHeight(vec3 p, float px) {
  float lodF = log2(1.0 / (42.0 * px)) + 1.0;
  float lodR = log2(1.0 / (18.0 * px)) + 1.0;
  return rockFbm(p * 7.0, lodF) * 0.6 + rockRidged(p * 3.0 + 11.0, lodR) * 0.4;
}
vec3 rockPerturb(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surfPos));
  vec3 vSigmaY = normalize(dFdy(surfPos));
  vec3 vN = surfNorm;
  vec3 R1 = cross(vSigmaY, vN);
  vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surfNorm - vGrad);
}`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
{
  // Pente du relief par unité de longueur du rocher (indépendante de la distance à la caméra).
  vec2 step = vec2(length(dFdx(vRockPos)), length(dFdy(vRockPos)));
  float metalCoat = clamp(vCover, 0.0, 1.0) * uCoatSurface.y;
  float h = rockHeight(vRockPos, max(max(step.x, step.y), 1e-5) * (1.0 + metalCoat));
  vec2 slope = vec2(dFdx(h), dFdy(h)) / max(step, vec2(1e-5));
  // Au loin, le grain devient plus fin que le pixel : on l'estompe pour éviter le scintillement.
  float fade = 1.0 - smoothstep(0.02, 0.08, max(step.x, step.y));
  normal = rockPerturb(-vViewPosition, normal, slope * 0.025 * fade, faceDirection);
}`,
    );
}

/**
 * Dépôt de glace ou de métal (attribut `cover` des rochers) : rugosité et métallicité passent de
 * celles de la roche à celles du dépôt, sommet par sommet.
 */
function patchCoatFragment(shader: THREE.WebGLProgramParametersWithUniforms, material: THREE.MeshStandardMaterial) {
  const { rock, coat } = material.userData as { rock: { roughness: number; metalness: number }; coat: { roughness: number; metalness: number } };
  shader.uniforms.uRockSurface = { value: new THREE.Vector2(rock.roughness, rock.metalness) };
  shader.uniforms.uCoatSurface = { value: new THREE.Vector2(coat.roughness, coat.metalness) };
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vCover;\nuniform vec2 uRockSurface, uCoatSurface;')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(uRockSurface.x, uCoatSurface.x, clamp(vCover, 0.0, 1.0));')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(uRockSurface.y, uCoatSurface.y, clamp(vCover, 0.0, 1.0));')
    // Anticrénelage du reflet : là où la normale (relief fin compris, ajouté juste avant) change plus
    // vite que le pixel, la rugosité augmente d'autant. Sans cela, le métal peu rugueux scintille en
    // points blancs isolés (reflets du soleil sur des pentes plus petites qu'un pixel).
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
{
  vec3 dnx = dFdx(normal);
  vec3 dny = dFdy(normal);
  float kernel = min(0.5 * (dot(dnx, dnx) + dot(dny, dny)), 0.18);
  float a = roughnessFactor * roughnessFactor;
  roughnessFactor = sqrt(sqrt(a * a + kernel));
}`,
    );
}

/** Matériau de rocher pour l'affichage : répétition autour de la caméra, dépôts et, au besoin, relief fin. */
export function patchRockMaterial(material: THREE.MeshStandardMaterial, wrap: WrapUniforms, surfaceDetail: boolean) {
  material.onBeforeCompile = (shader) => {
    patchRockVertex(shader, wrap);
    patchCoatFragment(shader, material);
    if (surfaceDetail) patchRockFragment(shader);
  };
  material.customProgramCacheKey = () => `rock-${surfaceDetail}`;
}

/** Poussière : même répétition, et taille des grains plafonnée de près. */
export function patchDustMaterial(material: THREE.PointsMaterial, wrap: WrapUniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, wrap);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WRAP_HEADER}`)
      .replace('#include <begin_vertex>', 'float wrapFade;\nvec3 transformed = wrapPoint(position, wrapFade);')
      .replace('gl_PointSize = size;', 'gl_PointSize = size * wrapFade;')
      .replace('#include <logdepthbuf_vertex>', 'gl_PointSize = min(gl_PointSize, 6.0);\n#include <logdepthbuf_vertex>');
  };
  material.customProgramCacheKey = () => 'dust-wrap';
}
