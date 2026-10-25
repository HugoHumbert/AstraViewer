// Précalcul du ciel. uMode : 0 = fond diffus seul (aperçu), 1 = HDR complet,
// 2 = image tonemappée (sRGB par la cible). uFace : -1 = équirectangulaire, 0..5 = face de cubemap.
precision highp float;
#include <noise>
#include <sky>

in vec2 vUv;
out vec4 outColor;

uniform int uMode;
uniform int uFace;
uniform float uPixelAngle;
uniform float uExposure;

// Même courbe que ACESFilmicToneMapping de three.js.
vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFilmic(vec3 color) {
  const mat3 ACESInputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 ACESOutputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color *= uExposure / 0.6;
  color = ACESOutputMat * RRTAndODTFit(ACESInputMat * color);
  return clamp(color, 0.0, 1.0);
}

// Convention des cubemaps OpenGL / three.js : y de l'image vers le bas.
// La ligne 0 de la cible est le bas de l'image (relecture retournée), d'où 1 - 2v.
vec3 cubeDir(int face, vec2 uv) {
  float x = uv.x * 2.0 - 1.0;
  float y = 1.0 - uv.y * 2.0;
  if (face == 0) return normalize(vec3(1.0, -y, -x));
  if (face == 1) return normalize(vec3(-1.0, -y, x));
  if (face == 2) return normalize(vec3(x, 1.0, y));
  if (face == 3) return normalize(vec3(x, -1.0, -y));
  if (face == 4) return normalize(vec3(x, -y, 1.0));
  return normalize(vec3(-x, -y, -1.0));
}

void main() {
  vec3 dir = uFace < 0 ? dirFromUv(vUv) : cubeDir(uFace, vUv);
  vec4 d = skyDiffuse(dir);
  if (uMode == 0) { outColor = d; return; }
  vec3 col = d.rgb + stars(dir, uPixelAngle) * d.a;
  outColor = vec4(uMode == 2 ? acesFilmic(col) : col, 1.0);
}
