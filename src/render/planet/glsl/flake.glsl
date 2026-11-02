// Villes flottantes en flocons : partagé par le précalcul (surface.frag, emprise douce de loin) et par
// l'affichage (ringShadow.ts, îlots nets de près). Nécessite noise.glsl (hash33).
//
// Chaque ville est un réseau d'îlots hexagonaux sur une grille hexagonale fixe (elle ne glisse pas quand le
// curseur bouge) : un cœur, six bras, et des branches parallèles aux bras voisins, comme un flocon de neige.
// Chaque îlot a son ordre de naissance (distance le long du bras, puis le long de la branche) : quand la ville
// grandit, les îlots apparaissent un à un vers l'extérieur, et chacun grossit en naissant.

const int FLAKE_SITES = 96;

// Ville i : vraie si elle existe ; S = pas de la grille (radians), L = croissance (en îlots le long d'un bras),
// depth = profondeur dans la brume (0 = au-dessus des nuages), h = tirages propres à la ville.
bool flakeCity(int i, vec3 c, float amount, float metro, vec3 seed, out float S, out float L, out float depth, out vec3 h) {
  S = 0.0; L = 0.0; depth = 0.0; h = vec3(0.0);
  float birth = 0.6 * pow(float(i) / 50.0, 1.5);
  if (amount <= birth || abs(c.y) > 0.85) return false;
  h = hash33(seed + float(i) * 7.31);
  depth = h.x * h.x;
  float grow = amount - birth;
  // Rayon final de la ville (comme les lanternes de nuit) ; la grille garde ce pas quelle que soit la croissance.
  float rmax = (0.006 + 0.016 * metro) * 1.6;
  S = rmax / 10.5;
  L = 0.6 + 10.0 * smoothstep(0.0, 0.6, grow);
  return true;
}

const vec2 FLAKE_NEIGHBOURS[7] = vec2[7](vec2(0.0), vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(-1.0, 1.0), vec2(-1.0, 0.0), vec2(0.0, -1.0), vec2(1.0, -1.0));

// Rotation axiale de 60° sur la grille hexagonale.
vec2 flakeTurn(vec2 a) { return vec2(-a.y, a.x + a.y); }

// Facteur de croissance du bras k (0 à 5) d'une ville : bras inégaux, le flocon n'est pas parfait.
float flakeArm(float k, vec3 h) { return 0.6 + 0.6 * fract(sin(k * 12.9898 + h.x * 78.233) * 43758.5453); }
// Tirage propre à une branche (position x0 sur le bras k).
float flakeTwig(float k, float x0, vec3 h) { return fract(sin(k * 7.13 + x0 * 3.71 + h.z * 51.7) * 43758.5453); }

// Ordre de naissance d'un îlot (coordonnées axiales i le long d'un bras, j le long de la direction à 60°), ou
// une valeur énorme s'il n'appartient pas au flocon. Bras de longueurs inégales ; chaque branche a sa longueur,
// et certaines manquent ; `period` : écart des branches le long d'un bras.
float flakeBirth(vec2 ax, float period, float ratio, vec3 h) {
  if (ax == vec2(0.0)) return 0.0;
  // Ramené dans le secteur [0°, 60°) : i > 0, j ≥ 0 ; k = numéro du bras du secteur.
  float k = 0.0;
  for (int t = 0; t < 6; t++) {
    if (ax.x > 0.0 && ax.y >= 0.0) break;
    ax = flakeTurn(ax);
    k += 1.0;
  }
  float i = ax.x, j = ax.y;
  // Cœur : les îlots au contact du centre.
  if (i + j <= 1.0) return 1.0;
  float armA = flakeArm(k, h), armB = flakeArm(mod(k + 5.0, 6.0), h);
  float best = 1e9;
  // Bras : le long de l'axe (un bras lent naît plus tard à chaque pas).
  if (j == 0.0) best = i / armA;
  // Branche partant du bras à la position i, vers +60° (parallèle au bras voisin).
  if (mod(i, period) == 0.0 && i >= period) {
    float tw = flakeTwig(k, i, h);
    float len = tw < 0.2 ? 0.0 : floor(ratio * (0.5 + tw) * i);
    if (j <= len) best = min(best, (i + j * 0.9) / armA);
  }
  // Branche symétrique, partie du bras voisin (à 60°) à la position i + j, vers -60°.
  float x0 = i + j;
  if (mod(x0, period) == 0.0 && x0 >= period && j >= 1.0) {
    float tw = flakeTwig(k + 0.5, x0, h);
    float len = tw < 0.2 ? 0.0 : floor(ratio * (0.5 + tw) * x0);
    if (i <= len) best = min(best, (x0 + i * 0.9) / armB);
  }
  return best;
}

// Part couverte par la ville (centre c, pas S, croissance L) au point dir ; aa : flou en radians.
// id : tirages de l'îlot (teinte) ; local : position dans le repère de l'îlot (en unités de S) pour le détail.
// Îlots alignés sur la grille, à espacement constant : au cœur, ils se touchent (un maillage étanche, une grande
// plate-forme d'un seul tenant qui s'élargit avec la ville) ; sur les bras, ils sont séparés par une passe
// toujours de la même largeur. Irrégularités : bras et branches inégaux, quelques îlots absents.
float flakeCover(vec3 dir, vec3 c, float S, float L, vec3 h, float aa, out vec3 id, out vec2 local) {
  id = vec3(0.0); local = vec2(0.0);
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), c) + vec3(0.0, 0.0, 1e-4));
  vec3 north = cross(c, east);
  vec3 d = dir - c;
  vec2 l = vec2(dot(d, east), dot(d, north)) / S;
  float a = h.y * 1.0472;
  l = mat2(cos(a), -sin(a), sin(a), cos(a)) * l;
  if (dot(l, l) > (L * 1.3 + 3.0) * (L * 1.3 + 3.0)) return 0.0;
  // Hexagone le plus proche.
  float q = l.x - l.y * 0.57735, r = l.y * 1.1547;
  vec3 cube = vec3(q, r, -q - r), rc = floor(cube + 0.5), df = abs(rc - cube);
  if (df.x > df.y && df.x > df.z) rc.x = -rc.y - rc.z;
  else if (df.y > df.z) rc.y = -rc.x - rc.z;
  float period = h.z < 0.5 ? 2.0 : 3.0;
  float ratio = 0.45 + 0.3 * fract(h.z * 7.0);
  float cover = 0.0;
  // L'îlot de l'hexagone et ses voisins (un îlot grossi ou décalé peut déborder un peu).
  for (int k = 0; k < 7; k++) {
    vec2 ax = rc.xy + FLAKE_NEIGHBOURS[k];
    // Cœur : hexagones à moins de coreR pas du centre, il s'élargit avec la ville.
    float ring = max(max(abs(ax.x), abs(ax.y)), abs(ax.x + ax.y));
    float coreR = 1.0 + floor(min(L, 9.0) / 3.5);
    bool core = ring <= coreR;
    float born = core ? ring * 1.6 : flakeBirth(ax, period, ratio, h);
    if (born > L) continue;
    vec3 hi = hash33(vec3(ax, h.x * 31.0));
    // Quelques îlots absents hors du cœur.
    if (!core && born > 1.5 && hi.z > 0.86) continue;
    vec2 center = vec2(ax.x + 0.5 * ax.y, 0.866 * ax.y);
    // Cœur : îlots jointifs (0,5 = demi-pas, un rien de plus pour fermer les joints) ; bras : passe constante.
    // Un îlot qui naît grossit jusqu'à sa taille.
    float size = (core ? 0.505 : 0.38) * smoothstep(born - 0.2, born + 0.8, L);
    vec2 p = l - center;
    // Hexagone à pointe en haut.
    vec2 m = abs(p);
    float dist = max(m.x, m.x * 0.5 + m.y * 0.866);
    float e = aa / S;
    float kk = smoothstep(size + e, size - e, dist);
    if (kk > cover) {
      cover = kk;
      id = hi;
      local = p / max(size, 1e-3);
    }
  }
  return cover;
}
