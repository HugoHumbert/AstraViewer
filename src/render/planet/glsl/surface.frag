// Passe 2 : textures finales, une sortie par appel (uOutput).
// Sortie et type sont fixés à la compilation (OUTPUT, KIND, une variante par couple, voir bake.ts) : le
// compilateur ne garde que le code utile à chaque variante, et les variantes se compilent en parallèle.
// Un seul shader pour tout mettait plus de 4 s à compiler sous Windows (Direct3D).
// 0 = couleur, 1 = normales (espace tangent), 2 = rugosité (canal G, convention glTF),
// 3 = émission, 4 = nuages (RGBA), 5 = lumières des villes (RGB couleur, A intensité).
precision highp float;
#include <noise>

in vec2 vUv;
out vec4 outColor;

const int uOutput = OUTPUT;
const int uKind = KIND; // 0 = tellurique, 1 = gazeuse
uniform sampler2D uHeight;
uniform vec2 uTexel;
uniform vec3 uSeed;

uniform float uSea;
uniform vec3 uDeep, uShallow;
uniform vec3 uLowland, uForest, uDry, uHighland, uRock, uSnow;
uniform float uMoisture, uSnowLine, uForests;
uniform vec3 uIce;
#include <caps>
#include <flake>
uniform float uLava;
uniform float uVolcanoes; // nombre de volcans (0 : aucun, 0,5 : une vingtaine vers le milieu du curseur)
uniform float uCities;
uniform vec3 uCityColor;
uniform vec3 uCityDayColor;
uniform float uCityDay;
// Essais sur les villes flottantes vues de jour (comparatif) : reflets métalliques, bords nets.
uniform vec3 uLavaColor;

uniform float uBands, uTurbulence, uContrast;
uniform vec3 uGas1, uGas2, uGas3;
// Tempêtes des géantes gazeuses.
uniform int uStorms;
uniform vec3 uStormColor;
uniform float uStormGreat, uStormSize, uStormStretch, uStormSwirl, uStormLatitude, uStormStrength;
uniform vec2 uStormGreatPos; // latitude, longitude de la grande tempête (radians)

uniform float uCloudCoverage, uCloudScale, uCloudSwirl, uCloudOpacity;
uniform vec3 uCloudColor;
uniform float uCloudEquator;  // -1 : nuages vers les pôles, 1 : à l'équateur
uniform float uCloudBands;    // organisation en bandes de latitude
uniform float uCirrus;        // voiles d'altitude (cirrus)
// Retouches peintes (PaintMask) : R villes, G forêts, B glace ; 0,5 = rien, 1 = peint, 0 = gommé.
uniform sampler2D uPaint;
uniform float uPainted;
uniform int uCyclones;
uniform float uCycloneSize, uCycloneLatitude;

const float PI = 3.14159265359;

// ---------------------------------------------------------------- tellurique

// urban : emprise des villes vue de jour (part du sol couverte), détaillée à l'affichage (ringShadow.ts).
struct Surface { vec3 albedo; float rough; float lava; float urban; };

// Niveau de la mer au texel courant : global, abaissé (terres) ou relevé (mers) par la répartition.
float gSea;
// Signal des cratères au texel courant (< 0 : fond, > 0 : rebord).
float gCrater;
// Retouche au texel courant, par couche (x villes, y forêts, z glace) : > 0 peint (présence forcée),
// < 0 gommé (absence forcée), 0 = le curseur seul décide.
vec3 gPaint;


/** Glace polaire du texel (`ice`) avec les retouches : la glace peinte s'ajoute, la gommée s'efface. */
float paintedIce(float ice) {
  return max(ice * (1.0 - max(-gPaint.z, 0.0)), max(gPaint.z, 0.0));
}

// Altitude relative des terres : comptée depuis le plus haut des deux niveaux, pour qu'une terre
// qui émerge grâce à la répartition commence en plaine, et qu'une côte déplacée reste basse.
// Sans océan, le seuil vaut -10 : l'altitude se compte alors depuis le plus bas niveau de mer
// possible (celui d'un océan de 1 %, -0,46), sinon tout le sol serait « en altitude » (roche, neige).
const float LOWEST_SEA = -0.46;
const float SNOW_SLOPE_A = 6.0, SNOW_SLOPE_B = 22.0, SNOW_SLOPE_K = 0.85;
float landT(float h) {
  float sea = max(uSea, LOWEST_SEA);
  return clamp((h - max(sea, gSea)) / max(0.08, 0.62 - sea), 0.0, 1.0);
}

// Coordonnée de texture d'une direction (inverse de dirFromUv).
vec2 uvFromDir(vec3 d) {
  return vec2(fract(atan(d.z, -d.x) / (2.0 * PI)), 1.0 - acos(clamp(d.y, -1.0, 1.0)) / PI);
}

/**
 * Retouches au texel. Bord naturel, pas la forme du pinceau : la carte est lue en un point déplacé par un bruit
 * (baies, caps : ≈ 0,03 rad, quelle que soit la taille du pinceau), puis un second bruit déplace le seuil
 * (découpe moyenne et frange fine). Lecture sans dérivées (textureLod) : appelée hors de toute branche.
 */
vec3 paintAt(vec3 dir) {
  if (uPainted <= 0.0) return vec3(0.0);
  vec3 p = dir * 11.0 + uSeed * 1.3 + 40.0;
  vec3 warp = vec3(fbm(p, 3), fbm(p + 17.0, 3), fbm(p + 31.0, 3));
  vec3 m = textureLod(uPaint, uvFromDir(normalize(dir + 0.035 * warp)), 0.0).rgb * 2.0 - 1.0;
  float rag = 0.16 * fbm(dir * 30.0 + uSeed * 1.7 + 90.0, 3) + 0.07 * snoise(dir * 110.0 + uSeed);
  return sign(m) * smoothstep(0.35, 0.65, abs(m) + rag);
}

// Sites des volcans (directions), dans leur ordre de naissance (`volcanoSites` dans bake.ts).
const int VOLCANO_SITES = 48;
uniform vec3 uVolcanoSites[VOLCANO_SITES];

/**
 * Lave. Comme les villes : les volcans naissent un à un sur les sites qui tombent sur des terres
 * émergées (un seul au début, une vingtaine vers 0,5), chacun avec son lac de lave et son champ
 * de fissures, qui s'étend ensuite. Le réseau de fissures ne gagne toute la
 * planète que dans le haut du curseur, et les bassins deviennent des mers de lave au-delà de 0,75.
 * (Avant, un seuil sur un bruit fissurait toutes les plaines dès les petites valeurs.)
 */
float lavaMask(vec3 dir, float h) {
  if (uLava <= 0.0) return 0.0;
  float n = abs(fbm(dir * 4.0 + uSeed + 20.0, 6));
  float low = 1.0 - landT(h);
  float m = 0.0;
  if (h >= gSea) {
    float sea = max(uSea, LOWEST_SEA);
    // Contours irréguliers des régions volcaniques.
    float warp = 1.0 + 0.4 * fbm(dir * 9.0 + uSeed + 70.0, 4);
    float region = 0.0;  // champ de fissures des volcans voisins (0 à 1)
    float heat = 0.0;    // cœur du volcan : les fissures s'y élargissent en lac de lave
    float near = 0.0;    // abords du cœur : fissures plus serrées (coulées concentrées)
    float born = 0.0;
    // Rang de naissance du dernier volcan à 0,5 de lave : une vingtaine avec le curseur Volcans au milieu.
    float pace = 40.0 * uVolcanoes;
    for (int i = 0; i < VOLCANO_SITES; i++) {
      if (pace <= 0.0) break;
      vec3 c = uVolcanoSites[i];
      // Le site doit être une terre émergée (test sans bruit, comme les villes).
      vec4 hc = textureLod(uHeight, uvFromDir(c), 0.0);
      if (hc.r < uSea - hc.b) continue;
      // Naissance : un volcan dès le début, puis les suivants (avec Volcans à 0,5 : cinq vers 0,1, une
      // vingtaine vers 0,5).
      float birth = 0.5 * pow(born / pace, 1.3);
      born += 1.0;
      if (uLava <= birth) continue;
      float grow = uLava - birth;
      float dist = length(dir - c) * warp;
      float r = 0.14 + 0.45 * grow;
      if (dist > r) continue;
      region = max(region, 1.0 - smoothstep(0.35, 1.0, dist / r));
      // Cœur : petit, il grandit peu (les sites sont espacés, deux cœurs ne se touchent pas).
      float rc = 0.035 + 0.04 * min(grow, 0.4);
      heat = max(heat, 1.0 - smoothstep(0.0, rc, dist));
      near = max(near, 1.0 - smoothstep(0.3 * rc, 3.5 * rc, dist));
    }
    // Même réseau de fissures que la lave des plaines : près des volcans, puis partout dans le haut du
    // curseur (plaines d'abord). Au cœur d'un volcan, les fissures s'élargissent jusqu'à ne laisser que
    // des plaques de croûte sombre, comme les mers de lave.
    // Sans volcans, les fissures viennent dès le début du curseur (la lave d'avant les volcans).
    float start = 0.35 * min(1.0, 2.0 * uVolcanoes);
    float spread = smoothstep(start, start + 0.5, uLava) * smoothstep(0.45, 1.0, low + uLava * 0.35);
    float field = max(region, spread);
    float width = (0.006 + 0.035 * uLava + 0.02 * region) * (0.3 + 0.7 * field) + 0.3 * heat * heat;
    m = (1.0 - smoothstep(0.0, width, n)) * max(field, heat);
    // Second réseau plus fin du même genre, partout où il y a des fissures : deux tailles de maillage
    // rendent la lave plus crédible. Autour du cœur d'un volcan, il s'élargit et resserre les coulées.
    float mesh = max(0.8 * field, near);
    if (mesh > 0.0) {
      float n2 = abs(fbm(dir * 11.0 + uSeed + 33.0, 5));
      float w2 = (0.004 + 0.02 * uLava) * (0.3 + 0.7 * field) + 0.05 * near;
      m = max(m, (1.0 - smoothstep(0.0, w2, n2)) * mesh);
    }
  } else {
    // Avec beaucoup de lave, les bassins se remplissent d'une mer de lave à croûte sombre.
    float crust = smoothstep(-0.1, 0.4, fbm(dir * 18.0 + uSeed, 5));
    m = smoothstep(0.75, 1.0, uLava) * (1.0 - 0.75 * crust);
  }
  return clamp(m * smoothstep(0.0, 0.02, uLava), 0.0, 1.0);
}

// Sites des villes (directions), dans leur ordre de naissance (`citySites` dans bake.ts).
const int CITY_SITES = 96;
uniform vec3 uCitySites[CITY_SITES];
// Poids des grandes métropoles (0 : petites villes seulement, 1 : mégalopoles).
uniform float uCityMetro;
// Cœur de l'agglomération la plus proche au texel courant (0 à 1) et part habitable du texel,
// calculés par cityRegions.
float gCityCore;
float gCityHabitable;

/**
 * Socle commun des villes : agglomérations nées une à une sur les sites qui tombent sur des terres
 * habitables, puis qui grandissent avec l'urbanisation (une ou deux villes au tout début, les
 * continents couverts à la fin ; avant, un seuil sur un bruit semait des villes partout dès 0,01).
 * `ice` et `lava` sont déjà calculés par l'appelant pour ce texel.
 * Partagé par les lumières de nuit et l'emprise de jour : les deux restent alignées.
 */
float cityRegions(vec3 dir, float h, float ice, float lava) {
  gCityCore = 0.0;
  // Villes peintes : partout, même en mer (villes flottantes), sauf sous la glace et la lave ; la gomme
  // efface celles du curseur.
  float painted = max(gPaint.x, 0.0) * (1.0 - ice) * (1.0 - lava);
  float cut = 1.0 - max(-gPaint.x, 0.0);
  gCityHabitable = painted;
  if (uCities <= 0.0 || h < gSea) {
    gCityCore = painted * 0.45 * smoothstep(-0.3, 0.6, fbm(dir * 16.0 + uSeed * 2.7 + 5.0, 3));
    return painted;
  }
  float t = landT(h);
  // Les reliefs se peuplent aussi quand l'urbanisation est forte.
  float habitable = (1.0 - smoothstep(0.3 + 0.35 * uCities, 0.6 + 0.4 * uCities, t)) * (1.0 - ice) * (1.0 - lava);
  gCityHabitable = max(habitable * cut, painted);
  if (habitable <= 0.0) return painted;
  // Contours irréguliers : la distance au centre est déformée par un bruit.
  float warp = 1.0 + 0.45 * fbm(dir * 7.0 + uSeed + 60.0, 4);
  float sea = max(uSea, LOWEST_SEA);
  float region = 0.0;
  float born = 0.0; // sites habitables déjà rencontrés (rang de naissance)
  for (int i = 0; i < CITY_SITES; i++) {
    vec3 c = uCitySites[i];
    // Le site doit être une terre basse hors des calottes (test sans bruit : il suffit d'un ordre de grandeur).
    vec4 hc = textureLod(uHeight, uvFromDir(c), 0.0);
    float seaC = uSea - hc.b;
    if (hc.r < seaC || (hc.r - max(sea, seaC)) / max(0.08, 0.62 - sea) > 0.45) continue;
    if (uCaps > 0.0 && abs(c.y) > 1.0 - uCaps * 0.9) continue;
    // Naissance : deux villes dès 0,005, une dizaine vers 0,1, une trentaine vers 0,5.
    float birth = 0.5 * pow(born / 30.0, 1.4);
    born += 1.0;
    if (uCities <= birth) continue;
    float grow = uCities - birth;
    // Rayon angulaire : petite ville à la naissance, puis grandit ; à la fin, tout se rejoint.
    float r = 0.03 * smoothstep(0.0, 0.01, grow) + 0.5 * grow + 1.2 * smoothstep(0.7, 1.0, uCities);
    float d = length(dir - c) / r * warp;
    region = max(region, 1.0 - smoothstep(0.55, 1.0, d));
    // Cœur dense (centre-ville) : sa taille suit le curseur des métropoles, et grandit peu avec la ville.
    float dc = length(dir - c) / ((0.008 + 0.03 * uCityMetro) * (1.0 + 2.0 * min(grow, 0.5))) * warp;
    gCityCore = max(gCityCore, 1.0 - smoothstep(0.0, 1.0, dc));
  }
  gCityCore *= habitable * cut;
  // Villes peintes : des quartiers denses par endroits (sinon, de jour, un semis clairsemé peu visible).
  gCityCore = max(gCityCore, painted * 0.45 * smoothstep(-0.3, 0.6, fbm(dir * 16.0 + uSeed * 2.7 + 5.0, 3)));
  return max(habitable * region * cut, painted);
}

/** Lumières des villes : cœurs des agglomérations, métropoles, semis de petites villes et routes ténues. */
vec4 cityLights(vec3 dir, float base) {
  // Villages isolés hors des agglomérations, de plus en plus nombreux avec l'urbanisation.
  float rural = gCityHabitable * uCities * uCities * pow(max(snoise(dir * 340.0 + uSeed * 3.3), 0.0), 8.0) * 1.5;
  if (base <= 0.0) return vec4(uCityColor, clamp(rural, 0.0, 1.0));
  float metro = smoothstep(0.72, 0.95, fbm(dir * 22.0 + uSeed * 1.3, 4) * 0.5 + 0.5) * (0.15 + 0.9 * uCityMetro);
  // max : le bruit peut dépasser 1 en valeur absolue, et pow(négatif) est indéfini.
  float towns = pow(max(snoise(dir * 260.0 + uSeed * 2.1), 0.0), 5.0) * (0.7 + 0.8 * uCities)
              + pow(max(snoise(dir * 520.0 + uSeed * 4.7), 0.0), 6.0) * 0.6;
  float roads = pow(max(1.0 - abs(snoise(dir * 60.0 + uSeed * 0.7)), 0.0), 30.0) * 0.25;
  // Cœur : dense mais grenu (quartiers), pour qu'une ville isolée se voie comme une ville.
  float grain = 0.5 + 0.5 * snoise(dir * 180.0 + uSeed * 1.7);
  float core = gCityCore * (0.35 + 0.65 * grain) * (0.25 + 0.6 * uCityMetro);
  return vec4(uCityColor, clamp(base * (metro * 0.8 + towns + roads) + core + rural, 0.0, 1.0));
}

/**
 * Villes flottantes d'une géante gazeuse, de nuit : lanternes suspendues dans l'atmosphère. Chaque ville a la
 * forme de son flocon de jour (flake.glsl), semée de points lumineux et entourée d'un halo, la lumière diffusée
 * par les nuages. Chacune flotte à sa
 * profondeur : en surface, points nets et halo serré ; plus bas, amas flou, plus terne, halo large. Elles
 * naissent une à une comme les villes telluriques (une au début, une soixantaine à 1) et grandissent.
 * (Essais abandonnés : amas reliés par des ponts en pointillés, puis traînées étirées le long des bandes.)
 */
vec4 floatingCities(vec3 dir) {
  if (uCities <= 0.0) return vec4(uCityColor, 0.0);
  float light = 0.0;
  float aa = 1.5 * 2.0 * PI * uTexel.x;
  // Points lumineux distincts : plateformes et quartiers.
  float dots = smoothstep(0.35, 0.85, snoise(dir * 900.0 + uSeed * 1.9)) * 1.6;
  float fine = smoothstep(0.5, 0.9, snoise(dir * 2000.0 + uSeed * 3.1)) * 1.4;
  for (int i = 0; i < FLAKE_SITES; i++) {
    if (uCities <= 0.6 * pow(float(i) / 50.0, 1.5)) break;
    float S, L, depth; vec3 h;
    vec3 c = uCitySites[i];
    if (!flakeCity(i, c, uCities, uCityMetro, uSeed, S, L, depth, h)) continue;
    // Étendue du flocon et halo (plus large pour une ville profonde).
    float r = S * (L + 1.0);
    float halo = r * (0.8 + 1.0 * depth);
    float d = length(dir - c);
    if (d >= r * 1.4 + halo * 2.0) continue;
    // Même forme que de jour : les îlots du flocon, un peu flous dans la brume.
    vec3 id; vec2 local;
    float mask = flakeCover(dir, c, S, L, h, aa + depth * S * 0.6, id, local);
    // Une ville haute montre des points nets ; une ville profonde n'est plus qu'une lueur floue.
    float sharp = 1.0 - depth;
    float cluster = mask * mix(0.25, 0.15 + dots + fine, sharp) * (0.35 + 0.65 * sharp) * (0.8 + 0.4 * id.x);
    float x = d / max(S * 2.5, 1e-5);
    float core = exp(-x * x) * (0.15 + 0.5 * uCityMetro) * (0.3 + 0.7 * sharp);
    // Halo : lumière diffusée par les nuages autour de la ville.
    float hh = d / halo;
    float glow = exp(-hh * hh * 3.0) * (0.04 + 0.05 * depth) * (0.6 + uCityMetro);
    light = max(light, cluster + core + glow);
  }
  return vec4(uCityColor, clamp(light, 0.0, 1.0));
}


/**
 * Emprise douce des villes flottantes vues de jour (flocons, voir flake.glsl), floue sur deux texels : de loin,
 * l'affichage n'en garde que la forme ; de près, il dessine les îlots eux-mêmes. Atténuée pour une ville profonde.
 */
float flakeFootprint(vec3 dir) {
  float best = 0.0;
  float aa = 2.0 * 2.0 * PI * uTexel.x;
  for (int i = 0; i < FLAKE_SITES; i++) {
    float S, L, depth; vec3 h;
    vec3 c = uCitySites[i];
    if (!flakeCity(i, c, uCities, uCityMetro, uSeed, S, L, depth, h)) { if (uCities <= 0.6 * pow(float(i) / 50.0, 1.5)) break; continue; }
    if (length(dir - c) > S * (L + 3.0) + aa) continue;
    vec3 id; vec2 local;
    best = max(best, flakeCover(dir, c, S, L, h, max(aa, 0.25 * S), id, local) * (1.0 - 0.3 * depth));
  }
  return best;
}

/** Emprise des villes vue de jour : zones continues, denses au centre, effilochées en périphérie. */
float urbanArea(vec3 dir, float base) {
  if (base <= 0.0) return 0.0;
  float metro = smoothstep(0.6, 0.92, fbm(dir * 22.0 + uSeed * 1.3, 4) * 0.5 + 0.5);
  float sprawl = fbm(dir * 90.0 + uSeed * 3.1, 3) * 0.5 + 0.5;
  return max(base * smoothstep(0.18, 0.5, metro * 0.8 + sprawl * 0.5), gCityCore * (0.6 + 0.4 * sprawl));
}

/**
 * Pente du terrain (hauteur par radian), mesurée sur une distance fixe (≈ 0,25°) : la même quelle que soit la
 * résolution du précalcul (aperçu, export 8K).
 */
float terrainSlope(vec3 dir) {
  const float STEP = 0.004;
  float coslat = max(sqrt(1.0 - dir.y * dir.y), 0.05);
  vec2 du = vec2(STEP / (2.0 * PI * coslat), 0.0), dv = vec2(0.0, STEP / PI);
  float east = textureLod(uHeight, vUv + du, 0.0).r - textureLod(uHeight, vUv - du, 0.0).r;
  float north = textureLod(uHeight, vUv + dv, 0.0).r - textureLod(uHeight, vUv - dv, 0.0).r;
  return length(vec2(east, north)) / (2.0 * STEP);
}

Surface terrestrial(vec3 dir, vec2 hm) {
  float h = hm.x;
  Surface s;
  s.urban = 0.0;
  // Calottes : profondeur (> 0 dedans) et transition autour du bord (`near`, 1 dans la calotte franche).
  // Avec une transition, la glace de la bande est un motif seuillé (`bandIce`) au lieu du bord net.
  float capT = uCaps > 0.0 ? capDepth(dir) : -1.0;
  float near = capApproach(capT);
  float coldTint = capGradient(capT);
  float bandIce = 0.0;
  if (h < gSea) {
    float depth = clamp((gSea - h) / 0.3, 0.0, 1.0);
    s.albedo = mix(uShallow, uDeep, pow(depth, 0.5));
    s.rough = 0.16;
    // Eau froide : plus pâle et plus grise en approchant de la banquise (glace mince, neige fondue).
    if (coldTint > 0.0) {
      // L'eau profonde est très sombre : on la mène vers la couleur de la glace (pas vers son propre gris).
      s.albedo = mix(s.albedo, uIce * 0.75, 0.6 * coldTint);
    }
    if (near > 0.0) {
      // Banquise : plaques de plus en plus serrées jusqu'à la glace continue.
      float floes = fbm(dir * 14.0 + uSeed * 1.9 + 31.0, 4) * 0.7 + fbm(dir * 40.0 + uSeed * 2.3 + 5.0, 3) * 0.3;
      float thr = mix(0.5, -0.7, near);
      bandIce = smoothstep(thr, thr + 0.03, floes);
    }
  } else {
    float t = landT(h);
    float wet = smoothstep(-0.35, 0.35, hm.y + (uMoisture - 0.5) * 2.2);
    vec3 low = mix(uDry, uLowland, wet);
    // Forêts : massifs dans les plaines humides, ni en altitude ni dans les zones sèches ; l'étendue abaisse
    // le seuil du motif (0 = aucune, 1 = presque toutes les plaines humides).
    float grow = wet * (1.0 - smoothstep(0.06, 0.32, t));
    float patches = fbm(dir * 9.0 + uSeed * 3.1 + 70.0, 5) * 0.5 + 0.5;
    float forest = smoothstep(0.0, 0.18, grow * (0.35 + patches) - (1.0 - uForests) * 0.9) * smoothstep(0.0, 0.05, uForests);
    // Gomme : les forêts du curseur disparaissent.
    forest *= 1.0 - max(-gPaint.y, 0.0);
    low = mix(low, uForest, forest);
    vec3 c = mix(low, uHighland, smoothstep(0.12, 0.5, t));
    c = mix(c, uRock, smoothstep(0.4, 0.8, t));
    // Forêts peintes : partout sur les terres, même en altitude ou dans le sec (la neige vient dessus).
    c = mix(c, uForest * (0.85 + 0.3 * patches), max(gPaint.y, 0.0));
    // Limite des neiges : progressive et découpée à deux échelles (névés, coulées dans les creux) ; avant,
    // une marge de 0,06 donnait de grandes taches blanches au bord franc.
    float jag = fbm(dir * 30.0 + uSeed, 4) * 0.07 + fbm(dir * 110.0 + uSeed * 1.3, 3) * 0.05;
    float snow = smoothstep(uSnowLine - 0.03, uSnowLine + 0.13, t + jag);
    // La neige ne tient pas sur les pentes raides : la roche y reste à nu (sinon, le haut des chaînes
    // formait de grandes taches blanches uniformes).
    if (snow > 0.0) snow *= 1.0 - SNOW_SLOPE_K * smoothstep(SNOW_SLOPE_A, SNOW_SLOPE_B, terrainSlope(dir) + jag * 20.0);
    c = mix(c, uSnow, snow);
    // Légère variation de teinte pour casser l'uniformité.
    c *= 0.9 + 0.2 * (fbm(dir * 12.0 + uSeed * 2.0, 4) * 0.5 + 0.5);
    s.rough = 0.85;
    // Approche de la calotte : sol de plus en plus terne et pâle (toundra, givre), en dégradé vers la glace.
    if (coldTint > 0.0) {
      vec3 tundra = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))) * 1.2, uIce * 0.8, coldTint);
      c = mix(c, tundra, 0.85 * coldTint);
    }
    if (near > 0.0) {
      // Puis névés de plus en plus nombreux, sur les hauteurs d'abord, jusqu'à la glace continue.
      float patchy = fbm(dir * 18.0 + uSeed * 0.9 + 11.0, 4) * 0.5 + 0.5 + 0.35 * t;
      float thr = mix(0.95, 0.0, near);
      bandIce = smoothstep(thr, thr + 0.08, patchy);
    }
    s.albedo = c;
  }

  // Cratères visibles dans les couleurs : fond assombri, rebord et éjectas éclaircis.
  if (h >= gSea && gCrater != 0.0) s.albedo *= clamp(1.0 + (gCrater < 0.0 ? 1.1 : 2.5) * gCrater, 0.55, 1.35);

  // Au fond de la bande, dans la calotte : glace continue (le motif seuillé y laisserait des trous).
  if (near > 0.0) bandIce = max(bandIce, smoothstep(0.6, 1.0, capT / (CAP_FADE_WIDTH * uCapsFade)));
  float ice = paintedIce(near > 0.0 ? bandIce : iceAt(dir, capT));
  // Glace de la bande un peu grise loin de la calotte (glace mince, neige tassée).
  s.albedo = mix(s.albedo, near > 0.0 ? uIce * mix(0.8, 1.0, near) : uIce, ice);
  s.rough = mix(s.rough, 0.45, ice);
  s.lava = lavaMask(dir, h);

  // Villes vues de jour : taches grises (béton, toits) qui suivent le motif des lumières de nuit,
  // plus denses au cœur des agglomérations.
  // Pour la couleur, et pour la rugosité dont l'alpha porte l'emprise (détail des villes de près).
  if ((uOutput == 0 || uOutput == 2) && (uCities > 0.0 || gPaint.x > 0.0) && uCityDay > 0.0) {
    float base = cityRegions(dir, h, ice, s.lava);
    float urban = urbanArea(dir, base);
    float dense = cityLights(dir, base).a; // même motif que les lumières de nuit
    // Marque graduée comme les lumières (demande d'Hugo : elle était tout ou rien) : cœurs et métropoles très
    // marqués, périphéries un peu, en fondu vers le bord de la région ; villages épars à peine.
    float metro = smoothstep(0.6, 0.92, fbm(dir * 22.0 + uSeed * 1.3, 4) * 0.5 + 0.5);
    float sprawl = fbm(dir * 90.0 + uSeed * 3.1, 3) * 0.5 + 0.5;
    float density = clamp(gCityCore + base * (0.3 + 0.7 * metro) * (0.6 + 0.8 * sprawl) + 0.6 * dense, 0.0, 1.0);
    // Marque forte : l'emprise devient continue (toute la région) et couvre entièrement le sol ;
    // à 1, plus rien de la couleur du terrain ne transparaît.
    float area = mix(density, max(base, density), smoothstep(0.7, 1.0, uCityDay));
    float cover = smoothstep(0.0, mix(1.0, 0.25, uCityDay), area) * uCityDay;
    s.urban = cover;
    // Nuances : quartiers plus ou moins denses, cœurs plus sombres. La part ajoutée garde des
    // variations même avec une couleur noire (quartiers, avenues), comme les lumières de nuit.
    float blocks = fbm(dir * 220.0 + uSeed, 3) * 0.5 + 0.5;
    float streets = fbm(dir * 640.0 + uSeed * 1.9, 2) * 0.5 + 0.5;
    float shade = (0.55 + 0.9 * blocks - 0.25 * urban) * (0.7 + 0.7 * dense);
    vec3 city = uCityDayColor * shade + vec3(max(0.06 * (blocks - 0.3) + 0.05 * (streets - 0.5) + 0.14 * dense, 0.0));
    s.albedo = mix(s.albedo, city, cover);
    // Ville flottante (peinte en mer) : plateformes mates, pas le reflet de l'eau.
    if (h < gSea) s.rough = mix(s.rough, 0.7, cover);
  }

  s.albedo = mix(s.albedo, s.albedo * 0.18, s.lava);
  s.rough = mix(s.rough, 0.6, s.lava);
  return s;
}

vec3 terrainNormal(vec3 dir) {
  // L'eau est plate jusqu'au rivage : un texel de mer voisin de la côte prenait la pente de la terre et, lisse
  // comme l'eau, renvoyait le soleil en un trait brillant le long des côtes (signalé par Hugo).
  if (texture(uHeight, vUv).r < gSea) return vec3(0.5, 0.5, 1.0);
  // Différences centrées sur la hauteur ; l'océan est plat.
  float hE = max(texture(uHeight, vUv + vec2(uTexel.x, 0.0)).r, gSea);
  float hW = max(texture(uHeight, vUv - vec2(uTexel.x, 0.0)).r, gSea);
  float hN = max(texture(uHeight, vUv + vec2(0.0, uTexel.y)).r, gSea);
  float hS = max(texture(uHeight, vUv - vec2(0.0, uTexel.y)).r, gSea);
  float coslat = max(sqrt(1.0 - dir.y * dir.y), 0.05);
  float east = (hE - hW) / (2.0 * uTexel.x * 2.0 * PI * coslat);
  float north = (hN - hS) / (2.0 * uTexel.y * PI);
  // Relief exagéré, ajusté ensuite par normalScale ; adouci sous les calottes (la glace l'enfouit sous des dômes lisses).
  float amplitude = 0.06 * (1.0 - 0.9 * paintedIce(iceAmount(dir)));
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
  float stormRing = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i >= uStorms) break;
    vec3 r = hash33(uSeed + float(i) * 13.7);
    float lon = r.x * 2.0 * PI;
    // Latitude dans la bande demandée, des deux côtés de l'équateur.
    float lat = (r.y * 2.0 - 1.0) * uStormLatitude;
    // La grande tempête est placée par l'utilisateur.
    if (i == 0) { lat = uStormGreatPos.x; lon = uStormGreatPos.y; }
    vec3 c = vec3(-cos(lon) * cos(lat), sin(lat), sin(lon) * cos(lat));
    // La première tempête est la « grande » (taille propre) ; les autres varient autour de la taille.
    float radius = (0.04 + 0.08 * r.z) * uStormSize;
    if (i == 0) radius = 0.11 * uStormGreat;
    if (radius <= 0.0) continue;
    // Ovale étiré en longitude.
    vec3 off = d - c;
    off.y *= 1.0 + uStormStretch * 2.0;
    float dist = length(off) / radius;
    if (dist < 1.6) {
      // Rotation dans le sens anticyclonique propre à chaque hémisphère.
      float swirl = (1.0 - smoothstep(0.0, 1.6, dist)) * 6.0 * uStormSwirl * (lat >= 0.0 ? 1.0 : -1.0);
      d = normalize(rotateAround(d, c, swirl));
      stormMask = max(stormMask, 1.0 - smoothstep(0.55, 1.0, dist));
      float k = (dist - 1.0) * 5.0; // carré par multiplication : pow(négatif, 2.0) est indéfini en GLSL
      stormRing = max(stormRing, exp(-k * k));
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
  col = mix(col, uStormColor, stormMask * uStormStrength);
  // Liseré clair autour des tempêtes (nuages plus hauts au bord de l'ovale).
  col = mix(col, max(uGas1, uStormColor), stormRing * uStormStrength * 0.35);
  // Pôles légèrement plus sombres et plus neutres.
  col = mix(col, uGas3 * 0.7, smoothstep(0.75, 1.0, abs(d.y)) * 0.5);
  return col;
}

// ---------------------------------------------------------------- nuages

// Centre du cyclone i : longitude au hasard, latitude autour de la latitude demandée, dans
// les deux hémisphères. Renvoie la direction du centre (w = rayon angulaire).
vec4 cycloneCenter(int i) {
  vec3 r = hash33(uSeed + float(i) * 7.77 + 41.0);
  float lon = r.x * 6.28318530718;
  float hemi = r.y < 0.5 ? -1.0 : 1.0;
  float lat = hemi * clamp(uCycloneLatitude + (r.z - 0.5) * 0.35, 0.05, 1.35);
  float radius = (0.12 + 0.14 * fract(r.x * 13.1)) * uCycloneSize;
  return vec4(-cos(lon) * cos(lat), sin(lat), sin(lon) * cos(lat), radius);
}

vec4 clouds(vec3 dir) {
  float coverage = uCloudCoverage;
  bool storms = uCyclones > 0 && uCycloneSize > 0.0;
  if (coverage <= 0.0 && !storms) return vec4(uCloudColor, 0.0);

  // Cyclones : le domaine du bruit est enroulé autour de chaque centre (spirale), dans le sens
  // inverse des aiguilles d'une montre au nord, dans le sens des aiguilles au sud.
  vec3 d = dir;
  float stormCover = 0.0;
  float eye = 1.0;
  for (int i = 0; i < 12; i++) {
    if (i >= uCyclones) break;
    vec4 c = cycloneCenter(i);
    float dist = acos(clamp(dot(dir, c.xyz), -1.0, 1.0)) / c.w;
    if (dist > 1.6) continue;
    float twist = sign(c.y) * 7.0 * pow(max(1.0 - dist / 1.6, 0.0), 2.0) / (0.25 + dist);
    d = normalize(rotateAround(d, c.xyz, twist * 0.35));
    stormCover = max(stormCover, 1.0 - smoothstep(0.35, 1.3, dist));
    eye = min(eye, smoothstep(0.04, 0.11, dist));
  }

  // Cisaillement par latitude (courants-jets) puis torsion.
  float shear = sin(d.y * 3.0) * 0.2 * uCloudSwirl;
  d = rotateAround(d, vec3(0.0, 1.0, 0.0), shear);
  // Légèrement étirés en longitude, comme les systèmes nuageux réels.
  vec3 p = vec3(d.x, d.y * 1.4, d.z) * uCloudScale + uSeed * 0.73 + 100.0;
  vec3 q = p + uCloudSwirl * 0.7 * vec3(fbm(p + 1.3, 5), fbm(p + 7.1, 5), fbm(p + 3.9, 5));
  float n = fbm(q, 6);
  // Détail fin qui érode les bords et donne du relief.
  float detail = fbm(q * 4.0 + 20.0, 5);
  n += detail * 0.22;
  // Répartition par latitude : plus (ou moins) de nuages selon la latitude, et bandes
  // (couronne équatoriale, rails de tempêtes des latitudes moyennes, déserts subtropicaux).
  float lat = abs(dir.y);
  float local = coverage + 0.45 * uCloudEquator * (1.0 - 2.0 * lat);
  float bands = 0.5 + 0.5 * cos(lat * 3.14159265 * 3.0); // maxima : équateur, ~60°
  local += uCloudBands * 0.5 * (bands - 0.5);
  local = mix(local, max(local, 0.85), stormCover);
  float thr = mix(0.5, -0.55, clamp(local, 0.0, 1.0));
  float c = local <= 0.0 ? 0.0 : smoothstep(thr, thr + 0.18, n);
  c *= 0.75 + 0.25 * (detail * 0.5 + 0.5);
  c *= eye; // l'œil du cyclone est dégagé
  return vec4(uCloudColor, clamp(c * uCloudOpacity, 0.0, 1.0));
}

/**
 * Voiles d'altitude (cirrus) : filaments fins étirés d'est en ouest par les vents d'altitude (bruit écrasé en
 * latitude), ondulés, groupés en nappes ; dessinés sur une couche plus haute que les nuages.
 */
vec4 cirrus(vec3 dir) {
  if (uCirrus <= 0.0) return vec4(uCloudColor, 0.0);
  // Courants-jets : la nappe est cisaillée selon la latitude.
  vec3 d = rotateAround(dir, vec3(0.0, 1.0, 0.0), sin(dir.y * 5.0 + uSeed.x) * 0.3);
  // Domaine fortement déformé (les filaments s'enroulent), puis étiré d'est en ouest.
  vec3 p0 = d * uCloudScale * 0.8 + uSeed * 0.41 + 300.0;
  vec3 w = vec3(fbm(p0 + 2.0, 4), fbm(p0 + 5.0, 4), fbm(p0 + 9.0, 4));
  vec3 dw = normalize(d + 0.25 * w);
  vec3 q = vec3(dw.x, dw.y * 3.0, dw.z) * uCloudScale * 1.6 + uSeed * 0.41 + 300.0;
  // Filaments : bruit lissé, fins traits doux (pas de crêtes vives : des rayures régulières).
  float fibers = 0.0, amp = 0.6;
  vec3 r = q;
  for (int i = 0; i < 4; i++) {
    fibers += amp * exp(-abs(snoise(r)) * 5.0);
    r = r * vec3(2.0, 2.4, 2.0) + 7.3;
    amp *= 0.5;
  }
  fibers *= 0.5 + 0.5 * (fbm(q * 0.7 + 21.0, 3) * 0.5 + 0.5);
  // Nappes : où il y a des voiles, de plus en plus étendues avec le curseur.
  float sheet = fbm(vec3(dir.x, dir.y * 2.0, dir.z) * uCloudScale * 0.5 + uSeed * 0.2 + 50.0, 4) * 0.5 + 0.5;
  float where = smoothstep(0.75 - 0.55 * uCirrus, 0.95 - 0.45 * uCirrus, sheet);
  float c = where * smoothstep(0.15, 0.75, fibers) * (0.35 + 0.4 * uCirrus);
  return vec4(uCloudColor, clamp(c * uCloudOpacity, 0.0, 1.0));
}

// ----------------------------------------------------------------

void main() {
  vec3 dir = dirFromUv(vUv);
  if (uOutput == 4) { outColor = uKind == 1 ? vec4(uCloudColor, 0.0) : clouds(dir); return; }
  if (uOutput == 6) { outColor = uKind == 1 ? vec4(uCloudColor, 0.0) : cirrus(dir); return; }

  if (uKind == 1) {
    if (uOutput == 5) { outColor = floatingCities(dir); return; }
    if (uOutput == 0) {
      // Les villes flottantes vues de jour sont dessinées à l'affichage (CITY_DETAIL dans ringShadow.ts),
      // d'après leur emprise rangée dans l'alpha de la carte de rugosité.
      outColor = vec4(gasGiant(dir), 1.0);
    }
    else if (uOutput == 1) outColor = vec4(0.5, 0.5, 1.0, 1.0);
    else if (uOutput == 2) {
      // Rugosité (G) ; emprise douce des villes flottantes (A), découpée et détaillée à l'affichage.
      float plat = 0.0;
      if (uCities > 0.0 && uCityDay > 0.0) plat = flakeFootprint(dir);
      outColor = vec4(1.0, 0.75, 0.0, plat);
    }
    else outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec4 hb = texture(uHeight, vUv);
  vec2 hm = hb.rg;
  gSea = uSea - hb.b;
  gCrater = hb.a;
  gPaint = paintAt(dir);
  if (uOutput == 5) { outColor = cityLights(dir, cityRegions(dir, hm.x, paintedIce(iceAmount(dir)), lavaMask(dir, hm.x))); return; }
  if (uOutput == 1) { outColor = vec4(terrainNormal(dir), 1.0); return; }
  Surface s = terrestrial(dir, hm);
  if (uOutput == 0) outColor = vec4(s.albedo, 1.0);
  else if (uOutput == 2) outColor = vec4(1.0, s.rough, 0.0, s.urban);
  else outColor = vec4(uLavaColor * s.lava, 1.0);
}
