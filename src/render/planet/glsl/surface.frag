// Passe 2 : textures finales, une sortie par appel (uOutput).
// 0 = couleur, 1 = normales (espace tangent), 2 = rugosité (canal G, convention glTF),
// 3 = émission, 4 = nuages (RGBA).
precision highp float;
#include <noise>

in vec2 vUv;
out vec4 outColor;

uniform int uOutput;
uniform int uKind; // 0 = tellurique, 1 = gazeuse
uniform sampler2D uHeight;
uniform vec2 uTexel;
uniform vec3 uSeed;

uniform float uSea;
uniform vec3 uDeep, uShallow;
uniform vec3 uLowland, uDry, uHighland, uRock, uSnow;
uniform float uMoisture, uSnowLine;
uniform float uCaps;
uniform vec3 uIce;
uniform float uLava;
uniform vec3 uLavaColor;

uniform float uBands, uTurbulence, uContrast;
uniform int uStorms;
uniform vec3 uGas1, uGas2, uGas3, uStormColor;

uniform float uCloudCoverage, uCloudScale, uCloudSwirl, uCloudOpacity;
uniform vec3 uCloudColor;

const float PI = 3.14159265359;

// ---------------------------------------------------------------- tellurique

struct Surface { vec3 albedo; float rough; float lava; };

float landT(float h) { return clamp((h - uSea) / max(0.08, 0.62 - uSea), 0.0, 1.0); }

float lavaMask(vec3 dir, float h) {
  if (uLava <= 0.0) return 0.0;
  float n = abs(fbm(dir * 4.0 + uSeed + 20.0, 6));
  float crack = 1.0 - smoothstep(0.0, 0.006 + 0.035 * uLava, n);
  float low = 1.0 - landT(h);
  // Les fissures sont sur les terres émergées, jamais sous l'océan.
  float m = h < uSea ? 0.0 : crack * smoothstep(0.45, 1.0, low + uLava * 0.35);
  // Avec beaucoup de lave, les bassins se remplissent d'une mer de lave à croûte sombre.
  if (h < uSea) {
    float crust = smoothstep(-0.1, 0.4, fbm(dir * 18.0 + uSeed, 5));
    m = max(m, smoothstep(0.75, 1.0, uLava) * (1.0 - 0.75 * crust));
  }
  return clamp(m * smoothstep(0.0, 0.15, uLava), 0.0, 1.0);
}

Surface terrestrial(vec3 dir, vec2 hm) {
  float h = hm.x;
  Surface s;
  if (h < uSea) {
    float depth = clamp((uSea - h) / 0.3, 0.0, 1.0);
    s.albedo = mix(uShallow, uDeep, pow(depth, 0.5));
    s.rough = 0.16;
  } else {
    float t = landT(h);
    float wet = smoothstep(-0.35, 0.35, hm.y + (uMoisture - 0.5) * 2.2);
    vec3 low = mix(uDry, uLowland, wet);
    vec3 c = mix(low, uHighland, smoothstep(0.12, 0.5, t));
    c = mix(c, uRock, smoothstep(0.4, 0.8, t));
    float jag = fbm(dir * 30.0 + uSeed, 4) * 0.06;
    c = mix(c, uSnow, smoothstep(uSnowLine, uSnowLine + 0.06, t + jag));
    // Légère variation de teinte pour casser l'uniformité.
    c *= 0.9 + 0.2 * (fbm(dir * 12.0 + uSeed * 2.0, 4) * 0.5 + 0.5);
    s.albedo = c;
    s.rough = 0.85;
  }

  if (uCaps > 0.0) {
    float edge = 1.0 - uCaps;
    float lat = abs(dir.y) + fbm(dir * 6.0 + uSeed, 5) * 0.07;
    float ice = uCaps >= 0.999 ? 1.0 : smoothstep(edge - 0.015, edge + 0.015, lat);
    s.albedo = mix(s.albedo, uIce, ice);
    s.rough = mix(s.rough, 0.45, ice);
  }

  s.lava = lavaMask(dir, h);
  s.albedo = mix(s.albedo, s.albedo * 0.18, s.lava);
  s.rough = mix(s.rough, 0.6, s.lava);
  return s;
}

vec3 terrainNormal(vec3 dir) {
  // Différences centrées sur la hauteur ; l'océan est plat.
  float hE = max(texture(uHeight, vUv + vec2(uTexel.x, 0.0)).r, uSea);
  float hW = max(texture(uHeight, vUv - vec2(uTexel.x, 0.0)).r, uSea);
  float hN = max(texture(uHeight, vUv + vec2(0.0, uTexel.y)).r, uSea);
  float hS = max(texture(uHeight, vUv - vec2(0.0, uTexel.y)).r, uSea);
  float coslat = max(sqrt(1.0 - dir.y * dir.y), 0.05);
  float east = (hE - hW) / (2.0 * uTexel.x * 2.0 * PI * coslat);
  float north = (hN - hS) / (2.0 * uTexel.y * PI);
  const float amplitude = 0.06; // relief exagéré, ajusté ensuite par normalScale
  vec3 n = normalize(vec3(-east * amplitude, -north * amplitude, 1.0));
  return n * 0.5 + 0.5;
}

// ---------------------------------------------------------------- gazeuse

vec3 rotateAround(vec3 v, vec3 axis, float a) {
  return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a));
}

vec3 gasGiant(vec3 dir) {
  vec3 d = dir;
  float stormMask = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uStorms) break;
    vec3 r = hash33(uSeed + float(i) * 13.7);
    float lon = r.x * 2.0 * PI;
    float lat = (r.y - 0.5) * 1.6;
    vec3 c = vec3(-cos(lon) * cos(lat), sin(lat), sin(lon) * cos(lat));
    float radius = 0.06 + 0.12 * r.z * (i == 0 ? 1.6 : 1.0);
    // Ovale étiré en longitude.
    vec3 off = d - c;
    off.y *= 1.8;
    float dist = length(off) / radius;
    if (dist < 1.6) {
      float swirl = (1.0 - smoothstep(0.0, 1.6, dist)) * 4.0;
      d = normalize(rotateAround(d, c, swirl));
      stormMask = max(stormMask, 1.0 - smoothstep(0.55, 1.0, dist));
    }
  }

  vec3 p = d * 2.0 + uSeed;
  // Turbulence : déformation de la latitude, plus forte à petite échelle, étirée en longitude.
  vec3 q = p + uTurbulence * 0.35 * vec3(fbm(p * vec3(1.0, 4.0, 1.0), 5), 0.0, fbm(p * vec3(1.0, 4.0, 1.0) + 9.0, 5));
  float y = d.y;
  y += uTurbulence * 0.05 * fbm(vec3(q.x * 2.0, q.y * 8.0, q.z * 2.0), 6);
  y += uTurbulence * 0.012 * fbm(vec3(q.x * 9.0, q.y * 40.0, q.z * 9.0) + 5.0, 5);

  // Bandes de largeurs irrégulières : la phase dérive lentement avec la latitude.
  float phase = y * uBands * PI * 0.5 + 1.8 * snoise(vec3(y * uBands * 0.15, uSeed.xy));
  float b1 = 0.5 + 0.5 * sin(phase);
  float b2 = 0.5 + 0.5 * sin(y * uBands * PI * 0.37 + 2.0 * snoise(vec3(y * 3.0, uSeed.yz)));
  vec3 col = mix(uGas1, uGas2, mix(0.3, b1, uContrast));
  col = mix(col, uGas3, smoothstep(0.55, 1.0, b2) * uContrast * 0.75);
  // Fines stries le long des bandes.
  float streak = fbm(vec3(q.x * 1.5, y * 70.0, q.z * 1.5), 5);
  col *= 0.9 + 0.18 * streak;
  col = mix(col, uStormColor, stormMask * 0.85);
  // Pôles légèrement plus sombres et plus neutres.
  col = mix(col, uGas3 * 0.7, smoothstep(0.75, 1.0, abs(d.y)) * 0.5);
  return col;
}

// ---------------------------------------------------------------- nuages

vec4 clouds(vec3 dir) {
  if (uCloudCoverage <= 0.0) return vec4(uCloudColor, 0.0);
  // Cisaillement par latitude (courants-jets) puis torsion pour les cyclones.
  float shear = sin(dir.y * 3.0) * 0.2 * uCloudSwirl;
  vec3 d = rotateAround(dir, vec3(0.0, 1.0, 0.0), shear);
  // Légèrement étirés en longitude, comme les systèmes nuageux réels.
  vec3 p = vec3(d.x, d.y * 1.4, d.z) * uCloudScale + uSeed * 0.73 + 100.0;
  vec3 q = p + uCloudSwirl * 0.7 * vec3(fbm(p + 1.3, 5), fbm(p + 7.1, 5), fbm(p + 3.9, 5));
  float n = fbm(q, 6);
  // Détail fin qui érode les bords et donne du relief.
  float detail = fbm(q * 4.0 + 20.0, 5);
  n += detail * 0.22;
  float thr = mix(0.5, -0.55, uCloudCoverage);
  float c = smoothstep(thr, thr + 0.18, n);
  c *= 0.75 + 0.25 * (detail * 0.5 + 0.5);
  return vec4(uCloudColor, clamp(c * uCloudOpacity, 0.0, 1.0));
}

// ----------------------------------------------------------------

void main() {
  vec3 dir = dirFromUv(vUv);
  if (uOutput == 4) { outColor = clouds(dir); return; }

  if (uKind == 1) {
    if (uOutput == 0) outColor = vec4(gasGiant(dir), 1.0);
    else if (uOutput == 1) outColor = vec4(0.5, 0.5, 1.0, 1.0);
    else if (uOutput == 2) outColor = vec4(1.0, 0.75, 0.0, 1.0);
    else outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec2 hm = texture(uHeight, vUv).rg;
  if (uOutput == 1) { outColor = vec4(terrainNormal(dir), 1.0); return; }
  Surface s = terrestrial(dir, hm);
  if (uOutput == 0) outColor = vec4(s.albedo, 1.0);
  else if (uOutput == 2) outColor = vec4(1.0, s.rough, 0.0, 1.0);
  else outColor = vec4(uLavaColor * s.lava, 1.0);
}
