// Surface d'étoile : cellules de convection (granulation), supergranulation, taches.
// Nécessite noise.glsl. Renvoie une intensité relative (≈1) teintée par uColor.

uniform vec3 uSeed;
uniform vec3 uColor;        // couleur de la photosphère (linéaire)
uniform float uGranulation, uCellSize, uSpots, uTurbulence;
// Pieds des arcs d'éruption (repère de l'étoile) : flashs brillants à la surface.
uniform vec3 uFeet[24];
uniform int uFeetCount;
uniform float uFlash, uFlashSize;

// Distances aux deux points de cellule les plus proches (bruit de Worley).
vec2 cellular(vec3 p) {
  vec3 c = floor(p);
  float f1 = 8.0, f2 = 8.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 cc = c + vec3(x, y, z);
    vec3 d = cc + hash33(cc) - p;
    float dd = dot(d, d);
    if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd;
  }
  return sqrt(vec2(f1, f2));
}

vec3 starSurface(vec3 dir, float t) {
  // Écoulements lents du plasma.
  vec3 flow = uTurbulence * vec3(
    fbm(dir * 3.0 + uSeed + t * 0.04, 4),
    fbm(dir * 3.0 + uSeed + 7.0 + t * 0.04, 4),
    fbm(dir * 3.0 + uSeed + 13.0 + t * 0.04, 4));
  vec3 p = dir * (16.0 / uCellSize) + uSeed + flow * 1.6;

  vec2 f = cellular(p + vec3(0.0, t * 0.12, 0.0));
  // Grains : cellules bombées (plus claires au centre) séparées par des couloirs sombres assez larges ; avec les
  // seuls couloirs fins, la surface ressemblait à un plâtre craquelé.
  float lane = smoothstep(0.0, 0.3, f.y - f.x);
  float dome = 1.0 - smoothstep(0.15, 0.95, f.x);
  float granule = lane * (0.55 + 0.45 * dome);
  float fine = fbm(p * 2.5 + t * 0.08, 3) * 0.5 + 0.5;
  float super = fbm(dir * 4.0 + uSeed + flow * 0.5, 4) * 0.5 + 0.5; // supergranulation
  float I = mix(1.0, 0.55 + 0.6 * granule, uGranulation) * (0.85 + 0.3 * super) * (0.92 + 0.16 * fine);

  if (uSpots > 0.0) {
    // Taches dans les latitudes moyennes, ombre et pénombre ; facules brillantes autour.
    float lat = abs(dir.y);
    float band = smoothstep(0.05, 0.2, lat) * (1.0 - smoothstep(0.45, 0.65, lat));
    float n = fbm(dir * 5.0 + uSeed * 1.7 + 30.0, 5) + 0.1 * fbm(dir * 20.0 + uSeed, 3);
    float thr = mix(0.62, 0.22, uSpots);
    float penumbra = smoothstep(thr, thr + 0.05, n) * band;
    float umbra = smoothstep(thr + 0.08, thr + 0.14, n) * band;
    float faculae = smoothstep(thr - 0.12, thr, n) * band * (1.0 - penumbra);
    I *= (1.0 - 0.5 * penumbra) * (1.0 - 0.6 * umbra) * (1.0 + 0.2 * faculae);
  }

  // Les zones plus sombres sont aussi plus froides, donc plus rouges.
  vec3 cool = mix(vec3(1.0), vec3(1.0, 0.7, 0.5), clamp((1.0 - I) * 1.3, 0.0, 1.0));
  vec3 col = uColor * I * cool;

  if (uFlash > 0.0 && uFeetCount > 0) {
    // Flashs : rubans très chauds (presque blancs) autour des pieds des arcs, qui palpitent.
    float k = 0.0;
    for (int i = 0; i < 24; i++) {
      if (i >= uFeetCount) break;
      vec3 d = dir - uFeet[i];
      float w = uFlashSize * (0.8 + 0.4 * sin(float(i) * 2.7));
      float pulse = 0.65 + 0.35 * sin(t * 0.9 + float(i) * 1.9);
      k += exp(-dot(d, d) / (w * w)) * pulse;
    }
    float ribbon = smoothstep(-0.2, 0.5, fbm(dir * 90.0 + uSeed * 3.0, 3));
    col += mix(uColor, vec3(1.0), 0.7) * min(k, 1.5) * ribbon * uFlash * 1.6;
  }
  return col;
}
