import * as THREE from 'three';
import noiseSrc from '../glsl/noise.glsl?raw';

/**
 * Relief fin des rochers calculé au rendu : un bruit 3D dans le repère propre du rocher perturbe
 * la normale (bump sans tangentes, comme le bumpMap de three.js). Grain identique quel que soit
 * le niveau de détail de la géométrie. Effet d'affichage seulement : l'export garde la géométrie.
 */
export function addRockDetail(material: THREE.MeshStandardMaterial, strength = 1) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRockBump = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vRockPos;
uniform float uRockBump;
${noiseSrc}
float rockHeight(vec3 p) {
  // Grain de la roche + petites cuvettes.
  return fbm(p * 7.0, 5) * 0.6 + ridged(p * 3.0 + 11.0, 3, 0.4) * 0.4;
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
  float h = rockHeight(vRockPos);
  vec2 step = vec2(length(dFdx(vRockPos)), length(dFdy(vRockPos)));
  vec2 slope = vec2(dFdx(h), dFdy(h)) / max(step, vec2(1e-5));
  // Au loin, le grain devient plus fin que le pixel : on l'estompe pour éviter le scintillement.
  float fade = 1.0 - smoothstep(0.02, 0.08, max(step.x, step.y));
  normal = rockPerturb(-vViewPosition, normal, slope * 0.025 * uRockBump * fade, faceDirection);
}`,
      );
  };
  material.customProgramCacheKey = () => 'rock-detail';
}
