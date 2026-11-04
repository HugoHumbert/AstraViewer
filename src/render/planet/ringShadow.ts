import * as THREE from 'three';
import noiseSrc from '../glsl/noise.glsl?raw';
import flakeSrc from './glsl/flake.glsl?raw';

/** Nombre maximal de ceintures d'anneaux. */
const MAX_RINGS = 4;

/**
 * Ombre des anneaux sur la planète, calculée par rayon vers le soleil : elle suit la densité réelle
 * des anneaux (les ombres portées de three.js seraient tout ou rien). Une ceinture par rangée de la
 * texture `uRingMap` (rangée i au centre de la bande [i/n, (i+1)/n]).
 */
export function createRingShadowUniforms() {
  return {
    uRingMap: { value: null as THREE.Texture | null },
    uRingCount: { value: 0 },
    uRingCenter: { value: new THREE.Vector3() },
    uRingNormals: { value: Array.from({ length: MAX_RINGS }, () => new THREE.Vector3(0, 1, 0)) },
    uRingInner: { value: new Array(MAX_RINGS).fill(1.3) },
    uRingOuter: { value: new Array(MAX_RINGS).fill(2.3) },
    uRingSunDir: { value: new THREE.Vector3(1, 0, 0) },
    // Villes : direction du soleil (monde), texture et intensité des lumières de nuit.
    uCityMap: { value: null as THREE.Texture | null },
    uCityIntensity: { value: 0 },
    // Nuages : rotation de leur couche par rapport au sol (pour lire les villes situées dessous).
    uCloudTurn: { value: 0 },
    // Relief fin de près (sol) : taille d'un texel des cartes sur la sphère unité, et force (0 = aucun).
    uDetailTexel: { value: 1 },
    uDetail: { value: 0 },
    // Lumière du ciel (diffusée par l'atmosphère) reçue par le sol, en part de celle du soleil.
    uSkyFill: { value: new THREE.Color(0, 0, 0) },
    // Villes flottantes vues de jour (géantes gazeuses) : force de la marque de jour (0 = aucune) et couleur.
    uCityDetail: { value: 0 },
    /** Détail des villes telluriques de près (CITY_FINE) : 1 si la planète en a. */
    uCityFine: { value: 0 },
    /** Plan des rues : 0 quadrillage, 1 hexagones, 2 concentrique, 3 organique, 4 mélange (un par quartier). */
    uCityPattern: { value: 0 },
    /** Taille du maillage des villes (quartiers, rues, parcelles), 1 = taille d'origine. */
    uCityScale: { value: 1 },
    uCityDayColor: { value: new THREE.Color(0.5, 0.5, 0.5) },
    // Villes en flocons : sites, quantité, métropoles et graine (les mêmes que pour le précalcul).
    uFlakeSites: { value: Array.from({ length: 96 }, () => new THREE.Vector3(0, 1, 0)) },
    uFlakeAmount: { value: 0 },
    uFlakeMetro: { value: 0 },
    uFlakeSeed: { value: new THREE.Vector3() },
    uSunLocal: { value: new THREE.Vector3(1, 0, 0) },
    // Nuages : cartes (nuages, voiles d'altitude) pour les ombres au sol et entre couches, force des ombres,
    // épaisseur apparente, et rougeur du soleil près de la ligne jour / nuit (0 sans atmosphère).
    uCloudMap: { value: null as THREE.Texture | null },
    uCirrusMap: { value: null as THREE.Texture | null },
    uCloudShadow: { value: 0 },
    uCloudThick: { value: 0.5 },
    uSunset: { value: 0 },
  };
}
export type RingShadowUniforms = ReturnType<typeof createRingShadowUniforms>;

/**
 * Anneaux en GLSL (repère du monde) : uniformes et transmission d'un rayon à travers les ceintures.
 * Partagé par les matériaux de la planète (ombre) et par l'atmosphère (ombre et anneaux devant elle).
 */
export const RING_GLSL = /* glsl */ `
uniform sampler2D uRingMap;
uniform int uRingCount;
uniform vec3 uRingCenter, uRingSunDir;
uniform vec3 uRingNormals[${MAX_RINGS}];
uniform float uRingInner[${MAX_RINGS}];
uniform float uRingOuter[${MAX_RINGS}];
// Part de lumière qui traverse les anneaux entre p et p + dir * tMax (dir unitaire).
// shadow : part de l'opacité qui bloque (0,92 pour une ombre : les anneaux ne bloquent jamais tout).
float ringTransmit(vec3 p, vec3 dir, float tMax, float shadow) {
  float light = 1.0;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    if (i >= uRingCount) break;
    float denom = dot(dir, uRingNormals[i]);
    if (abs(denom) < 1e-4) continue;
    float t = dot(uRingCenter - p, uRingNormals[i]) / denom;
    if (t <= 0.0 || t > tMax) continue;
    float r = length(p + dir * t - uRingCenter);
    float u = (r - uRingInner[i]) / (uRingOuter[i] - uRingInner[i]);
    if (u < 0.0 || u > 1.0) continue;
    // Niveau explicite : on est dans une branche, les dérivées implicites y sont indéfinies.
    float v = (float(i) + 0.5) / float(uRingCount);
    light *= 1.0 - textureLod(uRingMap, vec2(u, v), 0.0).a * shadow;
  }
  return light;
}
`;

const FRAGMENT_HEADER = /* glsl */ `
varying vec3 vRingWorld;
varying vec3 vCityNormal;
varying vec2 vCityUv;
varying vec3 vCityDir;
${RING_GLSL}
uniform sampler2D uCityMap;
uniform float uCityIntensity;
uniform float uCloudTurn;
uniform vec3 uSunLocal; // direction du soleil dans le repère de la surface (qui tourne)
uniform sampler2D uCloudMap, uCirrusMap;
uniform float uCloudShadow, uCloudThick, uSunset;
// Lumière directe reçue (ombres des nuages, rougeur du couchant), calculée avant l'éclairage.
vec3 gLight = vec3(1.0);
vec2 uvOfDir(vec3 d) {
  return vec2(fract(atan(d.z, -d.x) / 6.28318530718), 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359);
}
// Repère de la surface vers celui des nuages (la couche tourne de uCloudTurn autour de l'axe).
vec3 toClouds(vec3 d) {
  float c = cos(uCloudTurn), s = sin(uCloudTurn);
  return vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
}
// Près de la ligne jour / nuit, la lumière du soleil traverse plus d'atmosphère et rougit.
vec3 sunsetTint() {
  float up = dot(normalize(vCityNormal), uRingSunDir);
  return mix(vec3(1.0), vec3(1.0, 0.55, 0.3), uSunset * (1.0 - smoothstep(0.0, 0.3, up)));
}
float ringShadow() {
  return ringTransmit(vRingWorld, uRingSunDir, 1e9, 0.92);
}
// Soleil couché : au-delà de la ligne jour / nuit (normale de la sphère, sans relief), plus de lumière
// directe. Sans cela, une pente tournée vers le soleil restait éclairée en pleine nuit (la carte des normales
// l'incline vers lui) ; seuls les sommets tout près de la ligne gardent un peu de lumière, comme au couchant.
float sunAbove() {
  return smoothstep(-0.06, 0.08, dot(normalize(vCityNormal), uRingSunDir));
}
`;

/**
 * Lumière du ciel : le jour, l'atmosphère éclaire aussi les pentes à l'ombre (bleutées sur Terre). Sans elle,
 * sous un soleil bas (pôles, crépuscule), toute pente tournée à l'opposé du soleil devenait noire, au milieu
 * de la face éclairée. Suit le soleil sur la sphère (normale géométrique), pas le relief.
 */
const SKY_FILL = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
{
  float day = smoothstep(-0.15, 0.35, dot(normalize(vCityNormal), uRingSunDir));
  reflectedLight.indirectDiffuse += BRDF_Lambert(diffuseColor.rgb) * directionalLights[0].color * uSkyFill * day * ringShadow();
}
#endif
`;

/**
 * Villes flottantes en flocons à l'affichage (flake.glsl) : îlots nets à la résolution de l'écran. Les sites des
 * villes et la croissance sont les mêmes que dans le précalcul (uniformes recopiés par PlanetObject).
 */
const ISLANDS = /* glsl */ `
uniform vec3 uFlakeSites[96];
uniform float uFlakeAmount, uFlakeMetro;
uniform vec3 uFlakeSeed;
${flakeSrc}
// Part couverte par les îlots au point dir (aa : flou en radians) ; id : tirages de l'îlot ; local : position
// dans l'îlot (-1 à 1) ; S : pas de la grille de la ville trouvée.
float flakeIslands(vec3 dir, float aa, out vec3 id, out vec2 local, out float S) {
  float best = 0.0;
  id = vec3(0.0); local = vec2(0.0); S = 1.0;
  for (int i = 0; i < FLAKE_SITES; i++) {
    if (uFlakeAmount <= 0.6 * pow(float(i) / 50.0, 1.5)) break;
    float s, L, depth; vec3 h;
    vec3 c = uFlakeSites[i];
    if (!flakeCity(i, c, uFlakeAmount, uFlakeMetro, uFlakeSeed, s, L, depth, h)) continue;
    if (length(dir - c) > s * (L + 3.0)) continue;
    vec3 id1; vec2 l1;
    float k = flakeCover(dir, c, s, L, h, aa, id1, l1) * (1.0 - 0.3 * depth);
    if (k > best) { best = k; id = id1; local = l1; S = s; }
  }
  return best;
}
`;

/**
 * Villes flottantes vues de jour, dessinées à la résolution de l'écran (nettes à tout zoom) d'après leur
 * emprise douce précalculée (alpha de la carte de rugosité) : contour découpé par un bruit jusqu'au pixel,
 * plateformes opaques texturées comme les villes telluriques de jour (quartiers, avenues, cœurs denses), de
 * plus en plus fines de près (chaque octave n'apparaît qu'au-dessus de six pixels). Le précalcul ne les dessinait qu'à la taille du texel : contour en
 * escalier, amas flou et comme transparent.
 */
const CITY_DETAIL = /* glsl */ `
#ifdef USE_ROUGHNESSMAP
{
  // Dérivées hors de toute condition (sinon indéfinies au bord de la ville : contour en pointillé).
  float px = max(length(dFdx(vCityDir)), length(dFdy(vCityDir)));
  float soft = texture2D(roughnessMap, vRoughnessMapUv).a;
  // Condition uniforme seulement : une condition sur l'emprise faisait un pointillé sur son bord (Direct3D).
  if (uCityDetail > 0.0) {
    // Éloignement : 0 de près, 1 quand un pixel couvre un texel ou plus.
    float far = clamp(px / uDetailTexel, 0.0, 1.0);
    // Contour : seuil de l'emprise perturbé par un bruit à plusieurs échelles, jusqu'à quatre pixels de près
    // et six de loin (sinon, une frange de fragments d'un pixel durcit le bord).
    float n = 0.0, amp = 0.22, size = 6.0 * uDetailTexel;
    for (int i = 0; i < 6; i++) {
      float w = clamp(log2(size / ((4.0 + 2.0 * far) * px)), 0.0, 1.0);
      if (w <= 0.0) break;
      n += w * amp * snoise(vCityDir / size + 3.7 * float(i));
      size *= 0.5; amp *= 0.6;
    }
    // Bord doux, plus encore de loin.
    float edge = 0.08 + 0.25 * far;
    float cover = smoothstep(0.42 - edge, 0.42 + edge, soft + n) * min(uCityDetail, 1.0);
    // Îlots du flocon dès qu'ils sont lisibles (de loin, la forme douce ci-dessus) ; de près, des plateformes
    // dans chaque îlot, séparées par des passes étroites ; teinte propre à chaque îlot.
    float geo = smoothstep(1.0, 3.0, 0.0012 / px);
    float tone = 1.0, deck = 1.0;
    if (geo > 0.0) {
      vec3 id; vec2 local; float S;
      float c1 = flakeIslands(normalize(vCityDir), 1.2 * px, id, local, S);
      float detail = smoothstep(1.5, 4.0, S * 0.12 / px);
      if (detail > 0.0 && c1 > 0.0) {
        vec2 g = local * 2.2;
        vec2 gl = fract(g) - 0.5;
        vec3 h2 = hash33(vec3(floor(g), id.x * 53.0));
        float s2 = 0.36 + 0.08 * h2.x;
        float e = 1.2 * px / (S * 0.42 / 2.2);
        float k2 = smoothstep(s2 + e, s2 - e, h2.y < 0.75 ? max(abs(gl.x), abs(gl.y)) : length(gl));
        if (h2.z > 0.92) k2 = 0.0;
        // Entre les plateformes : le pont de l'îlot, plus sombre (opaque : on ne voit pas les nuages au travers).
        deck = mix(1.0, mix(0.6, 1.0, k2), detail);
        id.z = mix(id.z, h2.x, 0.4 * detail);
      }
      cover = mix(cover, c1 * min(uCityDetail, 1.0), geo);
      tone = mix(1.0, (0.8 + 0.4 * id.z) * deck, geo);
      // Ombre portée sur les nuages : les îlots flottent au-dessus ; on cherche s'il y en a un entre ce point
      // et le soleil (point décalé vers le soleil, d'autant plus loin que le soleil est bas).
      vec3 pd = normalize(vCityDir);
      float up = dot(uSunLocal, pd);
      if (up > 0.02 && c1 < 1.0) {
        vec3 tg = uSunLocal - up * pd;
        vec3 sp = normalize(pd + tg / max(up, 0.25) * 0.0007);
        vec3 sid; vec2 sl; float sS;
        float caster = flakeIslands(sp, 1.5 * px + 0.00012, sid, sl, sS);
        float shade = 0.5 * caster * geo * smoothstep(0.02, 0.15, up) * min(uCityDetail, 1.0);
        diffuseColor.rgb *= 1.0 - shade * (1.0 - c1);
      }
    }
    if (cover > 0.0) {
      // Même recette que les villes telluriques vues de jour (surface.frag) : quartiers plus ou moins denses
      // (bruit à plusieurs échelles), avenues fines, et le motif des lumières de nuit pour les cœurs denses ;
      // ici calculés à l'affichage, jusqu'à six pixels, pour rester nets de près.
      float blocks = 0.0, streets = 0.0, towns = 0.0, norm = 0.0, amp = 1.0;
      size = 12.0 * uDetailTexel;
      for (int i = 0; i < 7; i++) {
        float w = clamp(log2(size / (6.0 * px)), 0.0, 1.0);
        if (w <= 0.0) break;
        blocks += w * amp * snoise(vCityDir / size + 1.7 * float(i));
        streets += w * amp * pow(max(1.0 - abs(snoise(vCityDir / (size * 2.5) + 9.0 + 2.3 * float(i))), 0.0), 8.0);
        // Points denses (bourgs, tours), comme les \`towns\` des lumières telluriques.
        towns += w * amp * pow(max(snoise(vCityDir / (size * 0.6) + 4.1 * float(i)), 0.0), 5.0);
        norm += amp;
        size *= 0.5; amp *= 0.85;
      }
      // Contraste rétabli : la moyenne de nombreuses octaves s'aplatit.
      blocks = clamp(blocks / max(norm, 1e-3) * 1.4 + 0.5, 0.0, 1.0);
      streets = min(streets / max(norm, 1e-3) * 2.5, 1.0);
      // Motif de nuit (cœurs denses) : défini au texel près, il s'efface de près, où il ne ferait que des taches floues.
      float dense = texture2D(uCityMap, vCityUv).a * (1.0 - smoothstep(1.5, 4.0, uDetailTexel / px));
      dense = max(dense, min(3.0 * towns / max(norm, 1e-3), 1.0));
      float shade = (0.55 + 0.9 * blocks) * (0.7 + 0.7 * dense) * tone;
      // Avenues : traits plus sombres entre les quartiers ; cœurs et bourgs plus clairs.
      shade *= 1.0 - 0.45 * streets;
      vec3 city = uCityDayColor * shade + vec3(max(0.06 * (blocks - 0.3) + 0.14 * dense, 0.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, city, cover);
    }
  }
}
#endif
`;

/**
 * Villes telluriques de près : le précalcul ne va pas plus fin que ses quartiers (quelques texels) et devient
 * flou au zoom. À l'affichage, sous la taille de ces motifs : quartiers (cellules de Voronoï) ayant chacun sa
 * trame de rues orientée au hasard, avenues entre les quartiers et toutes les quatre rues, îlots de teinte
 * propre (toits clairs ou sombres, parcs), parcelles. De nuit, la même trame : rues et avenues éclairées,
 * îlots plus ou moins allumés. Chaque niveau n'apparaît qu'au-delà de quatre pixels et garde en moyenne la
 * teinte et l'éclat précalculés (de loin, rien ne change). Emprise de jour : alpha de la carte de rugosité.
 */
const CITY_FINE = /* glsl */ `
#ifdef USE_ROUGHNESSMAP
if (uCityFine > 0.0) {
  // Lectures et dérivées hors des conditions qui varient d'un pixel à l'autre.
  float px = max(length(dFdx(vCityDir)), length(dFdy(vCityDir)));
  float urban = texture2D(roughnessMap, vRoughnessMapUv).a;
  // Lumières de nuit lues en un point décalé d'un bruit d'environ un texel : de près, le bord des villes
  // faisait des marches d'escalier (texels de la carte) ; il devient irrégulier.
  if (px * 1.5 < uDetailTexel) {
    vec3 jp = vCityDir / (1.5 * uDetailTexel);
    // Un texel vaut 1 / largeur en u, 2 / largeur en v (carte deux fois plus large que haute).
    gCityJitter = vec2(snoise(jp + 2.3), 2.0 * snoise(jp + 8.1)) * 0.6 * uDetailTexel / 6.28318530718;
  }
  float lit = texture2D(uCityMap, vCityUv + gCityJitter).a;
  if ((urban > 0.0 || lit > 0.0) && px < CITY_DISTRICT / 6.0) {
    vec2 f = cityFine(normalize(vCityDir), px);
    diffuseColor.rgb *= mix(1.0, f.x, urban);
    gCityNight = f.y;
  }
}
#endif
`;

/**
 * Nuages en couches (`CLOUD_LAYER` : 0 = nuages, 1 = sommets des nuages épais, 2 = voiles d'altitude). Une couche
 * est une sphère texturée ; le volume est suggéré par l'éclairage :
 * - relief tiré de la densité (les bords des masses nuageuses se bombent vers le soleil ou s'en détournent) ;
 * - ombre propre : la lumière qui arrive en biais traverse les nuages voisins côté soleil (forte au soleil rasant) ;
 * - ombre des voiles d'altitude sur les couches du dessous ;
 * - liseré à contre-jour : les parties fines diffusent vers l'avant la lumière du soleil situé derrière elles ;
 * - de près, bord effiloché et grain « chou-fleur » calculés sous la taille du texel (comme le relief fin du sol).
 */
const CLOUD_HEADER = /* glsl */ `
varying vec3 vEastView;
varying vec3 vNorthView;
uniform float uDetailTexel;
${noiseSrc}
float cloudGlow = 0.0;
// Densité de la couche lue dans une direction (repère des nuages).
float cloudAt(sampler2D map, vec3 d, float lod) { return textureLod(map, uvOfDir(d), lod).a; }
`;

const CLOUD_SHADE = /* glsl */ `
{
  // Dérivées et lectures hors des conditions qui varient d'un pixel à l'autre.
  vec3 d = normalize(vCityDir);
  float px = max(length(dFdx(vCityDir)), length(dFdy(vCityDir))) / length(vCityDir);
  float a = diffuseColor.a;
#if CLOUD_LAYER == 1
  // Sommets : seuls les cœurs denses montent jusqu'à cette couche.
  a = smoothstep(0.5, 0.95, a) * a;
#endif
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), d) + vec3(1e-5, 0.0, 0.0));
  vec3 north = cross(d, east);
#if CLOUD_LAYER == 2
  float texel = 2.0 * uDetailTexel;
#else
  float texel = uDetailTexel;
#endif
  // Bord effiloché et grain de près : octaves sous deux texels, gardées au-delà de quatre pixels.
  float n = 0.0, amp = 0.5, w = 2.0 * texel;
  for (int i = 0; i < 5; i++) {
    float v = clamp(log2(w / (6.0 * px)), 0.0, 1.0);
    if (v <= 0.0) break;
#if CLOUD_LAYER == 2
    n += v * amp * snoise(vec3(d.x, d.y * 4.0, d.z) / w + 5.3 * float(i));
#else
    n += v * amp * snoise(d / w + 5.3 * float(i));
#endif
    w *= 0.5; amp *= 0.6;
  }
  // Seulement dans les parties fines (bords) : au cœur d'une nappe, la mer transparaissait en grain.
  a = clamp(a + n * 0.8 * smoothstep(0.0, 0.25, a) * (1.0 - smoothstep(0.35, 0.7, a)), 0.0, 1.0);
  diffuseColor.a = a;

  // Bourgeonnement : relief des masses nuageuses (turbulence du bruit), à toutes les échelles visibles ; sans
  // lui, l'intérieur d'une nappe dense restait plat (densité précalculée saturée).
  // Bruit « gonflé » (valeur absolue : sommets arrondis, plis entre les bourgeons), octaves d'au moins
  // douze pixels (plus fin, on aurait une croûte de neige).
  float turb = 0.0, bw = 0.06, bamp = 1.0, bnorm = 0.0;
  for (int i = 0; i < 5; i++) {
    float v = clamp(log2(bw / (16.0 * px)), 0.0, 1.0);
    if (v <= 0.0) break;
    float bn = snoise(d / bw + 11.0 + 3.1 * float(i));
    // Valeur absolue adoucie : un pli vif faisait des lignes fines, comme des fissures.
    turb += v * bamp * sqrt(bn * bn + 0.02);
    bnorm += bamp;
    bw *= 0.5; bamp *= 0.55;
  }
  turb /= max(bnorm, 1e-3);
#if CLOUD_LAYER == 2
  float relief = 0.0;
#else
  float relief = a * turb * uCloudThick * 0.006;
#endif
  // Pente de ce relief dans le plan tangent, d'après les dérivées d'écran (prises hors de toute condition).
  vec3 dpx = dFdx(vCityDir), dpy = dFdy(vCityDir);
  vec2 ex = vec2(dot(dpx, east), dot(dpx, north)), ey = vec2(dot(dpy, east), dot(dpy, north));
  vec2 dh = vec2(dFdx(relief), dFdy(relief));
  float det = ex.x * ey.y - ex.y * ey.x;
  vec2 grad = abs(det) > 1e-16 ? vec2(ey.y * dh.x - ex.y * dh.y, -ey.x * dh.x + ex.x * dh.y) / det : vec2(0.0);
  grad = clamp(grad, -3.0, 3.0);
  // Creux entre les bourgeons, un peu plus sombres.
  diffuseColor.rgb *= mix(1.0, 0.72 + 0.28 * turb, a * uCloudThick);

  // Soleil dans le repère des nuages.
  vec3 sun = toClouds(uSunLocal);
  float up = dot(sun, d);
  vec3 tg = sun - up * d;
  tg = dot(tg, tg) > 1e-8 ? normalize(tg) : east;
#if CLOUD_LAYER != 2
  // Relief : pente de la densité à l'échelle de six texels (plus fin, le petit grain de la carte faisait un
  // motif craquelé), mais jamais sous six pixels (de loin, les masses gardent leur modelé).
  float e = max(6.0 * texel, 6.0 * px);
  float lod = log2(e / texel) - 1.0;
  vec2 slope = vec2(cloudAt(map, normalize(d + east * e), lod) - cloudAt(map, normalize(d - east * e), lod),
                    cloudAt(map, normalize(d + north * e), lod) - cloudAt(map, normalize(d - north * e), lod));
  slope = slope * 1.2 * uCloudThick + 0.6 * grad;
  // Un nuage est diffus : relief adouci (la lumière y pénètre), pas une surface dure.
  normal = normalize(normal - slope.x * normalize(vEastView) - slope.y * normalize(vNorthView));
  // Ombre propre : densité rencontrée en remontant vers le soleil, sur une distance qui croît quand il est bas.
  float reach = texel * (2.0 + 14.0 * (1.0 - clamp(up, 0.0, 1.0)));
  float occ = 0.0;
  for (int i = 1; i <= 4; i++) occ += cloudAt(map, normalize(d + tg * reach * float(i) * 0.25), 1.5);
  gLight *= exp(-occ * 0.25 * uCloudThick * 2.2 * (1.0 - 0.7 * clamp(up, 0.0, 1.0)));
  // Ombre des voiles d'altitude, plus haut (0,007 au-dessus).
  if (uCloudShadow > 0.0 && up > 0.0)
    gLight *= 1.0 - 0.5 * uCloudShadow * cloudAt(uCirrusMap, normalize(d + tg * 0.007 / max(up, 0.15)), 1.0);
#endif
  // Contre-jour : diffusion vers l'avant, dans les parties fines (bords, voiles).
  vec3 sunView = normalize((viewMatrix * vec4(uRingSunDir, 0.0)).xyz);
  float cosA = dot(normalize(vViewPosition), -sunView);
  float hg = (1.0 - 0.49) / pow(max(1.0 + 0.49 - 1.4 * cosA, 1e-3), 1.5);
#if CLOUD_LAYER == 2
  float thin = 1.0;
#else
  float thin = 4.0 * a * (1.0 - a);
#endif
  cloudGlow = 0.25 * hg * thin * smoothstep(-0.05, 0.15, up);
  gLight *= sunsetTint();
}
`;

const CLOUD_GLOW = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * gLight * ringShadow() * cloudGlow;
#endif
`;

/**
 * Ombre des nuages et des voiles d'altitude sur le sol : couche lue au point traversé par le rayon vers le
 * soleil (d'autant plus loin que le soleil est bas), floutée (niveau de détail) pour une ombre douce.
 */
const GROUND_CLOUD_SHADOW = /* glsl */ `
if (uCloudShadow > 0.0) {
  vec3 gp = normalize(vCityDir);
  float gup = dot(uSunLocal, gp);
  if (gup > 0.0) {
    vec3 gtg = uSunLocal - gup * gp;
    float k = 1.0 / max(gup, 0.15);
    float ca = textureLod(uCloudMap, uvOfDir(toClouds(normalize(gp + gtg * k * 0.006))), 1.5).a;
    float cb = textureLod(uCirrusMap, uvOfDir(toClouds(normalize(gp + gtg * k * 0.013))), 1.0).a;
    gLight *= 1.0 - uCloudShadow * min(0.95, 1.1 * ca + 0.5 * cb);
  }
}
gLight *= sunsetTint();
`;

/**
 * Repère est / nord de la carte des normales. three.js le déduit des dérivées des coordonnées de texture et
 * ramène les deux axes à la longueur du plus long : sur une carte équirectangulaire, la pente est-ouest était
 * réduite de moitié à l'équateur et la pente nord-sud presque effacée près des pôles (relief « peigné »,
 * éclairage incohérent). Ici, vrais axes unitaires, calculés par sommet d'après la longitude (définie même aux
 * pôles, où chaque sommet de la calotte a la sienne).
 */
const FRAME_VERTEX = /* glsl */ `
{
  float phi = uv.x * 6.28318530718;
  vec3 east = vec3(sin(phi), 0.0, cos(phi));
  vec3 north = cross(normalize(position), east);
  vEastView = normalize(normalMatrix * east);
  vNorthView = normalize(normalMatrix * north);
}
`;
const FRAME_FRAGMENT = /* glsl */ `
vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
mapN.xy *= normalScale;
normal = normalize(normalize(vEastView) * mapN.x + normalize(vNorthView) * mapN.y + normal * mapN.z);
`;

/**
 * Relief fin de près (comme les « detail maps » des jeux) : quand la caméra s'approche au point qu'un
 * texel des cartes précalculées couvre plusieurs pixels, un relief calculé au rendu prolonge le sol sous
 * la taille du texel. Il ne commence qu'au-delà du texel (aucun doublon avec les cartes), épargne océans
 * et glace (rugosité) et ne garde que les octaves d'au moins dix pixels (pas de scintillement).
 * Motif selon la nature du sol, reconnue à sa couleur et à sa pente : végétation en touffes (creux
 * sombres, zones sèches), sable en dunes et rides, roche en arêtes vives, neige lisse ; force variable
 * d'une région à l'autre.
 */
const DETAIL_HEADER = /* glsl */ `
uniform float uDetailTexel, uDetail, uCityDetail;
uniform vec3 uSkyFill, uCityDayColor;

${noiseSrc}
// Villes telluriques de près (CITY_FINE) : multiplicateur des lumières de nuit, appliqué à l'émission.
float gCityNight = 1.0;
vec2 gCityJitter = vec2(0.0);
uniform float uCityFine, uCityPattern, uCityScale;
#define CITY_DISTRICT (0.008 * uCityScale)  // taille d'un quartier (radians)
// Part visible d'un motif de période w : nulle sous six pixels, entière au-delà de douze (seulement de près).
float cityVis(float w, float px) { return smoothstep(6.0, 12.0, w / px); }
// Rue de demi-largeur e (en mailles) au bord de chaque maille, adoucie sur aa (pixel en mailles).
float cityLine(float u, float e, float aa) {
  return smoothstep(0.5 - e - aa, 0.5 - e + aa, abs(fract(u) - 0.5));
}
// Maille du plan des rues au point w (en mailles) : x = rue (1 sur la rue, 0 dans l'îlot), yz = identifiant de
// l'îlot. e : demi-largeur de la rue, aa : pixel (en mailles), c : centre du plan concentrique (le quartier).
vec3 cityCell(vec2 w, float e, float aa, int pat, vec2 c) {
  if (pat == 1) {
    // Hexagones : deux réseaux rectangulaires décalés, centre le plus proche ; rayon inscrit 0,5.
    const vec2 s = vec2(1.0, 1.7320508);
    vec2 a = (floor(w / s) + 0.5) * s, b = floor(w / s + 0.5) * s;
    vec2 ctr = dot(w - a, w - a) < dot(w - b, w - b) ? a : b;
    vec2 r = abs(w - ctr);
    float d = 0.5 - max(r.x, dot(r, vec2(0.5, 0.8660254)));
    return vec3(1.0 - smoothstep(e - aa, e + aa, d), floor(ctr * 2.0 + 0.5));
  }
  if (pat == 2) {
    // Concentrique : anneaux autour du centre du quartier, rues rayonnantes de plus en plus nombreuses vers
    // l'extérieur (îlots à peu près carrés) ; place ronde au centre.
    vec2 l = w - c;
    float r = length(l);
    float ring = floor(r);
    float n = max(6.0, floor(6.2831853 * (ring + 0.5)));
    float ang = atan(l.y, l.x) / 6.2831853 * n;
    float k = n / (6.2831853 * max(r, 0.5));
    float st = cityLine(r, e, aa);
    if (ring >= 1.0) st = max(st, cityLine(ang, e * k, aa * k));
    return vec3(st, ring, floor(ang));
  }
  if (pat == 3) {
    // Organique : îlots irréguliers (cellules de Voronoï), distance exacte au bord en deux passes.
    vec2 cell = floor(w), f = w - cell;
    vec2 mg = vec2(0.0), mr = vec2(0.0);
    float md = 8.0;
    for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 r = g + 0.5 + 0.75 * (hash33(vec3(cell + g, 17.0)).xy - 0.5) - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
    md = 8.0;
    for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 r = g + 0.5 + 0.75 * (hash33(vec3(cell + g, 17.0)).xy - 0.5) - f;
      vec2 dr = r - mr;
      if (dot(dr, dr) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(dr)));
    }
    return vec3(1.0 - smoothstep(e - aa, e + aa, md), cell + mg);
  }
  // Quadrillage.
  return vec3(max(cityLine(w.x, e, aa), cityLine(w.y, e, aa)), floor(w));
}
// Jour (multiplicateur de la couleur) et nuit (de l'éclat), moyennes proches de 1.
vec2 cityFine(vec3 p, float px) {
  // Quartier le plus proche (Voronoï 3D).
  vec3 q = p / CITY_DISTRICT, cell = floor(q);
  float d1 = 1e9;
  vec3 best = vec3(0.0), bestId = vec3(0.0);
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 c = cell + vec3(x, y, z);
    vec3 o = c + 0.15 + 0.7 * hash33(c + 41.0);
    float d = length(q - o);
    if (d < d1) { d1 = d; best = o; bestId = c; }
  }
  vec3 h = hash33(bestId + 7.0);
  float day = 1.0, night = 1.0;
  // Teinte et densité propres au quartier.
  float vd = cityVis(CITY_DISTRICT, px);
  day *= mix(1.0, 0.92 + 0.16 * h.x, vd);
  night *= mix(1.0, 0.75 + 0.5 * h.y, vd);
  // Trame du quartier : deux axes tangents en son centre, tournés au hasard.
  vec3 n = normalize(best);
  vec3 a = normalize(hash33(bestId + 19.0) - 0.5);
  vec3 t1 = normalize(cross(n, a));
  vec3 t2 = cross(n, t1);
  // Rues : maille d'environ un huitième de quartier, plus serrée dans les quartiers denses.
  float g = CITY_DISTRICT * (0.1 + 0.04 * h.z);
  float u = dot(p, t1) / g, v = dot(p, t2) / g;
  // Centre du quartier dans la trame (plan concentrique) et plan des rues, propre au quartier en mélange.
  vec3 pc = best * CITY_DISTRICT;
  vec2 c = vec2(dot(pc, t1), dot(pc, t2)) / g;
  int pat = int(uCityPattern + 0.5);
  if (pat == 4) pat = int(floor(hash33(bestId + 53.0).x * 3.999));
  // Rues courbes : trame déformée, à peine dans les quartiers neufs, fortement dans les vieux quartiers
  // (sinon, un carrelage).
  float bend = h.x > 0.55 ? 0.9 : 0.25;
  vec3 wp = p / (g * 5.0) + bestId;
  u += bend * snoise(wp);
  v += bend * snoise(wp + 13.7);
  float aa = 0.75 * px / g;
  // Avenues : toutes les quatre rues (pas au bord des quartiers : on y voyait un pavage).
  float va = cityVis(4.0 * g, px);
  vec2 w = vec2(u, v);
  // Largeur d'au moins un pixel environ : à leur apparition (écartement de six pixels), elles n'en faisaient
  // qu'un tiers et restaient invisibles sur un écran peu dense. Plus sombres que les rues, plus éclairées la nuit.
  float aveE = max(0.03, 0.6 * px / (4.0 * g));
  float ave = cityCell(w * 0.25, aveE, aa * 0.25, pat, c * 0.25).x;
  day *= mix(1.0, 1.0 - 0.55 * ave, va);
  night *= mix(1.0, 0.8 + 1.6 * ave, va);
  // Rues et îlots.
  float vs = cityVis(g, px);
  if (vs > 0.0) {
    vec3 cell = cityCell(w, 0.08, aa, pat, c);
    float street = cell.x;
    vec3 b = hash33(vec3(cell.yz, bestId.x + 3.0 * bestId.y + 7.0 * bestId.z));
    // Îlot : toits plus ou moins clairs ; quelques parcs, plus sombres et verts.
    vec3 roof = vec3(0.6 + 0.8 * b.x);
    if (b.y > 0.9) roof = vec3(0.55, 0.75, 0.5);
    vec3 dayBlock = mix(roof, vec3(0.5), street);
    day *= mix(1.0, dot(dayBlock, vec3(0.2126, 0.7152, 0.0722)), vs);
    // De nuit : rues éclairées, îlots plus ou moins allumés, parcs éteints.
    float lights = (b.y > 0.9 ? 0.2 : 0.45 + 0.8 * b.z);
    // Rues plus ou moins éclairées d'un tronçon à l'autre.
    float lamp = 1.2 + 1.2 * fract(b.x * 17.0 + b.z * 5.0);
    night *= mix(1.0, mix(lights, lamp, street), vs);
    // Parcelles : bâtiments d'un tiers d'îlot.
    float vl = cityVis(g / 3.0, px);
    if (vl > 0.0) {
      vec3 lc = cityCell(w * 3.0, 0.06, aa * 3.0, pat, c * 3.0);
      vec3 l = hash33(vec3(lc.yz, b.x * 91.0));
      float lot = lc.x;
      float k = vl * (1.0 - street);
      day *= mix(1.0, (0.8 + 0.4 * l.x) * (1.0 - 0.25 * lot), k);
      night *= mix(1.0, l.y > 0.5 ? 1.0 + 0.8 * l.z : 0.5, k);
    }
  }
  return vec2(day, night);
}
// Chaque motif : octaves de pente égale (hauteur ∝ longueur d'onde) ; \`lod\` : nombre d'octaves gardées.
float detailBase(vec3 p, float wave, float lod) {
  float h = 0.0;
  for (int i = 0; i < 4; i++) {
    float w = clamp(lod - float(i), 0.0, 1.0);
    if (w <= 0.0) break;
    h += w * wave * snoise(p / wave);
    wave *= 0.5;
  }
  return h;
}
// Touffes de végétation : bosses arrondies serrées.
float detailCanopy(vec3 p, float wave, float lod) {
  float h = 0.0;
  for (int i = 0; i < 3; i++) {
    float w = clamp(lod - float(i), 0.0, 1.0);
    if (w <= 0.0) break;
    float n = 1.0 - abs(snoise(p / wave + 3.1));
    h += w * wave * (n * n * n - 0.4);
    wave *= 0.5;
  }
  return h;
}
// Arêtes vives de la roche (chaque octave plus marquée sur les crêtes de la précédente).
float detailRock(vec3 p, float wave, float lod) {
  float h = 0.0, prev = 1.0;
  for (int i = 0; i < 4; i++) {
    float w = clamp(lod - float(i), 0.0, 1.0);
    if (w <= 0.0) break;
    float n = 1.0 - abs(snoise(p / wave + 5.7));
    h += w * wave * (n * n - 0.5) * prev;
    prev = clamp(n * 1.4, 0.4, 1.0);
    wave *= 0.5;
  }
  return h;
}
// Dunes : crêtes parallèles ondulées, rides plus fines par-dessus.
float detailDunes(vec3 p, float wave, float lod) {
  float bend = snoise(p / (wave * 25.0) + 1.3) * wave * 5.0;
  // Vent dominant : crêtes perpendiculaires à un axe fixe (même sens sur tout un désert).
  float d = (dot(p, vec3(0.9, 0.15, 0.41)) + bend) / (wave * 1.1);
  float dune = pow(0.5 + 0.5 * sin(d), 1.6);
  float ripples = clamp(lod - 1.0, 0.0, 1.0) * 0.15 * sin(d * 7.0 + 2.0 * snoise(p / (wave * 2.0)));
  return wave * (1.4 * dune + ripples);
}
// \`dpx\`, \`dpy\` : dérivées d'écran de la position, calculées par l'appelant hors de toute condition.
vec3 detailPerturb(vec3 dpx, vec3 dpy, vec3 surfNorm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dpx);
  vec3 vSigmaY = normalize(dpy);
  vec3 R1 = cross(vSigmaY, surfNorm);
  vec3 R2 = cross(surfNorm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surfNorm - vGrad);
}
`;

const DETAIL_FRAGMENT = /* glsl */ `
if (uDetail > 0.0) {
  vec2 step = max(vec2(length(dFdx(vCityDir)), length(dFdy(vCityDir))), vec2(1e-7));
  // Dérivées d'écran prises ici, hors des conditions : dans une branche qui change d'un pixel à l'autre (bord des
  // terres, de la glace), elles sont indéfinies et faisaient un liseré sombre en pointillé.
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  float px = max(step.x, step.y);
  // Grossissement : nombre de pixels couverts par un texel.
  float fade = smoothstep(1.2, 3.0, uDetailTexel / px);
  float land = smoothstep(0.5, 0.75, roughnessFactor);
  vec3 c = diffuseColor.rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Nature du sol d'après la couleur (linéaire) et la pente de la carte des normales.
  float steep = smoothstep(0.08, 0.35, length(mapN.xy));
  float snowy = smoothstep(0.28, 0.5, lum) * (1.0 - smoothstep(0.15, 0.35, (max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))) / (lum + 0.02)));
  float veg = smoothstep(0.02, 0.3, (c.g - max(c.r, c.b)) / (lum + 0.02)) * (1.0 - snowy) * (1.0 - 0.7 * steep);
  float sand = smoothstep(0.15, 0.6, (c.r - c.b) / (lum + 0.02)) * smoothstep(0.06, 0.2, lum) * (1.0 - veg) * (1.0 - snowy) * (1.0 - steep);
  float rock = max(1.0 - veg - sand - snowy, steep * (1.0 - snowy));
  float total = veg + sand + rock + snowy + 1e-4;
  veg /= total; sand /= total; rock /= total; snowy /= total;
  // Moins fort sur les pentes raides : leur éclairage rasant y changeait le moindre creux en ombre noire.
  float k = fade * land * uDetail * (1.0 - 0.5 * steep);
  // Chaque motif est calculé partout où le détail apparaît (\`fade\`, qui varie lentement à l'écran) et dérivé
  // seul : le mélange selon la nature du sol se fait sur les pentes. Dériver le relief déjà mélangé changeait
  // en pente raide le saut de poids d'un pixel à l'autre (liseré sombre au bord de la glace et des côtes).
  float hb = 0.0, hc = 0.0, hr = 0.0, hd = 0.0, wave = 2.0 * uDetailTexel;
  if (fade > 0.0) {
    vec3 p = vCityDir;
    // Première octave à deux texels, la dernière à dix pixels au moins.
    float lod = log2(wave / (10.0 * px)) + 1.0;
    hb = detailBase(p, wave, lod);
    hc = detailCanopy(p, wave * 0.5, lod - 1.0);
    hr = detailRock(p, wave, lod);
    hd = detailDunes(p, wave, lod);
    // Force variable d'une région à l'autre : pas de motif uniforme.
    k *= 0.45 + 0.55 * smoothstep(-0.6, 0.6, snoise(p / (wave * 40.0) + 9.1));
  }
  // Dérivées hors des branches (valeurs indéfinies sinon).
  vec2 slope = (vec2(dFdx(hb), dFdy(hb)) * (0.3 + 0.15 * rock + 0.25 * snowy) * (1.0 - 0.7 * sand - 0.4 * veg)
    + vec2(dFdx(hc), dFdy(hc)) * 2.0 * veg
    + vec2(dFdx(hr), dFdy(hr)) * 0.45 * rock
    + vec2(dFdx(hd), dFdy(hd)) * 3.0 * sand) / step;
  // Sans condition (identité à k = 0) : dans une branche, le compilateur de Direct3D y ramène les dérivées.
  normal = detailPerturb(dpx, dpy, normal, slope * 0.05 * k, faceDirection);
  if (k > 0.0) {
    float tint = (0.1 * hb + veg * 0.9 * hc + rock * 0.35 * hr + sand * 0.4 * hd) / wave;
    diffuseColor.rgb *= max(1.0 + 0.15 * k * tint, 0.0);
    // Zones plus sèches dans la végétation.
    float dry = veg * k * smoothstep(0.1, 0.7, snoise(vCityDir / (uDetailTexel * 12.0) + 4.4));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(1.25, 1.1, 0.7), dry * 0.6);
  }
}
`;

/**
 * Ombre des anneaux dans un matériau standard, et selon `night` :
 * - `surface` : lumières des villes, allumées seulement là où le soleil est couché ;
 * - `clouds` : nuages de nuit, à peine éclairés par le ciel et par la lueur des villes situées dessous
 *   (sans cela, noirs sur fond noir, ils disparaissaient la nuit).
 */
export function addRingShadow(material: THREE.Material, uniforms: RingShadowUniforms, night: 'surface' | 'clouds' | null = null) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRingWorld;\nvarying vec3 vCityNormal;\nvarying vec2 vCityUv;\nvarying vec3 vCityDir;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvCityNormal = normalize(mat3(modelMatrix) * objectNormal);\nvCityUv = uv;\nvCityDir = position;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRingWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    let fragment = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT_HEADER)
      .replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= ringShadow() * sunAbove() * gLight;',
        ),
      );
    if (night === 'clouds') {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vEastView;\nvarying vec3 vNorthView;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + FRAME_VERTEX);
      fragment = fragment
        // Après l'en-tête commun (uvOfDir) et la déclaration de la carte.
        .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + CLOUD_HEADER)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + CLOUD_SHADE)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + CLOUD_GLOW);
      fragment = fragment.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float night = 1.0 - smoothstep(-0.12, 0.08, dot(normalize(vCityNormal), uRingSunDir));
          // Clair de ciel : juste assez pour deviner les nuages sur la face de nuit.
          vec3 glow = vec3(0.006, 0.0075, 0.011);
          if (uCityIntensity > 0.0) {
            // Point du sol sous le nuage : la couche des nuages tourne par rapport au sol.
            vec3 d = normalize(vCityDir);
            float c = cos(uCloudTurn), s = sin(uCloudTurn);
            d = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
            vec2 uv = vec2(fract(atan(d.z, -d.x) / 6.28318530718), 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359);
            // Niveau de détail fixe : lueur diffuse (et pas de couture là où atan saute).
            vec4 city = textureLod(uCityMap, uv, 4.0);
            glow += city.rgb * city.a * uCityIntensity * 0.35;
          }
          totalEmissiveRadiance += diffuseColor.rgb * glow * night;
        }`,
      );
    }
    if (night === 'surface') {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vEastView;\nvarying vec3 vNorthView;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + FRAME_VERTEX);
      fragment = fragment
        .replace('#include <common>', '#include <common>\nvarying vec3 vEastView;\nvarying vec3 vNorthView;\n' + DETAIL_HEADER)
        .replace('#include <normal_fragment_maps>', FRAME_FRAGMENT + DETAIL_FRAGMENT + CITY_DETAIL + CITY_FINE + GROUND_CLOUD_SHADOW)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + SKY_FILL)
        .replace('#include <roughnessmap_pars_fragment>', '#include <roughnessmap_pars_fragment>\n' + ISLANDS);
      fragment = fragment.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uCityIntensity > 0.0) {
          // Nuit : le soleil est sous l'horizon local (transition douce au crépuscule).
          float night = 1.0 - smoothstep(-0.12, 0.08, dot(normalize(vCityNormal), uRingSunDir));
          // Coordonnée propre : vMapUv n'existe que si le matériau a déjà une texture.
          vec4 city = texture2D(uCityMap, vCityUv + gCityJitter);
          totalEmissiveRadiance += city.rgb * city.a * uCityIntensity * night * gCityNight;
        }`,
      );
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `ring-shadow-${night}`;
}

/** Matériau d'une couche de nuages (`layer` : 0 nuages, 1 sommets des nuages épais, 2 voiles d'altitude). */
export function cloudLayerMaterial(uniforms: RingShadowUniforms, layer: 0 | 1 | 2) {
  const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 1, metalness: 0, fog: false });
  m.defines = { CLOUD_LAYER: layer };
  addRingShadow(m, uniforms, 'clouds');
  m.customProgramCacheKey = () => `ring-shadow-clouds-${layer}`;
  return m;
}
