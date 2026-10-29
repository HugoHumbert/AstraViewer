// Carte de la galaxie vue de dessus (plan x-z, rayon du disque = 1, carte de -1,25 à 1,25), en deux
// couches d'épaisseurs différentes (comme dans une vraie galaxie) :
// - uLayer = 0 : couche jeune et mince, RGB = étoiles jeunes des bras et nébuleuses, A = poussière ;
// - uLayer = 1 : disque épais et lisse des vieilles étoiles (et la barre), A = 0.
// Une seule couche étirait chaque petit détail sur toute l'épaisseur du disque : vu incliné, un
// nœud de nébuleuse devenait une traînée.
// Nécessite noise.glsl.

uniform vec3 uSeed;
uniform int uShape;          // 0 spirale, 1 barrée, 2 elliptique, 3 irrégulière
uniform int uLayer;
uniform float uArms, uPitch, uArmWidth, uContrast, uChaos;
uniform float uBarLen, uBarWidth, uExtent;
uniform float uNebula, uDust;
uniform vec3 uYoung, uOld, uNebColor;

const float MAP_HALF = 1.25;

vec4 galaxyMap(vec2 uv) {
  vec2 q = (uv * 2.0 - 1.0) * MAP_HALF;
  float r = length(q);
  float theta = atan(q.y, q.x);
  // Profil radial exponentiel, coupé doucement au bord du disque.
  float scale = 0.1 + 0.32 * uExtent;
  float radial = exp(-r / scale) * (1.0 - smoothstep(0.82, 1.12, r));
  float clumps = fbm(vec3(q * 9.0, 1.0) + uSeed, 4) * 0.5 + 0.5;
  float fine = fbm(vec3(q * 26.0, 4.0) + uSeed, 3) * 0.5 + 0.5;

  float arm = 0.0;
  float lane = 0.0;
  if (uShape == 3) {
    // Irrégulière : nuages d'étoiles en désordre, centre décalé.
    vec2 c = q + 0.25 * vec2(fbm(vec3(q * 1.5, 7.0) + uSeed, 3), fbm(vec3(q * 1.5, 9.0) + uSeed, 3));
    float rr = length(c * vec2(1.0, 1.5));
    radial = exp(-rr / (scale * 1.3)) * (1.0 - smoothstep(0.6, 1.0, rr));
    arm = smoothstep(0.35, 0.75, fbm(vec3(c * 3.0, 3.0) + uSeed, 4) * 0.5 + 0.5 + 0.2 * uChaos);
    lane = smoothstep(0.45, 0.8, fbm(vec3(c * 4.0, 5.0) + uSeed, 4) * 0.5 + 0.5);
  } else {
    // Spirale logarithmique : un bras passe là où N (θ - ln r / tan φ) est un multiple de 2π.
    // Bras attachés au bout de la barre (ou près du bulbe pour une spirale simple).
    float start = uShape == 1 ? uBarLen : 0.12;
    float warp = uChaos * 1.6 * fbm(vec3(q * 2.2, 2.0) + uSeed, 4);
    float a = theta - log(max(r, 0.01) / start) / uPitch + warp;
    float m = 0.5 + 0.5 * cos(uArms * a);
    float sharp = mix(9.0, 1.3, uArmWidth);
    arm = pow(m, sharp);
    // Bras déchirés : des trous le long des bras, d'autant plus que l'irrégularité est forte.
    arm *= mix(1.0, smoothstep(0.25, 0.65, clumps), uChaos);
    // Bandes de poussière sur le bord intérieur des bras.
    float ml = 0.5 + 0.5 * cos(uArms * (a + 0.55 / uArms));
    lane = pow(ml, sharp * 1.4);
    // Les bras ne commencent qu'au-delà de la barre (ou du bulbe).
    float from = smoothstep(start * 0.6, start * 1.4, r);
    arm *= from;
    lane *= from;
  }

  float k = uContrast;
  float grain = 0.75 + 0.5 * fine;
  if (uLayer == 1) {
    // Vieilles étoiles : surtout entre les bras, un peu dans les bras.
    vec3 old = uOld * radial * ((1.0 - k) + 0.3 * k * arm) * grain * 2.2;
    // Barre centrale : étoiles vieilles, allongée selon x (les bras partent de ses extrémités).
    if (uShape == 1) {
      vec2 b = vec2(q.x / uBarLen, q.y / uBarWidth);
      old += mix(uOld, vec3(1.0, 0.85, 0.6), 0.3) * exp(-dot(b, b) * 1.8) * (0.8 + 0.4 * clumps) * 1.6;
    }
    return vec4(old, 0.0);
  }
  vec3 young = uYoung * radial * k * arm * (0.35 + 1.3 * clumps) * 0.8 * grain * 2.2;
  // Régions de formation d'étoiles : nœuds roses le long des bras.
  float knots = smoothstep(0.62, 0.86, fbm(vec3(q * 18.0, 2.0) + uSeed * 1.3, 3) * 0.5 + 0.5);
  young += uNebColor * knots * arm * uNebula * sqrt(radial) * 1.8 * (1.0 - smoothstep(0.85, 1.05, r));
  float dust = uDust * pow(radial, 0.55) * (0.15 + lane) * (0.4 + 0.9 * fine) * smoothstep(0.02, 0.12, r) * 2.5;
  return vec4(young, dust);
}
