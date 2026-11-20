import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { MAX_COC, SCENE_UNIT_MM, SENSOR_HEIGHT_MM, focalFromFov, type PhotoSettings } from '../../../shared/photo.ts';

/** Anneaux du noyau de flou au plus (6 k échantillons sur l'anneau k). */
const MAX_RINGS = 8;
/** Hauteur de travail au plus (exports) : le flou est calculé à demi-résolution, au plus à cette hauteur. */
const MAX_WORK_HEIGHT = 1440;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Commun aux passes : distance d'après la profondeur, cercle de flou (même formule que `cocPixels`).
 * Distances en inverses (1 / unité) : l'infini (fond, ciel) vaut 0.
 */
const COMMON = /* glsl */ `
uniform sampler2D tDepth;
uniform sampler2D tFocus;
uniform float uNear, uFar;
uniform float uFocalMm, uPupilMm, uCocScale, uMaxCoc;
varying vec2 vUv;

float invDistance(float d) {
  if (d >= 0.999999) return 0.0;
  float viewZ = (uNear * uFar) / ((uFar - uNear) * d - uFar);
  return 1.0 / max(-viewZ, 1e-6);
}

// Cercle de flou en pixels de travail, signé : > 0 derrière le plan de netteté.
float coc(float invZ) {
  float f = uFocalMm;
  float iz = invZ / ${SCENE_UNIT_MM.toFixed(1)};
  float iF = min(texture2D(tFocus, vec2(0.5)).r / ${SCENE_UNIT_MM.toFixed(1)}, 0.5 / f);
  float c = uPupilMm * f * (iF - iz) / (1.0 - f * iF);
  return clamp(c * uCocScale, -uMaxCoc, uMaxCoc);
}

// Filet de sécurité (comme SanitizeShader) : le flou étalerait un pixel invalide.
vec4 safe(vec4 c) {
  bvec4 bad = equal(floatBitsToUint(c) & 0x7f800000u, uvec4(0x7f800000u));
  if (any(bad)) return vec4(0.0, 0.0, 0.0, 1.0);
  return clamp(c, 0.0, 1000.0);
}
`;

/** Mise au point automatique : inverse de la distance du plus proche objet autour du point visé, lissé. */
const FOCUS = /* glsl */ `
uniform sampler2D tDepth;
uniform sampler2D tPrev;
uniform vec2 uPoint, uSpread;
uniform float uNear, uFar, uLerp, uManual;
varying vec2 vUv;
float invDistance(float d) {
  if (d >= 0.999999) return 0.0;
  float viewZ = (uNear * uFar) / ((uFar - uNear) * d - uFar);
  return 1.0 / max(-viewZ, 1e-6);
}
void main() {
  float best = 0.0;
  for (int i = -2; i <= 2; i++)
    for (int j = -2; j <= 2; j++)
      best = max(best, invDistance(texture2D(tDepth, uPoint + vec2(float(i), float(j)) * uSpread).r));
  if (uManual > 0.0) best = uManual;
  float prev = texture2D(tPrev, vec2(0.5)).r;
  gl_FragColor = vec4(mix(prev, best, uLerp), 0.0, 0.0, 1.0);
}`;

/** Réduction à la résolution de travail : couleur moyenne et cercle de flou le plus large des quatre points. */
const PREFILTER = /* glsl */ `
${COMMON}
uniform sampler2D tColor;
uniform vec2 uStep;
void main() {
  vec3 col = vec3(0.0);
  float best = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(k == 0 || k == 2 ? -1.0 : 1.0, k < 2 ? -1.0 : 1.0) * uStep;
    col += safe(texture2D(tColor, vUv + o)).rgb;
    float c = coc(invDistance(texture2D(tDepth, vUv + o).r));
    if (abs(c) > abs(best)) best = c;
  }
  gl_FragColor = vec4(col * 0.25, best);
}`;

/**
 * Flou d'objectif par rassemblement (« scatter as gather ») : anneaux concentriques d'échantillons, déformés
 * en polygone selon les lamelles. Un voisin du fond ne s'étale pas sur un pixel plus net que lui ; un voisin
 * du premier plan s'étale par-dessus tout (bord flou d'un objet proche). Un point brillant hors de la zone de
 * netteté devient un disque (bokeh) d'autant plus pâle qu'il est grand : l'énergie se conserve.
 */
const BOKEH = /* glsl */ `
#define MAX_RINGS ${MAX_RINGS}
uniform sampler2D tPre;
uniform vec2 uTexel;
uniform float uRadius, uBlades;
uniform int uRings;
varying vec2 vUv;
const float PI = 3.14159265359;
void main() {
  vec4 c0 = texture2D(tPre, vUv);
  float coc = c0.a;
  float band = uRadius / float(uRings);
  vec3 bg = vec3(0.0), fg = vec3(0.0);
  float bgW = 0.0, fgW = 0.0, total = 0.0;
  for (int k = 0; k <= MAX_RINGS; k++) {
    if (k > uRings) break;
    int n = k == 0 ? 1 : 6 * k;
    for (int s = 0; s < 6 * MAX_RINGS; s++) {
      if (s >= n) break;
      float a = (float(s) + 0.5 * float(k % 2)) / float(n) * 2.0 * PI;
      float r = float(k) / float(uRings) * uRadius;
      // Diaphragme à lamelles : rayon ramené au bord du polygone inscrit.
      if (uBlades > 2.5) {
        float seg = 2.0 * PI / uBlades;
        r *= cos(PI / uBlades) / cos(mod(a + 0.3, seg) - seg * 0.5);
      }
      vec2 off = vec2(cos(a), sin(a)) * r;
      vec4 smp = textureLod(tPre, vUv + off * uTexel, 0.0);
      float bw = clamp((max(0.0, min(smp.a, coc)) - r + band) / band, 0.0, 1.0);
      float fw = clamp((-smp.a - r + band) / band, 0.0, 1.0);
      bg += smp.rgb * bw; bgW += bw;
      fg += smp.rgb * fw; fgW += fw;
      total += 1.0;
    }
  }
  bg = bgW > 0.0 ? bg / bgW : c0.rgb;
  fg = fgW > 0.0 ? fg / fgW : c0.rgb;
  float front = min(1.0, 2.0 * fgW / total);
  gl_FragColor = vec4(mix(bg, fg, front), front);
}`;

/** Lissage léger (filtre en tente) des trous entre les anneaux. */
const TENT = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec2 o = uTexel * 0.5;
  gl_FragColor = 0.25 * (texture2D(tSrc, vUv + vec2(-o.x, -o.y)) + texture2D(tSrc, vUv + vec2(o.x, -o.y))
    + texture2D(tSrc, vUv + vec2(-o.x, o.y)) + texture2D(tSrc, vUv + vec2(o.x, o.y)));
}`;

/** Image finale : la nette là où le flou est inférieur à un pixel de travail, le flou ailleurs. */
const COMBINE = /* glsl */ `
${COMMON}
uniform sampler2D tColor, tDof;
void main() {
  vec4 src = safe(texture2D(tColor, vUv));
  float c = coc(invDistance(texture2D(tDepth, vUv).r));
  vec4 dof = texture2D(tDof, vUv);
  float s = smoothstep(0.1, 1.0, abs(c));
  float t = s + dof.a - s * dof.a;
  gl_FragColor = vec4(mix(src.rgb, dof.rgb, t), src.a);
}`;

const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });

const halfTarget = (w = 1, h = 1) =>
  new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });

/**
 * Mise au point partagée : distance (inverse) visée, lissée d'une image à l'autre (la netteté glisse au
 * lieu de sauter). Les captures lisent celle de l'affichage : même netteté à l'écran et dans l'export.
 */
export class FocusTracker {
  // Un seul texel, lu sans interpolation : un flottant 32 bits interpolé n'est pas lisible sur la plupart des téléphones.
  private targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  private index = 0;
  private quad = new FullScreenQuad(
    material(FOCUS, {
      tDepth: { value: null }, tPrev: { value: null }, uPoint: { value: new THREE.Vector2(0.5, 0.5) }, uSpread: { value: new THREE.Vector2(0.002, 0.002) },
      uNear: { value: 0.01 }, uFar: { value: 2000 }, uLerp: { value: 1 }, uManual: { value: 0 },
    }),
  );
  private fresh = true;

  get texture(): THREE.Texture {
    return this.targets[this.index].texture;
  }

  /** La prochaine mesure s'impose sans lissage (nouvel onglet, nouveau point visé). */
  reset() {
    this.fresh = true;
  }

  update(renderer: THREE.WebGLRenderer, depth: THREE.Texture, camera: THREE.PerspectiveCamera, s: PhotoSettings, dt: number) {
    const m = this.quad.material as THREE.ShaderMaterial;
    const u = m.uniforms;
    u.tDepth.value = depth;
    u.tPrev.value = this.texture;
    u.uPoint.value.set(s.focusPoint[0], s.focusPoint[1]);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uManual.value = s.focus === 'manual' ? 1 / s.focusDistance : 0;
    u.uLerp.value = this.fresh || s.focus === 'manual' ? 1 : 1 - Math.exp(-dt * 6);
    this.fresh = false;
    this.index = 1 - this.index;
    renderer.setRenderTarget(this.targets[this.index]);
    this.quad.render(renderer);
  }

  dispose() {
    for (const t of this.targets) t.dispose();
    this.quad.dispose();
    (this.quad.material as THREE.Material).dispose();
  }
}

/**
 * Profondeur de champ (passe du composer, juste après le rendu de la scène, dont elle lit la profondeur :
 * la cible du composer doit porter une `depthTexture`). Calculée à demi-résolution (au plus 1440 lignes),
 * recomposée en pleine résolution. `focus` : mise au point propre (affichage) ou partagée (captures).
 */
export class DofPass extends Pass {
  private pre = halfTarget();
  private blur = halfTarget();
  private smooth = halfTarget();
  private work = new THREE.Vector2(1, 1);
  private full = new THREE.Vector2(1, 1);
  private common = {
    tDepth: { value: null as THREE.Texture | null }, tFocus: { value: null as THREE.Texture | null },
    uNear: { value: 0.01 }, uFar: { value: 2000 },
    uFocalMm: { value: 50 }, uPupilMm: { value: 18 }, uCocScale: { value: 1 }, uMaxCoc: { value: 10 },
  };
  private prefilter = new FullScreenQuad(material(PREFILTER, { ...this.common, tColor: { value: null }, uStep: { value: new THREE.Vector2() } }));
  private bokeh = new FullScreenQuad(
    material(BOKEH, { tPre: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 10 }, uBlades: { value: 0 }, uRings: { value: 4 } }),
  );
  private tent = new FullScreenQuad(material(TENT, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }));
  private combine = new FullScreenQuad(material(COMBINE, { ...this.common, tColor: { value: null }, tDof: { value: null } }));
  settings: PhotoSettings | null = null;
  /** Temps écoulé depuis l'image précédente (lissage de la mise au point). */
  dt = 0;
  /** Anneaux du noyau au plus (qualité d'affichage ; les captures prennent le maximum). */
  rings = MAX_RINGS;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private focus: FocusTracker,
    private ownsFocus: boolean,
  ) {
    super();
    this.needsSwap = true;
  }

  setSize(width: number, height: number) {
    this.full.set(width, height);
    const scale = Math.min(0.5, MAX_WORK_HEIGHT / height);
    this.work.set(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    for (const t of [this.pre, this.blur, this.smooth]) t.setSize(this.work.x, this.work.y);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const s = this.settings;
    const depth = readBuffer.depthTexture;
    // Sans profondeur (cible sans depthTexture), rien à faire : l'image passe telle quelle.
    this.needsSwap = !!(s && depth);
    if (!s || !depth) return;
    if (this.ownsFocus) this.focus.update(renderer, depth, this.camera, s, this.dt);

    const c = this.common;
    c.tDepth.value = depth;
    c.tFocus.value = this.focus.texture;
    c.uNear.value = this.camera.near;
    c.uFar.value = this.camera.far;
    const f = focalFromFov(this.camera.fov);
    c.uFocalMm.value = f;
    c.uPupilMm.value = f / s.aperture;
    c.uCocScale.value = this.work.y / SENSOR_HEIGHT_MM;
    const radius = Math.max(1, MAX_COC * this.work.y);
    c.uMaxCoc.value = radius;

    const pu = (this.prefilter.material as THREE.ShaderMaterial).uniforms;
    pu.tColor.value = readBuffer.texture;
    pu.uStep.value.set(0.25 / this.work.x, 0.25 / this.work.y);
    renderer.setRenderTarget(this.pre);
    this.prefilter.render(renderer);

    const bu = (this.bokeh.material as THREE.ShaderMaterial).uniforms;
    bu.tPre.value = this.pre.texture;
    bu.uTexel.value.set(1 / this.work.x, 1 / this.work.y);
    bu.uRadius.value = radius;
    bu.uBlades.value = s.blades;
    // Environ un anneau tous les 2,5 pixels de travail.
    bu.uRings.value = Math.max(2, Math.min(this.rings, Math.ceil(radius / 2.5)));
    renderer.setRenderTarget(this.blur);
    this.bokeh.render(renderer);

    const tu = (this.tent.material as THREE.ShaderMaterial).uniforms;
    tu.tSrc.value = this.blur.texture;
    tu.uTexel.value.set(1 / this.work.x, 1 / this.work.y);
    renderer.setRenderTarget(this.smooth);
    this.tent.render(renderer);

    const cu = (this.combine.material as THREE.ShaderMaterial).uniforms;
    cu.tColor.value = readBuffer.texture;
    cu.tDof.value = this.smooth.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.combine.render(renderer);
  }

  dispose() {
    for (const t of [this.pre, this.blur, this.smooth]) t.dispose();
    for (const q of [this.prefilter, this.bokeh, this.tent, this.combine]) {
      q.dispose();
      (q.material as THREE.Material).dispose();
    }
  }
}
