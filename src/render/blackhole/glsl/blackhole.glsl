// Trou noir de Schwarzschild par lancer de rayons courbés.
// Unités : rayon de Schwarzschild (Rs) = 1, trou noir à l'origine du repère local, disque dans le plan y = 0.
// Le ciel est évalué dans la direction finale du rayon : étoiles toujours calculées ici (nettes à la
// résolution de l'écran), fond diffus calculé aussi (qualité haute) ou lu dans une cubemap capturée.

//#vertex
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}

//#fragment
#include <noise>
#include <sky>
uniform float uPixelAngle;
varying vec3 vWorld;

uniform samplerCube uSky;
uniform sampler2D uBlackbody;   // couleur du corps noir, 1000 K → 40000 K
uniform mat4 uWorldToLocal;
uniform mat4 uLocalToWorld;
uniform float uTime;
uniform vec3 uDiskSeed;

uniform float uLensing;
uniform bool uDisk;
uniform float uInner, uOuter, uTemp, uBrightness, uOpacity, uTurbulence, uSpeed;
// Relief tourmenté du disque (0 = lisse) : taille des grumeaux, étendue (1 = tout le disque), puis la
// région perturbée : angle et distance (0 = bord intérieur, 1 = bord extérieur).
uniform float uPert, uPertSize, uPertExtent, uPertAngle, uPertDistance;
uniform vec3 uTint;
uniform float uDoppler, uRedshift;
uniform bool uJets;
uniform float uJetLength, uJetWidth, uJetIntensity;
uniform vec3 uJetColor;
uniform float uMarchRadius;     // en deçà, on intègre la trajectoire ; au-delà, déviation analytique
// Objets derrière le trou noir, rendus à part (couleur et profondeur), lus dans la direction déviée.
uniform bool uBehindOn;
uniform sampler2D uBehind, uBehindDepth;
uniform mat4 uViewProj;
uniform vec3 uBehindPoint, uCamForward;

#ifndef MAX_STEPS
#define MAX_STEPS 500
#endif

// Teinte artistique : blanc = couleur physique ; une couleur saturée la remplace en gardant la luminance.
vec3 applyTint(vec3 col) {
  float hi = max(uTint.r, max(uTint.g, uTint.b));
  float chroma = hi - min(uTint.r, min(uTint.g, uTint.b));
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec3 tinted = uTint / max(hi, 1e-4) * lum / max(dot(uTint / max(hi, 1e-4), vec3(0.2126, 0.7152, 0.0722)), 0.05);
  return mix(col, tinted, clamp(chroma * 1.2, 0.0, 1.0));
}

vec3 blackbodyColor(float kelvin) {
  // Niveau explicite : appelé dans des branches divergentes, où les dérivées implicites sont indéfinies.
  return textureLod(uBlackbody, vec2(clamp((kelvin - 1000.0) / 39000.0, 0.0, 1.0), 0.5), 0.0).rgb;
}

// Déviation faible accumulée le long d'une droite d'approche minimale b, de -∞ jusqu'à l'abscisse s.
// Même loi que l'intégration (accélération 1,5 h² r / r⁵) : de -1/b à +1/b, soit 2/b en tout. Avec
// l'ancienne répartition, (1/b)(1 + s/√(s²+b²)), le total était le même mais pas sa répartition : un
// rayon qui entrait de justesse dans la sphère d'intégration n'était pas dévié comme son voisin qui la
// frôlait, d'où un cercle net dans le ciel au bord de la sphère (signalé par Hugo).
float bendTo(float s, float b) {
  float q = s * s + b * b;
  return s * (2.0 * s * s + 3.0 * b * b) / (2.0 * b * q * sqrt(q));
}

// Second ordre de la déviation totale (2/b + 15π/(16 b²)), réparti comme le premier : ~0,2° au bord de la
// sphère, où l'intégration (exacte) et le calcul analytique doivent se rejoindre.
float secondOrder(float b) {
  return 1.0 + uLensing * 1.4726216 / b;   // 15π/32
}

// Déviation faible restante pour un rayon (pos, dir) jusqu'à l'infini.
vec3 weakDeflection(vec3 pos, vec3 dir) {
  float s = dot(pos, dir);
  vec3 c = pos - dir * s;          // du trou noir vers le point d'approche minimale
  float b = length(c);
  if (b < 1e-4) return dir;
  float alpha = uLensing * (1.0 / b - bendTo(s, b)) * secondOrder(b);
  return normalize(dir - c / b * alpha);
}

vec4 diskSample(vec3 hit, vec3 rayDir) {
  float r = length(hit.xz);
  if (r < uInner || r > uOuter) return vec4(0.0);
  float edge = smoothstep(uInner, uInner * 1.08, r) * (1.0 - smoothstep(uOuter * 0.75, uOuter, r));

  // Rotation différentielle (képlérienne) : le gaz intérieur tourne plus vite.
  float phi = atan(hit.z, hit.x) + uTime * uSpeed * 3.0 * pow(r / uInner, -1.5);
  vec3 q = vec3(cos(phi) * 1.6, sin(phi) * 1.6, r * 0.9) + uDiskSeed;
  float arcs = fbm(vec3(q.xy, r * 3.5), 5) * 0.5 + 0.5;          // étiré le long de l'orbite
  float clumps = fbm(q * 2.5 + 7.0, 4) * 0.5 + 0.5;
  float dens = mix(1.0, 0.25 + 1.2 * arcs * (0.6 + 0.6 * clumps), uTurbulence);

  // Profil de température d'un disque mince (Shakura-Sunyaev), normalisé à son maximum.
  float x = r / uInner;
  float prof = pow(x, -0.75) * pow(max(1.0 - inversesqrt(x), 0.0), 0.25) / 0.4878;
  float T = uTemp * prof;

  // Doppler relativiste : vitesse orbitale v = 1/√(2(r-1)) (en c), sens direct autour de +y.
  float beta = min(inversesqrt(2.0 * max(r - 1.0, 0.05)), 0.95);
  vec3 vel = normalize(vec3(-hit.z, 0.0, hit.x)) * beta;
  float gamma = inversesqrt(1.0 - beta * beta);
  float D = 1.0 / (gamma * (1.0 - dot(vel, -rayDir)));
  float g = sqrt(max(1.0 - 1.0 / r, 0.0));                        // décalage gravitationnel
  float shift = mix(1.0, D, uDoppler) * mix(1.0, g, uRedshift);

  vec3 col = applyTint(blackbodyColor(T * shift));
  // Émission ∝ T⁴ ; le renforcement Doppler est plafonné pour garder le côté brillant lisible.
  float I = pow(prof, 4.0) * min(pow(shift, 3.0), 6.0) * uBrightness * 0.7;
  float a = clamp(dens * uOpacity * edge * (0.4 + 0.6 * min(prof * 1.3, 1.0)), 0.0, 1.0);
  return vec4(col * I * dens * edge, a);
}

// Région perturbée : tout le disque (étendue 1), sinon une tache autour de l'angle et de la distance
// choisis, d'autant plus large que l'étendue est grande. Pas de cœur uniforme ni de bord : le relief décroît
// progressivement du centre de la tache jusqu'à 1,6 fois sa largeur (cloche à pente nulle aux deux bouts ;
// une rampe sur 40 % de la largeur laissait une frontière nette, signalé par Hugo).
float bell(float d, float w) {
  float t = clamp(d / w, 0.0, 1.0);
  float b = 1.0 - t * t;
  return b * b;
}
float perturbRegion(vec2 xz, float r) {
  if (uPertExtent >= 0.999) return 1.0;
  float dphi = abs(mod(atan(xz.y, xz.x) - uPertAngle + 3.14159265, 6.2831853) - 3.14159265);
  float wa = 3.14159265 * uPertExtent;
  float wr = (uOuter - uInner) * (0.15 + 0.85 * uPertExtent);
  float dr = abs(r - mix(uInner, uOuter, uPertDistance));
  return bell(dphi, wa * 1.6) * bell(dr, wr * 1.6);
}

// Hauteur de la surface du disque (en Rs) : grumeaux et crêtes étirés le long de l'orbite, qui tournent
// avec le gaz (même rotation képlérienne que la texture du disque) et s'épaississent vers l'extérieur.
// Nulle hors du disque, hors de la région perturbée et quand les perturbations sont à 0.
float reliefScale(float r) { return uPert * (0.25 + 0.075 * r); }

// Finesse du relief : complète, ou allégée en qualité basse (`RELIEF_LITE` : petites machines, où le disque
// perturbé coûtait jusqu'à cinq fois le disque lisse) ; octaves du bruit, pas maximal près du disque.
#ifdef RELIEF_LITE
#define RELIEF_SWELL 3
#define RELIEF_CLUMPS 2
#define RELIEF_GRAIN 2
#define RELIEF_STEP 0.4
#else
#define RELIEF_SWELL 4
#define RELIEF_CLUMPS 3
#define RELIEF_GRAIN 3
#define RELIEF_STEP 0.25
#endif

// Part du relief en un point du disque (0 hors du disque ou de la région perturbée).
float reliefMask(vec2 xz, float r) {
  float m = smoothstep(uInner * 0.95, uInner * 1.2, r) * (1.0 - smoothstep(uOuter * 0.8, uOuter * 1.02, r));
  return m > 0.0 ? m * perturbRegion(xz, r) : 0.0;
}

// Coordonnées du bruit du relief : tournent avec le gaz, étirées le long de l'orbite.
vec3 reliefCoords(vec2 xz, float r) {
  float phi = atan(xz.y, xz.x) + uTime * uSpeed * 3.0 * pow(r / uInner, -1.5);
  return vec3(cos(phi) * 2.2, sin(phi) * 2.2, r * 0.7) / uPertSize + uDiskSeed * 1.7;
}

float diskHeight(vec2 xz) {
  if (uPert <= 0.0) return 0.0;
  float r = length(xz);
  float m = reliefMask(xz, r);
  if (m <= 0.0) return 0.0;
  vec3 q = reliefCoords(xz, r);
  float swell = fbm(q, RELIEF_SWELL);                                        // boursouflures allongées
  float clumps = fbm(q * vec3(1.0, 1.0, 3.0) * 2.5 + 11.0, RELIEF_CLUMPS);   // grumeaux plus fins
  return reliefScale(r) * (0.55 * swell + 0.45 * clumps) * m;
}

// Le relief se voit par la lumière : (1) vu en biais selon la pente, le gaz paraît plus épais (plus
// lumineux, plus opaque) là où la surface penche loin du regard ; (2) éclairé par le gaz intérieur, très
// chaud, il est clair sur les pentes tournées vers le trou noir et sombre dans les creux qui s'en détournent.
vec4 waveShading(vec4 d, vec3 hit, vec3 rayDir) {
  if (uPert <= 0.0 || d.a <= 0.0) return d;
  // Pente par différences centrées (d'un seul côté, le modelé changeait visiblement : essayé, retiré).
  const float e = 0.06;
  float hx = diskHeight(hit.xz + vec2(e, 0.0)) - diskHeight(hit.xz - vec2(e, 0.0));
  float hz = diskHeight(hit.xz + vec2(0.0, e)) - diskHeight(hit.xz - vec2(0.0, e));
  vec3 n = normalize(vec3(-hx / (2.0 * e), 1.0, -hz / (2.0 * e)));
  float k = clamp(sqrt(abs(rayDir.y) / max(abs(dot(n, rayDir)), 0.05)), 0.55, 1.8);
  // Normale du côté de la face vue (dessus ou dessous), puis sa part tournée vers le centre.
  vec3 nv = n * sign(-dot(n, rayDir));
  float lit = clamp(1.0 + 1.6 * dot(nv.xz, -normalize(hit.xz)) / max(nv.y, 0.25), 0.35, 1.9);
  // Grain du gaz (fin, étiré le long de l'orbite) : comme de la poussière lumineuse, pas une nappe lisse.
  float r = length(hit.xz);
  float m = reliefMask(hit.xz, r);
  vec3 q = reliefCoords(hit.xz, r);
  float grain = fbm(q * vec3(4.0, 4.0, 14.0) + 23.0, RELIEF_GRAIN) * 0.5 + 0.5;
  float g = mix(1.0, 0.25 + 1.5 * grain * grain, uPert * 0.85 * m);
  return vec4(d.rgb * k * lit * g, 1.0 - pow(1.0 - d.a, k * mix(1.0, 0.4 + 0.9 * grain, uPert * 0.6 * m)));
}

float jetDensity(vec3 p) {
  float y = abs(p.y);
  if (y > uJetLength || y < 0.5) return 0.0;
  float w = uJetWidth * (0.35 + y * 0.06);
  float rho = length(p.xz);
  float n = 0.6 + 0.8 * (fbm(vec3(p.xz * 1.5, y * 0.4 - uTime * 2.0) + uDiskSeed, 3) * 0.5 + 0.5);
  return exp(-rho * rho / (w * w)) * (1.0 - y / uJetLength) * n / (0.3 + y * 0.05);
}

void main() {
  vec3 camLocal = (uWorldToLocal * vec4(cameraPosition, 1.0)).xyz;
  vec3 dir = normalize(mat3(uWorldToLocal) * normalize(vWorld - cameraPosition));
  vec3 pos = camLocal;
  vec3 col = vec3(0.0);
  float trans = 1.0;
  // Rayon d'origine : près du bord de la sphère, le résultat de l'intégration est fondu avec la
  // déviation analytique (exacte à cette distance), pour un raccord sans couture avec les rayons dehors.
  vec3 dir0 = dir;
  float impact = length(camLocal - dir0 * dot(camLocal, dir0));

  // Avance en ligne droite jusqu'à la sphère d'intégration, si on est dehors.
  float R = uMarchRadius;
  bool inside = dot(pos, pos) < R * R;
  if (!inside) {
    float b0 = dot(pos, dir);
    float c0 = dot(pos, pos) - R * R;
    float h = b0 * b0 - c0;
    if (h > 0.0 && -b0 - sqrt(h) > 0.0) {
      float tEnter = -b0 - sqrt(h);
      // Déviation subie entre la caméra et l'entrée dans la sphère (champ faible), sinon les
      // rayons qui entrent et ceux qui passent à côté se décalent : cassure visible sur le cercle.
      vec3 entry = pos + dir * tEnter;
      if (uLensing > 0.0) {
        vec3 c = pos - dir * b0;      // point d'approche minimale (repère du trou noir)
        float b = length(c);
        if (b > 1e-4) {
          float alpha = uLensing * (bendTo(b0 + tEnter, b) - bendTo(b0, b)) * secondOrder(b);
          dir = normalize(dir - c / b * alpha);
        }
      }
      pos = entry;
      inside = true;
    }
  }

  if (inside && uLensing > 0.0) {
    vec3 L = cross(pos, dir);
    float h2 = dot(L, L);
    int hits = 0;
#ifdef DISK_RELIEF
    // Écart à la surface du disque au début du pas : celui de la fin du pas précédent (une seule
    // évaluation du relief par pas). Au-delà de sa hauteur maximale, le signe de y suffit.
    float hMax = reliefScale(uOuter) * 1.2;
    float fNext = abs(pos.y) < hMax ? pos.y - diskHeight(pos.xz) : pos.y;
#endif
    for (int i = 0; i < MAX_STEPS; i++) {
      float r2 = dot(pos, pos);
      float r = sqrt(r2);
      if (r < 1.0) { trans = 0.0; break; }                       // horizon des événements
      if (r > R * 1.01 && dot(pos, dir) > 0.0) break;               // s'échappe
      float dt = clamp(0.05 * (r - 0.85), 0.005, 0.8);
#ifdef DISK_RELIEF
      // Près d'un disque en relief : pas plus courts, pour ne pas sauter les petites bosses.
      if (abs(pos.y) < hMax) dt = min(dt, RELIEF_STEP);
#endif
      // Saute-mouton : demi-pas de vitesse, pas de position, demi-pas de vitesse.
      vec3 acc = -1.5 * uLensing * h2 * pos / (r2 * r2 * r);
      vec3 vh = dir + acc * (0.5 * dt);
      vec3 npos = pos + vh * dt;
      float nr2 = dot(npos, npos);
      vec3 ndir = vh - 1.5 * uLensing * h2 * npos / (nr2 * nr2 * sqrt(nr2)) * (0.5 * dt);

      // Traversée de la surface du disque (plane, ou en relief : hauteur `diskHeight`). Le relief, coûteux,
      // n'est évalué que près du plan : au-delà de sa hauteur maximale, le signe de y suffit. Son code n'est
      // compilé qu'avec des perturbations (`DISK_RELIEF`) : présent même inutilisé, il quadruplait le coût du
      // trou noir en rendu logiciel (branches exécutées sous masque).
#ifdef DISK_RELIEF
      bool nearDisk = min(abs(pos.y), abs(npos.y)) < hMax;
      float f0 = fNext;
      float f1 = abs(npos.y) < hMax ? npos.y - diskHeight(npos.xz) : npos.y;
      fNext = f1;
#else
      float f0 = pos.y, f1 = npos.y;
#endif
      if (uDisk && hits < 4 && f0 * f1 < 0.0) {
        vec3 hit = mix(pos, npos, f0 / (f0 - f1));
#ifdef DISK_RELIEF
        if (nearDisk) {
          // Contact affiné (dichotomie sur le segment) : sinon, en rasant le relief, escaliers et traînées.
          vec3 a = pos, b = npos;
          float fa = f0;
          for (int j = 0; j < 4; j++) {
            vec3 mid = 0.5 * (a + b);
            float fm = mid.y - diskHeight(mid.xz);
            if (fa * fm <= 0.0) b = mid; else { a = mid; fa = fm; }
          }
          hit = 0.5 * (a + b);
        }
        vec4 d = waveShading(diskSample(hit, normalize(ndir)), hit, normalize(ndir));
#else
        vec4 d = diskSample(hit, normalize(ndir));
#endif
        col += trans * d.rgb;
        trans *= 1.0 - d.a;
        hits++;
      }
      if (uJets) col += trans * uJetColor * jetDensity(npos) * uJetIntensity * dt * 0.6;
      pos = npos;
      dir = ndir;
      if (trans < 0.003) break;
    }
    dir = normalize(dir);
  } else if (inside) {
    // Sans lentille : disque et jets vus en ligne droite.
    if (uDisk && pos.y * dir.y < 0.0) {
      vec3 hit = pos - dir * (pos.y / dir.y);
      vec4 d = diskSample(hit, dir);
      col += d.rgb;
      trans *= 1.0 - d.a;
    }
  }

  vec3 sky = vec3(0.0);
  if (trans > 0.0) {
    // Point d'où repart le rayon après sa courbure : la sortie de la sphère d'intégration, ou, pour un
    // rayon qui n'y est pas entré, son point le plus proche du trou noir (là où il se courbe).
    vec3 bend = inside ? pos : pos + dir * max(-dot(pos, dir), 0.0);
    if (uLensing > 0.0) {
      dir = weakDeflection(pos, dir);
      float far = smoothstep(0.75 * R, R, impact);
      if (far > 0.0) dir = normalize(mix(dir, weakDeflection(camLocal, dir0), far));
    }
    vec3 wdir = normalize(mat3(uLocalToWorld) * dir);
#ifdef LIVE_SKY
    // Fond diffus calculé dans la direction du rayon dévié : net à tout zoom.
    vec4 d = skyDiffuse(wdir);
#else
    // Fond diffus capturé (alpha = transmission de la poussière) : doux, il supporte l'agrandissement.
    vec4 d = textureLod(uSky, wdir, 0.0);
#endif
    // Les étoiles ne sont jamais lues dans la capture : un pixel de la cubemap, agrandi à l'écran,
    // en faisait de grosses taches floues (signalé par Hugo en qualité moyenne).
    sky = d.rgb + stars(wdir, uPixelAngle) * d.a;
    if (uBehindOn) {
      // Le rayon dévié prolongé jusqu'au plan des objets de derrière : le point atteint, projeté
      // dans l'image où ils ont été rendus. Un objet opaque (profondeur écrite) y cache le ciel.
      vec3 from = (uLocalToWorld * vec4(bend, 1.0)).xyz;
      float along = dot(wdir, uCamForward);
      if (along > 0.01) {
        vec3 hitW = from + wdir * max(dot(uBehindPoint - from, uCamForward) / along, 0.0);
        vec4 clip = uViewProj * vec4(hitW, 1.0);
        vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
        if (clip.w > 0.0 && all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
          vec3 obj = textureLod(uBehind, uv, 0.0).rgb;
          float opaque = textureLod(uBehindDepth, uv, 0.0).r < 1.0 ? 1.0 : 0.0;
          sky = obj + sky * (1.0 - opaque);
        }
      }
    }
  }
  vec3 outCol = col + trans * sky;
  // Garde-fou : un NaN ou une valeur énorme serait étalé en rectangles noirs par le bloom.
  // Test sur les bits : isnan/isinf peuvent être supprimés par l'optimiseur de certains pilotes.
  bvec3 bad = equal(floatBitsToUint(outCol) & 0x7f800000u, uvec3(0x7f800000u));
  if (any(bad)) outCol = vec3(0.0);
  gl_FragColor = vec4(clamp(outCol, 0.0, 1000.0), 1.0);
}
