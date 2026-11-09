import * as THREE from 'three';
import noiseSrc from '../glsl/noise.glsl?raw';
import { RING_GLSL, type RingShadowUniforms } from './ringShadow.ts';

/** Sphère englobante de la coque (rayon de la planète = 1) : la coque elle-même est calculée dans le shader. */
const BOUND = 1.03;
/** Base des nuages volumétriques. */
const BASE = 1.003;

const VERTEX = /* glsl */ `
varying vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/**
 * Nuages volumétriques : lancer de rayons dans une coque autour de la planète (repère de la couche des
 * nuages, rayon de la planète = 1). La densité vient de la couverture précalculée (carte des nuages) : plus
 * elle est forte, plus la colonne monte haut ; un bruit 3D sculpte les bourgeons, surtout en haut et sur les
 * bords. Lumière : quelques pas vers le soleil (ombre propre), diffusion multiple approchée par trois
 * « octaves » (Frostbite / Hillaire : chacune moins atténuée, moins orientée), diffusion vers l'avant
 * (contre-jour), lumière du ciel, ombre de la planète et des anneaux, rougeur du couchant, lueur des villes
 * la nuit. Couleur prémultipliée.
 */
const FRAGMENT = /* glsl */ `
${RING_GLSL}
${noiseSrc}
uniform sampler2D uCloudMap, uCityMap;
uniform vec3 uCam, uSunL, uCloudCol, uSunRad, uSkyFill;
uniform float uR0, uR1, uDensity, uFreq, uSunset, uCityIntensity, uCloudTurn, uAerial, uAtmTop;
uniform mat4 uModel;
varying vec3 vLocal;
const float PI = 3.14159265359;
// Variante allégée en qualité basse (\`VOLUME_LITE\`, petites machines) : moins de pas le long du rayon et
// vers le soleil, moins d'octaves fines.
#ifdef VOLUME_LITE
const int MAX_STEPS = 32;
const float MIN_STEPS = 16.0;
const int LIGHT_STEPS = 2;
const int VIEW_OCTAVES = 3;
#else
const int MAX_STEPS = 64;
const float MIN_STEPS = 24.0;
const int LIGHT_STEPS = 4;
const int VIEW_OCTAVES = 5;
#endif

vec2 uvOfDir(vec3 d) {
  return vec2(fract(atan(d.z, -d.x) / 6.28318530718), 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359);
}
vec2 raySphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
float hg(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5));
}
float coverage(vec3 d) { return textureLod(uCloudMap, uvOfDir(d), 0.0).a; }
// Taille d'un pixel dans la coque (unités de la planète) : les octaves plus fines que quelques pixels
// s'effacent (de loin, elles fourmillaient).
float gPx = 0.0;
float octave(float wave) { return clamp(log2(wave / (6.0 * gPx)), 0.0, 1.0); }

// Densité (0 à 1) au point p. \`octaves\` : nombre d'octaves fines des bourgeons (coûteuses : toutes pour le
// rayon de vue, deux pour les pas vers le soleil, qui donnent aux bourgeons leurs ombres).
float density(vec3 p, float cov, int octaves) {
  float h = (length(p) - uR0) / (uR1 - uR0);
  if (h <= 0.0 || h >= 1.0 || cov < 0.08) return 0.0;
  vec3 q = p * uFreq;
  float w = 1.0 / uFreq;
  // Tours : la hauteur varie d'une tour à l'autre (sinon, un plateau uniforme).
  vec3 dp = normalize(p) * uFreq;
  float towers = 0.5 + 0.5 * (0.65 * octave(w / 0.3) * snoise(dp * 0.3 + 3.0) + 0.35 * octave(w / 0.83) * snoise(dp * 0.83 + 9.0));
  // Bourgeons : une échelle large (sinon, des taches régulières), puis des octaves de plus en plus fines
  // tant qu'elles couvrent au moins six pixels (de près, le nuage restait flou).
  float n = 0.4 * octave(w * 2.2) * snoise(q * 0.45 + 21.0);
  float amp = 0.38, wave = w;
  vec3 r = q;
  for (int o = 0; o < 5; o++) {
    if (o >= octaves) break;
    float v = octave(wave);
    if (v <= 0.0) break;
    n += amp * v * snoise(r);
    r = r * 2.17 + 7.0; wave /= 2.17; amp *= 0.5;
  }
  float billow = 0.5 + 0.5 * n;
  // Sommet : selon la couverture et la tour, puis bosselé par les bourgeons partout (choux-fleurs), sans
  // percer les nappes denses.
  float top = (0.2 + 0.8 * pow(cov, 0.8)) * (0.55 + 0.45 * towers) * (0.7 + 0.5 * billow);
  // Bords doux ; les faibles valeurs de la carte (traînes) ne font pas de voile sur toute la planète.
  float dens = smoothstep(0.05, 0.65, cov) * smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(top * 0.55, top, h));
  // Érosion des bords et du haut (filaments, trous entre bourgeons), pas du cœur d'une nappe dense.
  float erode = 0.5 * (0.5 + 0.5 * h) * (1.15 - smoothstep(0.4, 0.95, cov));
  dens = clamp((dens - (1.0 - billow) * erode) / (1.0 - 0.6 * erode), 0.0, 1.0);
  return dens * dens;
}

void main() {
  vec3 ro = uCam;
  vec3 rd = normalize(vLocal - uCam);
  // Dérivées hors de toute condition.
  gPx = max(length(dFdx(vLocal)), length(dFdy(vLocal)));
  vec2 outer = raySphere(ro, rd, uR1);
  if (outer.y <= 0.0) discard;
  float t0 = max(outer.x, 0.0), t1 = outer.y;
  // Arrêt au sol, ou au bas de la coque.
  vec2 ground = raySphere(ro, rd, uR0);
  if (ground.x > 0.0) t1 = min(t1, ground.x);
  float len = t1 - t0;
  if (len <= 0.0) discard;
  int n = int(clamp(len / ((uR1 - uR0) / 16.0), MIN_STEPS, float(MAX_STEPS)));
  float dt = len / float(n);
  // Décalage par pixel (bruit entrelacé) : pas de strates.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float cosA = dot(rd, uSunL);
  // Entrée dans l'atmosphère : la brume ne compte que le trajet dans l'air.
  float tAir = max(raySphere(ro, rd, uAtmTop).x, 0.0);
  vec3 sum = vec3(0.0);
  float T = 1.0;
  float lightStep = (uR1 - uR0) * 0.22;
  for (int i = 0; i < MAX_STEPS; i++) {
    if (i >= n) break;
    vec3 p = ro + rd * (t0 + (float(i) + jitter) * dt);
    vec3 d = normalize(p);
    float cov = coverage(d);
    if (cov < 0.08) continue;
    float dens = density(p, cov, VIEW_OCTAVES);
    if (dens <= 0.0) continue;
    float sigma = dens * uDensity;
    float up = dot(d, uSunL);
    // Ombre de la planète (approchée par la hauteur du soleil).
    float sunVis = smoothstep(-0.05, 0.03, up);
    vec3 light = vec3(0.0);
    if (sunVis > 0.0) {
      // Pas vers le soleil, plus longs quand il est bas.
      float ls = lightStep / max(up, 0.25) * 4.0 / float(LIGHT_STEPS);
      float tau = 0.0;
      for (int j = 0; j < LIGHT_STEPS; j++) {
        vec3 q = p + uSunL * ls * (float(j) + 0.5);
        tau += density(q, coverage(normalize(q)), 2) * ls;
      }
      tau *= uDensity;
      // Diffusion multiple : trois octaves, chacune moins atténuée et moins orientée.
      float s = 0.0, a = 1.0, b = 1.0, c = 1.0;
      for (int k = 0; k < 3; k++) {
        s += a * exp(-b * tau) * mix(hg(cosA, 0.5 * c), hg(cosA, -0.2 * c), 0.25);
        a *= 0.5; b *= 0.4; c *= 0.5;
      }
      vec3 tint = mix(vec3(1.0), vec3(1.0, 0.55, 0.3), uSunset * (1.0 - smoothstep(0.0, 0.3, up)));
      light = uSunRad * tint * sunVis * s * 4.0 * PI * 0.24;
    }
    // Lumière du ciel, plus forte en haut des nuages ; lueur des villes en dessous, la nuit.
    float h = (length(p) - uR0) / (uR1 - uR0);
    light += uSkyFill * uSunRad * (0.15 + 0.35 * h) * smoothstep(-0.1, 0.3, up);
    // La nuit, un faible clair de ciel (comme les couches) : on devine les nuages.
    light += vec3(0.006, 0.0075, 0.011) * (1.0 - sunVis);
    if (uCityIntensity > 0.0) {
      float cc = cos(uCloudTurn), ss = sin(uCloudTurn);
      vec3 g = vec3(cc * d.x + ss * d.z, d.y, -ss * d.x + cc * d.z);
      vec4 city = textureLod(uCityMap, uvOfDir(g), 4.0);
      light += city.rgb * city.a * uCityIntensity * 0.35 * (1.0 - h) * (1.0 - sunVis);
    }
    // Brume : vu de loin (vers l'horizon, sur la tranche), le nuage s'éteint dans l'atmosphère, qui
    // ajoute ensuite sa propre lumière. Sans elle, l'horizon et le bord de la planète étaient éblouissants.
    float haze = exp(-uAerial * max(t0 + (float(i) + jitter) * dt - tAir, 0.0));
    // Intégration sur le pas (énergie conservée).
    float tr = exp(-sigma * dt);
    sum += T * uCloudCol * light * (1.0 - tr) * haze;
    T *= tr;
    if (T < 0.01) break;
  }
  if (T > 0.999) discard;
  // Ombre des anneaux, au milieu du trajet dans la coque.
  vec3 mid = (uModel * vec4(ro + rd * (t0 + 0.5 * len), 1.0)).xyz;
  sum *= ringTransmit(mid, uRingSunDir, 1e9, 0.92);
  gl_FragColor = vec4(sum, 1.0 - T);
}`;

/** Nuages volumétriques d'une planète (à placer dans le repère de la couche des nuages). */
export class CloudVolume extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  private readonly inverse = new THREE.Matrix4();

  /** Qualité basse : variante allégée du shader (recompilé seulement si elle change). */
  setLite(on: boolean) {
    const m = this.material;
    if (on === 'VOLUME_LITE' in m.defines) return;
    if (on) m.defines.VOLUME_LITE = '';
    else delete m.defines.VOLUME_LITE;
    m.needsUpdate = true;
  }

  constructor(ring: RingShadowUniforms) {
    super(
      new THREE.SphereGeometry(BOUND, 128, 64),
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          ...ring,
          uCam: { value: new THREE.Vector3() },
          uSunL: { value: new THREE.Vector3(1, 0, 0) },
          uCloudCol: { value: new THREE.Color(1, 1, 1) },
          uSunRad: { value: new THREE.Color(3.2, 3.2, 3.2) },
          uR0: { value: BASE },
          uR1: { value: BASE + 0.01 },
          uDensity: { value: 600 },
          uAerial: { value: 0 },
          uAtmTop: { value: 1.05 },
          uFreq: { value: 250 },
          uModel: { value: new THREE.Matrix4() },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.renderOrder = 1;
    this.visible = false;
    // Caméra et soleil dans le repère de la coque, pour chaque rendu (affichage comme captures). Caméra dans la
    // coque : face arrière sans test de profondeur.
    this.onBeforeRender = (_r, _s, camera) => {
      const u = this.material.uniforms;
      this.inverse.copy(this.matrixWorld).invert();
      u.uCam.value.copy(camera.getWorldPosition(new THREE.Vector3())).applyMatrix4(this.inverse);
      u.uSunL.value.copy(ring.uRingSunDir.value).transformDirection(this.inverse);
      u.uModel.value.copy(this.matrixWorld);
      const inside = u.uCam.value.length() < BOUND * 1.001;
      this.material.side = inside ? THREE.BackSide : THREE.FrontSide;
      this.material.depthTest = !inside;
    };
  }

  /** Réglages : épaisseur (0 à 1), taille des systèmes nuageux, couleur des nuages et de la lumière. */
  set(thickness: number, size: number, color: string, sun: THREE.Color, atmosphere: number, atmosphereTop: number) {
    const u = this.material.uniforms;
    // Extinction par l'atmosphère, par rayon de planète parcouru dans l'air (0 sans atmosphère).
    u.uAerial.value = 4 * atmosphere;
    u.uAtmTop.value = atmosphereTop;
    u.uR0.value = BASE;
    u.uR1.value = BASE + 0.005 + 0.012 * thickness;
    u.uFreq.value = 180 / Math.max(size, 0.3);
    u.uCloudCol.value.set(color);
    u.uSunRad.value.copy(sun);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
