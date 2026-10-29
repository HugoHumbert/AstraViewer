// Galaxie en volume : lancer de rayons dans une boîte englobante (repère de la galaxie, y = axe).
// Disque : cartes vues de dessus (uMapYoung, uMapOld) étalées en hauteur par un profil exponentiel ; bulbe, barre et
// elliptique sont analytiques. La poussière absorbe (bandes sombres, surtout vue par la tranche).

//#vertex
varying vec3 vLocal;
uniform vec3 uBound;
void main() {
  // Boîte unité agrandie à la boîte englobante : coordonnées de la galaxie.
  vLocal = position * uBound;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}

//#fragment
varying vec3 vLocal;
uniform sampler2D uMapYoung, uMapOld;
uniform vec3 uCamLocal;
uniform vec3 uBound;
uniform int uShape;
uniform int uSteps;
uniform float uH, uBulgeR, uCoreBright, uBarLen, uBarW, uFlatten, uConc, uBright, uTime;
uniform vec3 uCoreColor, uOld, uDustColor;

const int MAX_STEPS = 192;
const float MAP_HALF = 1.25;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Intégrale de exp(-|y|/h) / (2h) le long d'un segment de longueur `ds` allant de la hauteur ya à yb.
float layerF(float y, float h) {
  return sign(y) * (1.0 - exp(-abs(y) / h)) * 0.5;
}
float layer(float ya, float yb, float h, float ds) {
  float dy = yb - ya;
  if (abs(dy) < 1e-5 * ds + 1e-7) return exp(-abs(ya) / h) / (2.0 * h) * ds;
  return (layerF(yb, h) - layerF(ya, h)) / dy * ds;
}

void main() {
  vec3 ro = uCamLocal;
  vec3 rd = normalize(vLocal - ro);
  // Entrée et sortie de la boîte.
  vec3 inv = 1.0 / rd;
  vec3 t0s = (-uBound - ro) * inv;
  vec3 t1s = (uBound - ro) * inv;
  vec3 tmin = min(t0s, t1s);
  vec3 tmax = max(t0s, t1s);
  float t0 = max(max(max(tmin.x, tmin.y), tmin.z), 0.0);
  float t1 = min(min(tmax.x, tmax.y), tmax.z);
  if (t1 <= t0) discard;

  float jitter = hash12(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0);
  vec3 col = vec3(0.0);
  vec3 T = vec3(1.0);
  // La poussière rougit la lumière qui la traverse : absorption plus forte dans le bleu.
  vec3 sigma = 6.0 * (vec3(1.15) - 0.6 * uDustColor / max(max(uDustColor.r, max(uDustColor.g, uDustColor.b)), 0.01));
  bool disk = uShape != 2;

  // Pas répartis en trois tronçons : avant la bande du disque, dans la bande (70 % des pas : la
  // couche est fine, un pas trop long y étalait les détails le long du rayon), après la bande.
  float band = uH * 1.5 * 5.0;
  float tA = t1;
  float tB = t1;
  if (disk) {
    if (abs(rd.y) > 1e-6) {
      float ta = (-band - ro.y) / rd.y;
      float tb = (band - ro.y) / rd.y;
      tA = clamp(min(ta, tb), t0, t1);
      tB = clamp(max(ta, tb), t0, t1);
    } else if (abs(ro.y) < band) {
      tA = t0;
    }
  }
  int nBand = tB > tA ? int(float(uSteps) * 0.7) : 0;
  int nOut = uSteps - nBand;
  float before = tA - t0;
  float after = t1 - tB;
  int n1 = before + after > 0.0 ? int(floor(float(nOut) * before / (before + after) + 0.5)) : 0;
  int n3 = nOut - n1;

  for (int i = 0; i < MAX_STEPS; i++) {
    if (i >= uSteps) break;
    float s0, len;
    int k, n;
    if (i < n1) { s0 = t0; len = before; k = i; n = n1; }
    else if (i < n1 + nBand) { s0 = tA; len = tB - tA; k = i - n1; n = nBand; }
    else { s0 = tB; len = after; k = i - n1 - nBand; n = n3; }
    float dt = len / float(max(n, 1));
    float sa = s0 + float(k) * dt;
    float sb = sa + dt;
    vec3 pa = ro + rd * sa;
    vec3 pb = ro + rd * sb;
    // Point du pas pour les parties lisses (bulbe, barre, elliptique), tiré au hasard : pas de bandes.
    vec3 p = mix(pa, pb, jitter);
    vec3 em = vec3(0.0);
    float tau = 0.0;
    if (disk) {
      // Disque mince : son profil vertical est intégré exactement sur le pas (sinon une couche plus
      // fine que le pas était ratée, poussière comprise). La carte est lue là où le rayon est le plus
      // près du plan (traversée du plan, ou extrémité la plus basse).
      vec3 pm = abs(pa.y) < abs(pb.y) ? pa : pb;
      if (pa.y * pb.y < 0.0) pm = mix(pa, pb, pa.y / (pa.y - pb.y));
      float r = length(pm.xz);
      float h = uH * (1.0 + 0.5 * smoothstep(0.3, 1.0, r));
      vec2 uv = pm.xz / (2.0 * MAP_HALF) + 0.5;
      vec4 young = textureLod(uMapYoung, uv, 0.0);
      vec3 old = textureLod(uMapOld, uv, 0.0).rgb;
      // Vieilles étoiles dans le disque épais ; étoiles jeunes et nébuleuses dans une couche mince, enveloppée
      // par la poussière (plus mince encore, elle ne se voyait pas par la tranche).
      em += old * layer(pa.y, pb.y, h, sb - sa) + young.rgb * layer(pa.y, pb.y, h * 0.3, sb - sa);
      tau += young.a * layer(pa.y, pb.y, h * 0.6, sb - sa);
      // Bulbe aplati, de profil de Sérsic.
      vec3 qb = p / vec3(uBulgeR, uBulgeR * 0.7, uBulgeR);
      em += uCoreColor * uCoreBright * exp(-3.0 * sqrt(length(qb))) * 1.6 / uBulgeR * (sb - sa);
      if (uShape == 1) {
        // Barre : un peu plus épaisse que le disque (elle est aussi dans la carte).
        vec3 qq = vec3(p.x / uBarLen, p.y / (uBarW * 0.6), p.z / uBarW);
        em += mix(uCoreColor, uOld, 0.3) * exp(-dot(qq, qq) * 2.0) * uCoreBright * 0.35 / uBarW * (sb - sa);
      }
    } else {
      // Elliptique : ellipsoïde d'étoiles vieilles, profil de Sérsic (n = 2), sans poussière.
      vec3 q = p / vec3(1.0, 1.0 - uFlatten, 1.0);
      float rr = length(q);
      float re = 0.12 + 0.3 * (1.0 - uConc);
      float d = exp(-3.67 * (sqrt(rr / re) - 1.0)) * (1.0 - smoothstep(0.8, 1.15, rr));
      em += mix(uOld, uCoreColor, 0.6) * d * 0.16 * (1.0 + uCoreBright) * (sb - sa);
    }
    // Émission répartie sur le pas : à moitié devant la poussière du pas.
    vec3 Tstep = exp(-sigma * tau);
    col += T * (1.0 + Tstep) * 0.5 * em * uBright;
    T *= Tstep;
    if (max(T.r, max(T.g, T.b)) < 0.01) break;
  }
  float alpha = 1.0 - (T.r + T.g + T.b) / 3.0;
  gl_FragColor = vec4(col, alpha);
}
