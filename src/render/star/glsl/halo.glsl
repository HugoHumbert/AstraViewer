// Panneaux toujours face à la caméra, centrés sur l'étoile :
// la couronne (avec jets et protubérances) et le halo de l'objectif.
// Les coordonnées p sont en rayons stellaires dans le plan de vue.

//#vertex
varying vec2 vP;
uniform float uExtent; // demi-taille du panneau, en rayons
void main() {
  vP = position.xy * uExtent;
  vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float scale = length(modelMatrix[0].xyz); // rayon de l'étoile dans le monde
  gl_Position = projectionMatrix * (center + vec4(vP * scale, 0.0, 0.0));
}

//#fragment
#include <noise>
varying vec2 vP;
uniform int uKind;          // 0 = couronne, 1 = halo de l'objectif
uniform float uExtent;
uniform float uTime;
uniform vec3 uSeed;
uniform vec3 uColor;
uniform float uBrightness;
uniform float uCorona, uCoronaSize, uStreamers, uProminences;
uniform float uGlow;

const float PI = 3.14159265359;

vec3 corona(float r, float a) {
  float h = max(r - 1.0, 0.0);
  float k = 3.0 / max(uCoronaSize - 1.0, 0.1);
  float base = exp(-h * k) * 0.6 + exp(-h * k * 4.0) * 0.8;
  // Jets : bruit étiré radialement, qui évolue lentement.
  vec3 q = vec3(cos(a) * 2.5, sin(a) * 2.5, h * 0.35 - uTime * 0.02) + uSeed;
  float s = fbm(q, 5) * 0.5 + 0.5;
  float rays = pow(abs(snoise(vec3(cos(a) * 9.0, sin(a) * 9.0, h * 0.15 + uSeed.x))), 3.0);
  float c = base * (1.0 + uStreamers * (2.0 * s - 0.6 + 1.5 * rays));
  vec3 col = mix(uColor, vec3(1.0), 0.45) * c * uCorona * 0.12;

  // Protubérances : arcs de plasma rougeâtres au ras du limbe, seulement par endroits.
  if (uProminences > 0.0 && h < 0.35) {
    float where = smoothstep(0.1, 0.45, fbm(vec3(cos(a), sin(a), 0.0) * 2.0 + uSeed * 2.0, 3) * 0.5 + 0.5 - (1.0 - uProminences) * 0.35);
    // Arcs larges et peu nombreux, étirés vers l'extérieur ; couleur de l'hydrogène (H-alpha).
    float flame = fbm(vec3(cos(a) * 6.0, sin(a) * 6.0, h * 7.0 - uTime * 0.15) + uSeed, 5) * 0.5 + 0.5;
    float p = smoothstep(0.58, 0.8, flame) * exp(-h * 9.0) * where;
    col += mix(vec3(1.0, 0.28, 0.2), uColor, 0.15) * p * uProminences * 0.45;
  }
  return col * uBrightness;
}

// Halo de l'objectif. Aigrettes et traînée anamorphique retirées (2026-11-07) : pas jolies pour Hugo.
vec3 lens(float r) {
  vec3 col = uColor * uGlow * (0.08 * exp(-(r - 1.0) * 1.5) + 0.025 / (r * r));
  return col * uBrightness;
}

void main() {
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  vec3 col = uKind == 0 ? corona(r, a) : lens(r);
  col *= 1.0 - smoothstep(uExtent * 0.75, uExtent, r); // fondu au bord du panneau
  gl_FragColor = vec4(col, 1.0);
}
