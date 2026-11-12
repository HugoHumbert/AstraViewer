// Calottes polaires, partagées par le relief (height.frag : érosion et cratères adoucis dessous) et par les
// couleurs (surface.frag) : un seul tracé du bord. Nécessite noise.glsl et uSeed.
uniform float uCaps;
uniform float uCapsBalance; // > 0 : calotte nord plus grande
uniform float uCapsEdge;    // irrégularité du bord : 0 = bord régulier, 1 = très découpé

// Profondeur dans la calotte (> 0 dedans, < 0 dehors), en unités de dir.y. Taille propre à chaque calotte :
// le déséquilibre agrandit l'une et réduit l'autre (0 à 2) ; chacune est mesurée depuis son pôle sur toute la
// sphère (une calotte de plus de 1 déborde sur l'autre hémisphère). Le bord combine de grands lobes (langues
// de glace, baies), une découpe moyenne et une frange fine qui le morcelle en plaques et en îlots.
float capDepth(vec3 dir) {
  float capN = max(uCaps * (1.0 + uCapsBalance), 0.0);
  float capS = max(uCaps * (1.0 - uCapsBalance), 0.0);
  // Vers 1 (monde entièrement gelé), les calottes débordent au-delà de l'équateur : sinon, mesurées pile jusqu'à
  // lui, le bruit du bord y laissait une bande de terre.
  float frozen = 0.4 * smoothstep(0.8, 1.0, uCaps);
  if (capN > 0.0) capN += frozen;
  if (capS > 0.0) capS += frozen;
  float e = uCapsEdge;
  float n = fbm(dir * 3.0 + uSeed, 4) * (0.03 + 0.09 * e)
          + fbm(dir * 9.0 + uSeed * 1.3 + 4.0, 4) * (0.025 + 0.035 * e);
  float north = capN > 0.0 ? dir.y + n - (1.0 - capN) : -1.0;
  float south = capS > 0.0 ? -dir.y + n - (1.0 - capS) : -1.0;
  return max(north, south);
}

/**
 * Part de glace polaire au point (0 à 1) : bord net, morcelé sur une bande qui s'élargit avec l'irrégularité.
 * `t` : `capDepth(dir)`, calculé une fois par l'appelant.
 */
float iceAt(vec3 dir, float t) {
  if (uCaps <= 0.0) return 0.0;
  float band = 0.004 + 0.03 * uCapsEdge;
  if (t < -2.0 * band) return 0.0;
  float fringe = fbm(dir * 40.0 + uSeed * 0.7 + 2.0, 4);
  return smoothstep(-0.006, 0.006, t + band * fringe);
}

float iceAmount(vec3 dir) {
  return uCaps > 0.0 ? iceAt(dir, capDepth(dir)) : 0.0;
}

uniform float uCapsFade; // transition autour des calottes : 0 = bord franc, 1 = bande très large

/**
 * Transition autour du bord d'une calotte (0 loin dehors, 1 dans la calotte franche) : la glace y devient un
 * motif seuillé (névés sur terre, banquise morcelée en mer, surface.frag) au lieu du bord net d'`iceAt`. La
 * bande est centrée sur le bord (0,5 au bord : la glace y couvre à peu près la moitié du sol) : la calotte se
 * morcelle dedans comme dehors, elle ne grandit pas avec la transition. Nulle sans transition.
 */
const float CAP_FADE_WIDTH = 0.18;
float capApproach(float t) {
  if (uCaps <= 0.0 || uCapsFade <= 0.0) return 0.0;
  float w = CAP_FADE_WIDTH * uCapsFade;
  return smoothstep(-w, w, t);
}

/**
 * Dégradé de couleur vers la glace (0 loin, 1 au bord intérieur de la bande) : commence un peu avant les
 * plaques, pour que le sol et la mer changent de teinte progressivement, pas seulement par taches blanches.
 */
float capGradient(float t) {
  if (uCaps <= 0.0 || uCapsFade <= 0.0) return 0.0;
  float w = CAP_FADE_WIDTH * uCapsFade;
  return smoothstep(-1.8 * w, w, t);
}

/** Part de calotte au bord élargi et doux (relief : érosion et cratères effacés dessous). */
float capAmount(vec3 dir) {
  if (uCaps <= 0.0) return 0.0;
  return smoothstep(-0.04, 0.02, capDepth(dir));
}
