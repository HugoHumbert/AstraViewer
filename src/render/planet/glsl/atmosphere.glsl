// Diffusion simple (Rayleigh + Mie) dans une coquille sphérique, calculée par rayon.
// La teinte de l'atmosphère sert de coefficient de diffusion : le ciel vu de l'espace
// prend cette couleur, et la lumière transmise (couchers de soleil) la teinte complémentaire.
// Anneaux (RING_GLSL, ajouté devant ce fichier) : leur ombre tombe sur l'atmosphère, et la part de
// l'atmosphère située derrière un anneau est atténuée par lui. Les anneaux sont donc dessinés avant
// l'atmosphère : un anneau derrière la planète reste ainsi sous le halo, qui est devant lui.

//#vertex
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}

//#fragment
varying vec3 vWorld;
uniform vec3 uCenter;
uniform float uRadius;     // rayon de la planète (monde)
uniform float uAtmRadius;  // rayon externe de l'atmosphère (monde)
uniform vec3 uSunDir;
uniform vec3 uBeta;        // coefficients Rayleigh, par unité de rayon planétaire
uniform float uMie;
uniform float uSunIntensity;
uniform vec3 uSunColor;    // couleur de la lumière (étoile qui éclaire), linéaire

const float PI = 3.14159265359;
const int VIEW_STEPS = 16;
const int LIGHT_STEPS = 6;

vec2 raySphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

void main() {
  // Tout est calculé en unités de rayon planétaire, centré sur la planète.
  vec3 ro = (cameraPosition - uCenter) / uRadius;
  vec3 rd = normalize(vWorld - cameraPosition);
  float atm = uAtmRadius / uRadius;
  float scaleH = (atm - 1.0) * 0.25;

  vec2 tA = raySphere(ro, rd, atm);
  if (tA.x > tA.y) discard;
  vec2 tP = raySphere(ro, rd, 1.0);
  float t0 = max(tA.x, 0.0);
  float t1 = tA.y;
  if (tP.x < tP.y && tP.x > 0.0) t1 = min(t1, tP.x);
  if (t1 <= t0) discard;

  float ds = (t1 - t0) / float(VIEW_STEPS);
  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  float odView = 0.0;
  vec3 betaM = vec3(uMie);

  for (int i = 0; i < VIEW_STEPS; i++) {
    vec3 p = ro + rd * (t0 + (float(i) + 0.5) * ds);
    float hgt = length(p) - 1.0;
    float dens = exp(-hgt / scaleH) * ds;
    odView += dens;

    // Ombre de la planète (occulteur sphérique), adoucie près du terminateur.
    float along = dot(p, uSunDir);
    float axisDist = length(p - uSunDir * along);
    float lit = along > 0.0 ? 1.0 : smoothstep(0.97, 1.03, axisDist);
    if (lit <= 0.0) continue;
    float tS = t0 + (float(i) + 0.5) * ds;
    // Ombre des anneaux, et anneaux entre la caméra et ce point (repère du monde).
    lit *= ringTransmit(uCenter + p * uRadius, uSunDir, 1e9, 0.92) * ringTransmit(cameraPosition, rd, tS * uRadius, 1.0);
    if (lit <= 0.0) continue;

    float tl = max(raySphere(p, uSunDir, atm).y, 0.0);
    float dl = tl / float(LIGHT_STEPS);
    float odLight = 0.0;
    for (int j = 0; j < LIGHT_STEPS; j++) {
      vec3 q = p + uSunDir * ((float(j) + 0.5) * dl);
      odLight += exp(-(length(q) - 1.0) / scaleH) * dl;
    }
    vec3 tau = (uBeta + betaM * 1.1) * (odView + odLight);
    vec3 att = exp(-tau) * lit;
    sumR += dens * att;
    sumM += dens * att;
  }

  float mu = dot(rd, uSunDir);
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  const float g = 0.78;
  float phaseM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));

  vec3 col = uSunIntensity * uSunColor * (sumR * uBeta * phaseR + sumM * betaM * phaseM);
  gl_FragColor = vec4(col, 1.0);
}
