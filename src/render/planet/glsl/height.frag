// Passe 1 : hauteur (R) et humidité (G) en flottant, pour une planète tellurique.
precision highp float;
#include <noise>

in vec2 vUv;
out vec4 outColor;

uniform vec3 uSeed;
uniform float uScale;
uniform int uDetail;
uniform float uWarp;
uniform float uMountains;
uniform float uRidges;
uniform float uCraters;
uniform float uCraterSize;
uniform float uLandNorth;   // -1 : terres au sud, 1 : au nord
uniform float uLandEquator; // -1 : terres vers les pôles, 1 : ceinture équatoriale

void main() {
  vec3 dir = dirFromUv(vUv);
  vec3 p = dir * uScale + uSeed;

  vec3 q = p + uWarp * 0.6 * vec3(
    fbm(p + vec3(0.0, 3.1, 7.4), 4),
    fbm(p + vec3(5.2, 1.3, 2.8), 4),
    fbm(p + vec3(9.1, 6.7, 0.5), 4));

  float continents = fbm(q, uDetail);
  // Les montagnes poussent sur les terres émergées, pas au fond des océans.
  float landMask = smoothstep(-0.05, 0.35, continents);
  float mountains = ridged(q * 2.2 + 11.0, uDetail, uRidges);
  float h = continents * 0.75 + uMountains * landMask * (mountains - 0.25) * 0.9;

  // Répartition des terres par latitude : décalage du niveau de la mer selon la latitude (canal B).
  // Il déplace les côtes sans toucher à l'altitude (sinon les terres déplacées seraient enneigées).
  float lat = dir.y + fbm(dir * 2.5 + uSeed + 17.0, 3) * 0.15;
  float coast = 0.6 * uLandNorth * lat + 0.45 * uLandEquator * (1.0 - 2.0 * abs(lat));

  // Cratères : relief, et signal gardé dans le canal A pour les couleurs (fond sombre, rebord clair).
  float crater = 0.0;
  if (uCraters > 0.0) {
    vec3 cp = dir * (6.0 / uCraterSize) + uSeed * 0.37;
    float c = craterField(cp) * 0.7 + craterField(cp * 2.7 + 3.0) * 0.4 + craterField(cp * 7.0 + 9.0) * 0.25;
    crater = uCraters * c;
    h += crater;
  }

  float moisture = fbm(dir * 2.0 + uSeed * 1.7 + 40.0, 5);
  outColor = vec4(h, moisture, coast, crater);
}
