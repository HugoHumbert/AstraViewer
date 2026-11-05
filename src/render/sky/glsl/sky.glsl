// Ciel procédural : fond diffus (voie lactée, nébuleuses, galaxies) et étoiles.
// Le fond diffus est précalculé dans une texture ; les étoiles sont évaluées à la
// résolution de l'image (écran ou export) pour rester nettes.
// Nécessite noise.glsl.

uniform vec3 uSeed;
uniform vec3 uBackground;

uniform float uStarDensity, uStarBrightness, uStarSize, uStarColors, uStarGlow;

uniform float uMwIntensity, uMwWidth, uMwCore, uMwDust;
uniform vec3 uMwNormal, uMwCoreDir, uMwColor, uMwCoreColor, uMwDustSeed;

uniform float uNebAmount, uNebBrightness, uNebScale, uNebWisps, uNebTurbulence, uNebDust;
uniform vec3 uNeb1, uNeb2, uNeb3;

uniform int uGalaxies;
uniform float uGalaxySize;

const float SKY_PI = 3.14159265359;

float milkyWayBand(vec3 dir) {
  float lat = dot(dir, uMwNormal);
  return exp(-lat * lat / (uMwWidth * uMwWidth));
}

// ---------------------------------------------------------------- fond diffus

vec3 galaxies(vec3 dir) {
  vec3 col = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    if (i >= uGalaxies) break;
    vec3 r = hash33(uSeed + float(i) * 7.31 + 3.0);
    float z = r.x * 2.0 - 1.0;
    float phi = r.y * 2.0 * SKY_PI;
    vec3 c = vec3(sqrt(1.0 - z * z) * cos(phi), z, sqrt(1.0 - z * z) * sin(phi));
    if (dot(dir, c) < 0.97) continue;
    float size = (0.004 + 0.012 * r.z) * uGalaxySize;
    vec3 t1 = normalize(cross(c, abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 t2 = cross(c, t1);
    vec2 l = vec2(dot(dir - c, t1), dot(dir - c, t2)) / size;
    vec3 r2 = hash33(c * 31.0);
    float a = r2.x * SKY_PI;
    l = mat2(cos(a), -sin(a), sin(a), cos(a)) * l;
    l.y /= 0.2 + 0.8 * r2.y; // inclinaison du disque
    float rr = length(l);
    if (rr > 4.0) continue;
    float arms = rr < 1e-4 ? 0.5 : 0.5 + 0.5 * sin(atan(l.y, l.x) * 2.0 - log(rr + 0.05) * 4.0); // atan(0, 0) est indéfini
    float disk = exp(-rr * 2.5) * (0.55 + 0.45 * arms);
    float core = exp(-rr * rr * 30.0);
    col += mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.65), core) * (disk * 0.35 + core * 1.5);
  }
  return col;
}

// rgb : lumière émise ; a : transmission pour les étoiles (poussière sombre).
vec4 skyDiffuse(vec3 dir) {
  vec3 col = uBackground;
  float trans = 1.0;

  float mwLat = dot(dir, uMwNormal);
  // Rien à calculer loin de la bande (au-delà de son halo).
  if (uMwIntensity > 0.0 && abs(mwLat) < uMwWidth * 5.0) {
    // Repère galactique : latitude (sinus) et longitude, 0 vers le cœur. Références : photo d'Hugo et
    // panorama du ciel entier de l'ESO (eso0932a).
    vec3 east = normalize(cross(uMwNormal, uMwCoreDir));
    float lat = mwLat;
    float lon = atan(dot(dir, east), dot(dir, uMwCoreDir));
    float w = uMwWidth;
    // Disque : plus lumineux, plus épais et plus chaud vers le cœur ; bords irréguliers.
    float inner = exp(-abs(lon) / 1.2);
    float thick = w * (0.5 + 0.5 * inner);
    float latW = lat + 0.3 * thick * fbm(dir * 3.0 + uSeed, 4);
    float disc = exp(-latW * latW / (thick * thick)) * (0.45 + 0.55 * inner);
    float glow = exp(-lat * lat / (thick * thick * 6.0)) * (0.3 + 0.7 * inner);
    // Bulbe : grand ovale lisse (deux fois plus long que haut), aux bords doux.
    vec2 bq = vec2(lon / (2.1 * w), lat / (1.0 * w));
    float bulge = exp(-2.2 * pow(dot(bq, bq), 0.75));

    // Nuages d'étoiles marbrés : une rivière continue modulée à trois échelles (jamais éteinte :
    // sinon des touffes isolées), puis un grain fin d'étoiles non résolues.
    float c1 = fbm(dir * 5.0 + uSeed * 1.3, 5) * 0.5 + 0.5;
    float c2 = fbm(dir * 16.0 + uSeed * 1.7, 5) * 0.5 + 0.5;
    float c3 = fbm(dir * 48.0 + uSeed * 2.3, 4) * 0.5 + 0.5;
    float grain = fbm(dir * 160.0 + uSeed * 2.9, 2) * 0.5 + 0.5;
    float fine = fbm(dir * 420.0 + uSeed * 3.7, 2) * 0.5 + 0.5;
    float clouds = (0.4 + 0.6 * smoothstep(0.3, 0.7, c1)) * (0.45 + 1.1 * smoothstep(0.35, 0.8, c2)) * (0.6 + 0.8 * c3 * c3)
      * (0.7 + 0.6 * grain * grain) * (0.65 + 0.8 * fine * fine);

    // Poussière : épaisseur optique en volutes de dentelle (bruit déformé, deux natures), serrée dans
    // le plan, avec des traînées qui débordent ; bien plus dense vers le cœur. Elle rougit ce qu'elle
    // voile (brun rouille), ne noircit que là où elle est épaisse.
    float dLat = lat - 0.2 * w * fbm(dir * 2.0 + uSeed * 0.7 + uMwDustSeed + 9.0, 3);
    float plane = exp(-dLat * dLat / (w * w * 0.3));
    float streamers = exp(-lat * lat / (w * w * 3.0));
    vec3 dq = dir + uMwDustSeed;
    vec3 q = dir * 4.5 + uSeed * 0.4 + uMwDustSeed + 0.22 * vec3(fbm(dq * 3.0 + 1.7, 3), fbm(dq * 3.0 + 8.3, 3), fbm(dq * 3.0 + 4.1, 3));
    float smoke = fbm(q, 6) * 0.5 + 0.5;
    float lace = ridged(q * 2.3, 5, 0.3);
    float tau = plane * (2.6 * smoothstep(0.48, 0.68, smoke) + 1.2 * smoothstep(0.55, 0.8, lace))
      + streamers * 1.4 * smoothstep(0.62, 0.85, smoke);
    // Bords déchiquetés à petite échelle (sinon des éclats lisses de près).
    tau *= 0.45 + 1.1 * (fbm(dir * 40.0 + uSeed * 4.3 + uMwDustSeed, 4) * 0.5 + 0.5);
    tau *= uMwDust * 1.5 * (0.3 + 0.7 * inner);
    vec3 ext = exp(-tau * vec3(0.7, 1.0, 1.5));

    // Régions HII : petits nœuds roses dans le plan.
    float hii = smoothstep(0.8, 0.93, fbm(dir * 28.0 + uSeed * 5.1, 3) * 0.5 + 0.5) * plane * (0.4 + 0.6 * inner);

    vec3 discColor = mix(uMwColor, uMwCoreColor, 0.6 * inner * inner);
    vec3 light = discColor * (disc * clouds + glow * 0.1)
      + uMwCoreColor * bulge * uMwCore * (0.8 + 0.4 * c2) * 3.5
      + vec3(1.0, 0.3, 0.55) * hii * clouds * 0.6;
    col += light * ext * uMwIntensity * 0.22;
    trans *= mix(1.0, ext.g, 0.92);
  }

  if (uNebAmount > 0.0) {
    vec3 p = dir * (1.6 / uNebScale) + uSeed * 0.37 + 50.0;
    float region = fbm(p * 0.45, 4) * 0.5 + 0.5;
    float mask = smoothstep(1.0 - uNebAmount * 0.75, 1.2 - uNebAmount * 0.75, region + 0.1);
    if (mask > 0.0) {
      vec3 q = p + uNebTurbulence * 0.6 * vec3(fbm(p + 1.7, 5), fbm(p + 8.3, 5), fbm(p + 4.1, 5));
      vec3 q2 = q + uNebTurbulence * 0.25 * vec3(fbm(q * 2.0 + 3.0, 4), fbm(q * 2.0 + 11.0, 4), fbm(q * 2.0 + 7.0, 4));
      // Trois échelles : halo diffus, nuages, filaments (seulement là où il y a du gaz).
      float glow = fbm(q * 0.6, 5) * 0.5 + 0.5;
      float soft = fbm(q2, 7) * 0.5 + 0.5;
      float cloud = smoothstep(0.35, 0.9, soft);
      float wisp = pow(ridged(q2 * 2.2, 6, 0.25), 3.0) * smoothstep(0.35, 0.7, soft);
      float dens = mask * (0.3 * glow * glow + cloud * (1.0 - 0.5 * uNebWisps) + wisp * uNebWisps * 0.7);
      dens *= 0.8 + 0.4 * (fbm(q2 * 7.0, 3) * 0.5 + 0.5);
      float hue = fbm(q * 0.7 + 20.0, 4) * 0.5 + 0.5;
      vec3 gas = mix(uNeb1, uNeb2, smoothstep(0.35, 0.65, hue));
      gas = mix(gas, uNeb3, smoothstep(0.8, 1.3, dens) * 0.7);
      vec3 emission = gas * dens * uNebBrightness * 0.8;
      float dust = uNebDust * smoothstep(0.56, 0.7, fbm(q2 * 1.2 + 40.0, 6) * 0.5 + 0.5) * clamp(mask * 1.5, 0.0, 1.0);
      col = col * (1.0 - 0.85 * dust) + emission * (1.0 - 0.85 * dust);
      trans *= 1.0 - 0.9 * dust;
    }
  }

  col += galaxies(dir) * trans;
  return vec4(col, trans);
}

// ---------------------------------------------------------------- étoiles

vec3 starColor(float t) {
  vec3 red = vec3(1.0, 0.6, 0.36);
  vec3 white = vec3(1.0, 0.96, 0.92);
  vec3 blue = vec3(0.66, 0.77, 1.0);
  vec3 c = t < 0.5 ? mix(red, white, t * 2.0) : mix(white, blue, (t - 0.5) * 2.0);
  return mix(white, c, uStarColors);
}

// Une étoile au plus par cellule d'une grille 3D, placée n'importe où dans sa cellule (pas
// seulement au centre, sinon la grille se devine). On ne garde que celles dont la projection sur
// la sphère retombe dans leur cellule : chaque étoile n'existe qu'une fois.
vec3 starInCell(vec3 dir, vec3 cell, float cells, float prob, float sigma, float seed, bool bright) {
  vec3 r = hash33(cell + seed);
  if (r.x > prob) return vec3(0.0);
  vec3 sp = normalize(cell + hash33(cell + seed + 19.19));
  if (any(notEqual(floor(sp * cells), cell))) return vec3(0.0);
  float d = length(dir - sp);
  // Loi de puissance : une immense majorité d'étoiles faibles, quelques-unes très brillantes.
  float b = bright ? 0.5 + 30.0 * pow(r.y, 5.0) : 0.012 + 0.7 * pow(r.y, 9.0);
  float core = exp(-d * d / (2.0 * sigma * sigma));
  // Halo : son étendue et son intensité croissent avec le réglage (avant : 5 sigma fixes, le
  // curseur changeait à peine l'image). Il s'éteint en douceur avant une cellule (1/40) : le
  // voisinage 3x3x3 trouve toute étoile à cette distance, donc jamais de bord coupé.
  // Profil d'éblouissement (pic au centre, longue traîne) : une exponentielle saturait en disque plat.
  float hr = min(sigma * (2.0 + 22.0 * uStarGlow), 0.005);
  float fade = 1.0 - smoothstep(0.012, 0.024, d);
  float halo = bright ? uStarGlow * b * 0.035 * hr * hr / (d * d + hr * hr) * fade : 0.0;
  return starColor(r.z) * (b * core + halo);
}

// Rotation propre à chaque couche : les grilles ne sont alignées ni sur les axes ni entre elles.
mat3 layerRotation(float seed) {
  vec3 a = (hash33(vec3(seed, seed * 1.7, 3.1) + uSeed) * 2.0 - 1.0) * SKY_PI;
  float cx = cos(a.x), sx = sin(a.x), cy = cos(a.y), sy = sin(a.y), cz = cos(a.z), sz = sin(a.z);
  return mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx) * mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy) * mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
}

// Couche d'étoiles faibles : les 2 × 2 × 2 cellules autour du point, pour qu'une étoile
// proche du bord de sa cellule soit dessinée entière.
vec3 starLayer(vec3 dir, float cells, float prob, float sigma, float seed) {
  vec3 d = layerRotation(seed) * dir;
  vec3 base = floor(d * cells - 0.5);
  vec3 col = vec3(0.0);
  for (int x = 0; x <= 1; x++)
  for (int y = 0; y <= 1; y++)
  for (int z = 0; z <= 1; z++)
    col += starInCell(d, base + vec3(x, y, z), cells, prob, sigma, seed, false);
  return col;
}

vec3 stars(vec3 dir, float pixelAngle) {
  if (uStarDensity <= 0.0) return vec3(0.0);
  float sigma = pixelAngle * 0.6 * uStarSize;
  float boost = 1.0 + 4.0 * milkyWayBand(dir) * min(uMwIntensity * 1.5, 1.0);
  vec3 col = vec3(0.0);

  // Couche des étoiles brillantes, peu nombreuses, avec halo : voisinage 3x3x3.
  {
    float cells = 40.0;
    vec3 d = layerRotation(1.0) * dir;
    vec3 c = floor(d * cells);
    for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
    for (int z = -1; z <= 1; z++)
      col += starInCell(d, c + vec3(x, y, z), cells, 0.05 * uStarDensity, sigma, 0.0, true);
  }
  // Couches faibles. Tailles de cellule fixes : les étoiles ne bougent pas avec le zoom ni la résolution.
  // (Même nombre d'étoiles qu'avant à densité égale ; une cellule fait au moins deux fois la taille d'une étoile.)
  col += starLayer(dir, 180.0, min(1.0, 0.5 * uStarDensity * boost), sigma, 7.0);
  col += 0.5 * starLayer(dir, 360.0, min(1.0, 0.14 * uStarDensity * boost), sigma, 13.0);
  return col * uStarBrightness;
}

// ---------------------------------------------------------------- utilitaires

vec2 equirectUv(vec3 dir) {
  float u = atan(dir.z, -dir.x) / (2.0 * SKY_PI);
  return vec2(fract(u), 1.0 - acos(clamp(dir.y, -1.0, 1.0)) / SKY_PI);
}
