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
uniform float uErosion;
uniform float uCaps, uCapsBalance; // calottes polaires (même tracé que iceAmount dans surface.frag)
uniform float uErosionOctaves; // selon la résolution : les ravines plus fines que trois texels sont omises
uniform float uCraters;
uniform float uCraterSize;
uniform float uLandNorth;   // -1 : terres au sud, 1 : au nord
uniform float uLandEquator; // -1 : terres vers les pôles, 1 : ceinture équatoriale

// Tectonique des plaques (`tectonicPlates` dans shared/tectonics.ts).
const int MAX_PLATES = 20;
uniform float uTectonics;              // 0 : continents libres, 1 : relief des plaques
uniform int uPlateCount;
uniform vec4 uPlates[MAX_PLATES];      // centre (xyz), croûte continentale (w = 1) ou océanique (0)
uniform vec3 uPlateSpin[MAX_PLATES];   // vecteur rotation : vitesse en p = spin × p

float bump(float x, float center, float width) {
  float t = (x - center) / width;
  return exp(-t * t);
}

/**
 * Relief d'une frontière entre la plaque `i1` (celle du point) et une voisine `j`, à la distance `d` de la
 * frontière. Chaque relief est une fonction de la distance **signée** `s` (positive du côté d'une plaque
 * choisie de la même façon des deux côtés) : les deux plaques calculent le même profil et se rejoignent
 * sans marche à la frontière (avant, cordillère d'un côté et fosse de l'autre : une falaise nette).
 */
float boundaryRelief(int i1, int j, float d, vec3 dir, float ridge, float relief, float spread, float mountains) {
  vec4 p1 = uPlates[i1], p2 = uPlates[j];
  bool cont1 = p1.w > 0.5, cont2 = p2.w > 0.5;
  vec3 n = p2.xyz - p1.xyz;
  n = normalize(n - dot(n, dir) * dir);
  // Vitesse de rapprochement : la même vue des deux plaques (n et les rotations s'échangent).
  float conv = clamp(dot(cross(uPlateSpin[i1], dir) - cross(uPlateSpin[j], dir), n), -1.0, 1.0);
  // Racine : même une collision lente dresse une vraie chaîne.
  float force = sqrt(abs(conv));
  float h = 0.0;
  if (conv > 0.0) {
    if (cont1 && cont2) {
      // Collision de deux continents : grande chaîne centrée sur la frontière.
      h += force * relief * bump(d, 0.0, 0.07 * spread) * mix(0.25 + 0.6 * ridge, 0.02 + 1.1 * ridge, mountains);
    } else if (cont1 != cont2) {
      // Continent contre océan : s > 0 côté continent (cordillère), s < 0 côté océan (fosse).
      float s = cont1 ? d : -d;
      h += force * relief * bump(s, 0.035 * spread, 0.03 * spread) * mix(0.2 + 0.55 * ridge, 0.02 + 1.0 * ridge, mountains);
      h -= force * 0.25 * bump(s, -0.012, 0.014);
    } else {
      // Deux océans : arc d'îles sur la plaque d'indice le plus grand (s > 0), fosse devant.
      float s = i1 > j ? d : -d;
      float islands = smoothstep(0.1, 0.7, snoise(dir * 45.0 + uSeed * 0.7));
      h += force * bump(s, 0.05, 0.02) * (0.15 + 0.35 * islands) * relief;
      h -= force * 0.25 * bump(s, -0.008, 0.014);
    }
  } else {
    float div = -conv;
    if (cont1 && cont2) {
      // Rift : la mer s'ouvre sur une largeur qui croît avec l'écartement ; une dorsale court au milieu.
      // Il s'efface quand l'écartement tend vers 0 (sinon, marche là où la frontière passe à la collision).
      float width = 0.02 + 0.1 * div;
      h -= (0.2 + 0.35 * div) * smoothstep(0.0, 0.15, div) * (1.0 - smoothstep(width * 0.4, width, d));
      h += 0.06 * div * bump(d, 0.0, 0.01);
    } else {
      h += 0.12 * div * bump(d, 0.0, 0.014);
    }
  }
  return h;
}

/**
 * Relief façonné par les plaques. Chaque point appartient à la plaque du centre le plus proche (frontières
 * irrégulières par un bruit sur la direction) ; `d` = distance à la frontière. Aux frontières
 * (`boundaryRelief`) :
 * - collision de deux continents : grande chaîne (Himalaya) ;
 * - continent contre océan : cordillère côtière (Andes) côté continent, fosse côté océan ;
 * - deux océans : arc d'îles volcaniques (Japon) d'un côté, fosse de l'autre ;
 * - écartement de deux continents : rift qui s'ouvre en mer étroite, aux côtes qui se répondent ;
 * - écartement côté océan : dorsale sous-marine.
 * Près des jonctions de trois plaques, les reliefs des deux frontières se mêlent (sinon, saut là où la
 * deuxième plaque la plus proche change). Le bruit des continents garde le détail des côtes ; quelques vieux
 * massifs usés restent à l'intérieur.
 */
float tectonicHeight(vec3 dir, vec3 q, float mountains) {
  // Frontières irrégulières à deux échelles : grandes sinuosités et découpe plus fine.
  vec3 wd = normalize(dir + 0.32 * vec3(
    fbm(dir * 2.2 + uSeed + 31.0, 4),
    fbm(dir * 2.2 + uSeed + 57.0, 4),
    fbm(dir * 2.2 + uSeed + 83.0, 4)));
  float a1 = 10.0, a2 = 10.0, a3 = 10.0;
  int i1 = 0, i2 = 0, i3 = 0;
  for (int i = 0; i < MAX_PLATES; i++) {
    if (i >= uPlateCount) break;
    float a = acos(clamp(dot(wd, uPlates[i].xyz), -1.0, 1.0));
    if (a < a1) { a3 = a2; i3 = i2; a2 = a1; i2 = i1; a1 = a; i1 = i; }
    else if (a < a2) { a3 = a2; i3 = i2; a2 = a; i2 = i; }
    else if (a < a3) { a3 = a; i3 = i; }
  }
  float d = 0.5 * (a2 - a1);
  // Poids de la troisième plaque : égal à celui de la deuxième là où elles sont à la même distance (aucun
  // saut quand elles échangent leur rang), nul loin des jonctions.
  float w3 = 0.5 - 0.5 * smoothstep(0.0, 0.05, a3 - a2);
  vec4 p1 = uPlates[i1];
  float other = mix(uPlates[i2].w, uPlates[i3].w, w3);

  // Croûte : continentale haute, océanique basse ; le mélange près de la frontière en adoucit le tracé.
  float crust = mix(0.5 * (p1.w + other), p1.w, smoothstep(0.0, 0.04, d));
  // Un continent ne couvre pas toute sa plaque (mers intérieures, marges passives), et une plaque
  // océanique porte parfois un fragment de continent.
  crust = clamp(crust + 0.6 * fbm(dir * 2.2 + uSeed * 1.3 + 5.0, 4), 0.0, 1.0);
  float detail = fbm(q, uDetail);
  float h = (crust - 0.5) * 0.32 + detail * 0.42;
  float ridge = ridged(q * 2.2 + 11.0, uDetail, uRidges);
  // Hauteur des chaînes : monte vite vers le haut du curseur (à fond : chaînes hautes et larges).
  float relief = 0.4 + 1.2 * mountains + 2.4 * mountains * mountains * mountains;
  float spread = 1.0 + 1.8 * mountains * mountains;
  // Vieux massifs usés à l'intérieur des continents, nombreux quand le curseur est à fond.
  h += crust * (ridge - 0.25) * (0.05 + 0.1 * mountains + 0.5 * mountains * mountains * mountains);

  // Frontière avec la deuxième plaque, mêlée près des jonctions à celle avec la troisième.
  h += (1.0 - w3) * boundaryRelief(i1, i2, d, dir, ridge, relief, spread, mountains);
  if (w3 > 0.0) h += w3 * boundaryRelief(i1, i3, 0.5 * (a3 - a1), dir, ridge, relief, spread, mountains);
  return h;
}

// Relief avant érosion ; `detail` : nombre d'octaves (moins pour la pente générale, voir `main`).
float terrainHeight(vec3 dir, int detail) {
  vec3 p = dir * uScale + uSeed;
  vec3 q = p + uWarp * 0.6 * vec3(
    fbm(p + vec3(0.0, 3.1, 7.4), 4),
    fbm(p + vec3(5.2, 1.3, 2.8), 4),
    fbm(p + vec3(9.1, 6.7, 0.5), 4));

  float continents = fbm(q, detail);
  // Les montagnes poussent sur les terres émergées, pas au fond des océans.
  float landMask = smoothstep(-0.05, 0.35, continents);
  float mountains = ridged(q * 2.2 + 11.0, detail, uRidges);
  float h = continents * 0.75 + uMountains * landMask * (mountains - 0.25) * 0.9;
  if (uTectonics > 0.0) h = mix(h, tectonicHeight(dir, q, uMountains), uTectonics);
  return h;
}

// Bruit de Gabor-Voronoï : ondes parallèles à `t` mêlées sur une grille 3D. Renvoie la valeur et son
// gradient (les ondes varient le long de `t` : leurs crêtes lui sont perpendiculaires).
vec4 gullies(vec3 p, vec3 t) {
  vec3 ip = floor(p), fp = fract(p);
  vec4 sum = vec4(0.0);
  float wt = 0.0;
  for (int i = -1; i <= 1; i++)
  for (int j = -1; j <= 1; j++)
  for (int k = -1; k <= 1; k++) {
    vec3 o = vec3(float(i), float(j), float(k));
    vec3 pp = fp - o - hash33(ip + o) * 0.5;
    float w = exp(-2.0 * dot(pp, pp));
    float phase = 6.28318530718 * dot(pp, t);
    sum += w * vec4(cos(phase), -sin(phase) * 6.28318530718 * t);
    wt += w;
  }
  return sum / wt;
}

/**
 * Érosion (à la manière des « erosion filters » des jeux, sans simuler l'eau) : des ravines suivent la
 * pente générale, de haut en bas ; chaque octave plus fine suit la pente déjà creusée par les précédentes,
 * d'où des vallées ramifiées en arbre et des éperons de part et d'autre des crêtes. Forte sur les pentes
 * (montagnes), nulle sur les plaines. `grad` : pente générale (hauteur par radian, dans le plan tangent).
 */
// Part de calotte polaire, au bord élargi : même tracé que `iceAmount` (surface.frag).
float capAmount(vec3 dir) {
  if (uCaps <= 0.0) return 0.0;
  float capN = max(uCaps * (1.0 + uCapsBalance), 0.0);
  float capS = max(uCaps * (1.0 - uCapsBalance), 0.0);
  float n = fbm(dir * 6.0 + uSeed, 5) * 0.07;
  float north = capN > 0.0 ? smoothstep(1.0 - capN - 0.04, 1.0 - capN + 0.02, dir.y + n) : 0.0;
  float south = capS > 0.0 ? smoothstep(1.0 - capS - 0.04, 1.0 - capS + 0.02, -dir.y + n) : 0.0;
  return max(north, south);
}

float erosion(vec3 dir, vec3 grad) {
  float slope = length(grad);
  // Presque rien sous les calottes : la glace adoucit le relief en dômes (les ravines y faisaient mauvais effet).
  float strength = uErosion * smoothstep(0.2, 3.0, slope) * (1.0 - 0.9 * capAmount(dir));
  if (strength <= 0.0) return 0.0;
  const float SCALE = 40.0;  // grandes vallées espacées d'environ 0,025 radian
  vec3 p = dir * SCALE + uSeed * 0.37;
  // Profondeur proportionnelle à la pente : une vallée entaille un versant raide bien plus qu'une colline.
  float amp = min(0.012 * slope, 0.6), freq = 1.0, h = 0.0;
  vec3 g = grad;
  for (int i = 0; i < 5; i++) {
    float w = clamp(uErosionOctaves - float(i), 0.0, 1.0);
    if (w <= 0.0) break;
    vec3 tg = g - dot(g, dir) * dir;
    // Ondes le long de la courbe de niveau : leurs creux descendent la pente.
    vec3 t = normalize(cross(dir, tg) + 1e-6 * dir.zxy);
    vec4 e = gullies(p * freq, t);
    h += w * amp * e.x;
    // Pente réelle après cette octave : la suivante s'y oriente (ramification).
    g += 0.5 * w * strength * amp * SCALE * freq * e.yzw;
    amp *= 0.45;
    freq *= 2.0;
  }
  return strength * h;
}

void main() {
  vec3 dir = dirFromUv(vUv);
  float h = terrainHeight(dir, uDetail);
  if (uErosion > 0.0) {
    // Pente générale : relief grossier (quatre octaves) en trois points voisins.
    vec3 t1 = normalize(cross(dir, abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 t2 = cross(dir, t1);
    const float E = 0.004;
    float h0 = terrainHeight(dir, 4);
    vec3 grad = ((terrainHeight(normalize(dir + E * t1), 4) - h0) * t1 + (terrainHeight(normalize(dir + E * t2), 4) - h0) * t2) / E;
    h += erosion(dir, grad);
  }

  // Répartition des terres par latitude : décalage du niveau de la mer selon la latitude (canal B).
  // Il déplace les côtes sans toucher à l'altitude (sinon les terres déplacées seraient enneigées).
  float lat = dir.y + fbm(dir * 2.5 + uSeed + 17.0, 3) * 0.15;
  float coast = 0.6 * uLandNorth * lat + 0.45 * uLandEquator * (1.0 - 2.0 * abs(lat));

  // Cratères : relief, et signal gardé dans le canal A pour les couleurs (fond sombre, rebord clair).
  float crater = 0.0;
  if (uCraters > 0.0) {
    vec3 cp = dir * (6.0 / uCraterSize) + uSeed * 0.37;
    float c = craterField(cp) * 0.7 + craterField(cp * 2.7 + 3.0) * 0.4 + craterField(cp * 7.0 + 9.0) * 0.25;
    // Pas sous les calottes : la glace recouvre les cratères (relief et couleurs).
    crater = uCraters * c * (1.0 - capAmount(dir));
    h += crater;
  }

  float moisture = fbm(dir * 2.0 + uSeed * 1.7 + 40.0, 5);
  outColor = vec4(h, moisture, coast, crater);
}
