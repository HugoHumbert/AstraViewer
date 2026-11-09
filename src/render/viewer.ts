import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Sky } from './sky/Sky.ts';
import { DISPLAY_PROFILES, DynamicResolution, type DeviceInfo, type DisplayProfile, type ExportProfile } from './quality.ts';
import { defaults } from '../../shared/spec.ts';
import { DofPass, FocusTracker } from './photo/DofPass.ts';
import { LensShader, applyLens, lensIsNeutral } from './photo/LensShader.ts';
import { DEFAULT_PHOTO, focalFromFov, fovFromFocal, type PhotoSettings } from '../../shared/photo.ts';
import { skyboxSpec, type SkyboxParams } from '../../shared/skybox.ts';

/** Ce que le navigateur dit de la carte graphique, pour choisir le niveau de qualité. */
export function readDeviceInfo(renderer: THREE.WebGLRenderer, mobile: boolean): DeviceInfo {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return { gpu, maxTextureSize: renderer.capabilities.maxTextureSize, mobile, deviceMemory: memory };
}

export interface LightSettings {
  azimuth: number; // degrés
  elevation: number; // degrés
  exposure: number;
  /** Couleur de la lumière (sRGB, #rrggbb) ; blanche si absente. */
  color?: string;
}

/** orbit : autour d'un objet ; inside : regarder autour de soi (skybox) ; fly : se déplacer dans un décor. */
export type CameraMode = 'orbit' | 'inside' | 'fly';

/** Touches de déplacement, par position physique (ZQSD en AZERTY = WASD en QWERTY). */
const FLY_KEYS: Record<string, [number, number, number]> = {
  KeyW: [0, 0, 1], ArrowUp: [0, 0, 1], KeyS: [0, 0, -1], ArrowDown: [0, 0, -1],
  KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0], KeyD: [1, 0, 0], ArrowRight: [1, 0, 0],
  KeyQ: [0, -1, 0], KeyE: [0, 1, 0],
};

/**
 * Filet de sécurité avant le bloom : remplace toute valeur invalide (NaN, infini) et plafonne.
 * Sans lui, un seul pixel invalide, quel que soit le shader fautif, est étalé par le bloom
 * en tache ou en rectangle (blanc ou noir selon le pilote).
 */
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // Test sur les bits (exposant à 1 = NaN ou infini) : isnan/isinf peuvent être supprimés
      // par l'optimiseur de certains pilotes, pas cette comparaison entière.
      bvec4 bad = equal(floatBitsToUint(c) & 0x7f800000u, uvec4(0x7f800000u));
      if (any(bad)) c = vec4(0.0, 0.0, 0.0, 1.0); // pixel entier corrompu
      gl_FragColor = clamp(c, 0.0, 1000.0);
    }`,
};

/** Passe le filet de sécurité sur des pixels RGBA flottants donnés (vérification automatique). */
export function sanitizePixels(renderer: THREE.WebGLRenderer, rgba: Float32Array): Float32Array {
  const n = rgba.length / 4;
  const input = new THREE.DataTexture(rgba, n, 1, THREE.RGBAFormat, THREE.FloatType);
  input.needsUpdate = true;
  const target = new THREE.WebGLRenderTarget(n, 1, { type: THREE.FloatType, depthBuffer: false });
  const pass = new ShaderPass(SanitizeShader);
  const out = new Float32Array(rgba.length);
  try {
    pass.render(renderer, target, { texture: input } as unknown as THREE.WebGLRenderTarget, 0, false);
    renderer.readRenderTargetPixels(target, 0, 0, n, 1, out);
  } finally {
    renderer.setRenderTarget(null);
    input.dispose();
    target.dispose();
    pass.dispose();
  }
  return out;
}

const BLOOM = { strength: DEFAULT_PHOTO.bloom, radius: 0.6, threshold: 0.85 };
/** Anneaux du flou d'objectif à l'affichage selon la qualité (les captures prennent le maximum). */
const DOF_RINGS = { low: 4, medium: 6, high: 8 } as const;

interface ScenePasses {
  bloom: UnrealBloomPass;
  dof: DofPass;
  lens: ShaderPass;
}

/**
 * Chaîne de rendu commune à l'affichage et aux captures : scène HDR, profondeur de champ (elle lit la
 * profondeur de la scène : cible du composer avec `depthTexture`), nettoyage, bloom, rendu de l'objectif.
 */
function addScenePasses(composer: EffectComposer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, size: THREE.Vector2, focus: FocusTracker, ownsFocus: boolean): ScenePasses {
  composer.addPass(new RenderPass(scene, camera));
  const dof = new DofPass(camera, focus, ownsFocus);
  composer.addPass(dof);
  composer.addPass(new ShaderPass(SanitizeShader));
  const bloom = new UnrealBloomPass(size, BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  composer.addPass(bloom);
  const lens = new ShaderPass(LensShader);
  composer.addPass(lens);
  return { bloom, dof, lens };
}

const lensUniforms = (p: ScenePasses) => p.lens.uniforms as unknown as typeof LensShader.uniforms;

/** Recopie les réglages photo dans les passes. */
function applyPhoto(p: ScenePasses, s: PhotoSettings, camera: THREE.PerspectiveCamera) {
  p.dof.enabled = s.dof;
  p.dof.settings = s;
  p.bloom.strength = s.bloom;
  p.lens.enabled = !lensIsNeutral(s);
  applyLens(lensUniforms(p), s, camera);
}

/** Cible HDR du composer, avec la profondeur de la scène (lue par la profondeur de champ). */
const sceneTarget = (w: number, h: number, samples: number) =>
  new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) });

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** Aides d'édition dessinées par-dessus l'image (poignées de déplacement), jamais exportées. */
  readonly overlay = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 1, 0.01, 2000);
  readonly controls: OrbitControls;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3.2);
  readonly sunDir = new THREE.Vector3(1, 0, 0);
  /** Couleur de la lumière (linéaire) : blanche par défaut, réglée dans le panneau « Lumière » ou la vue. */
  readonly sunColor = new THREE.Color(1, 1, 1);
  private composer: EffectComposer;
  private passes: ScenePasses;
  /** Mise au point automatique, partagée par l'affichage et les captures. */
  private focus = new FocusTracker();
  /** Réglages photo (panneau « Photo ») ; changer avec `setPhoto`. */
  photo: PhotoSettings = structuredClone(DEFAULT_PHOTO);
  /** Champ de vision du mode de caméra quand aucune focale n'est imposée. */
  private baseFov = 35;
  private lensListeners: (() => void)[] = [];
  readonly sky: Sky;
  private mode: CameraMode = 'orbit';
  /** Vol libre : vitesse (unités par seconde) et touches enfoncées. */
  private flySpeed = 5;
  /**
   * Cadrage imposé (vues) : champ de vision vertical d'une image au format `aspect`. La caméra
   * élargit son champ si la fenêtre est plus étroite, pour que tout le cadre reste visible.
   */
  composition: { fov: number; aspect: number } | null = null;
  private keys = new Set<string>();
  private orbitPosition = new THREE.Vector3(0, 0.6, 4.2);
  private timer = new THREE.Timer();
  private profile: DisplayProfile = DISPLAY_PROFILES.high;
  /** Capacités d'export de la machine, fixées au démarrage. */
  exportProfile: ExportProfile = { planetTextures: 8192, msaa: 4, imageSupersample: 2, skyPanorama: 8192 };
  /** Échelle de rendu ajustée selon la fluidité mesurée. */
  readonly dynamic = new DynamicResolution();
  private tickers: ((dt: number) => void)[] = [];

  /** Accès à la carte graphique perdu (réinitialisation par le pilote) : le rendu est suspendu. */
  contextLost = false;
  private contextListeners: ((lost: boolean) => void)[] = [];

  constructor(private container: HTMLElement) {
    // Pas d'antialias sur le canvas : le rendu passe par le composer, qui a son propre MSAA.
    this.renderer = new THREE.WebGLRenderer({ antialias: false });
    // Si le pilote réinitialise la carte, on s'arrête net : relancer aussitôt le même travail peut
    // enchaîner les réinitialisations jusqu'au plantage du système (écran bleu 0x119 observé).
    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.renderer.setAnimationLoop(null);
      for (const fn of this.contextListeners) fn(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      for (const fn of this.contextListeners) fn(false);
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.profile.maxPixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.camera.position.set(0, 0.6, 4.2);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 1.25;
    this.controls.maxDistance = 40;
    this.controls.enablePan = false;

    this.sky = new Sky(this.renderer);
    this.sky.prime(defaults(skyboxSpec) as unknown as SkyboxParams, 2048);
    this.scene.add(this.sky);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.015));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    this.setLight({ azimuth: 80, elevation: 10, exposure: 1 });

    // Cible HDR multi-échantillonnée : l'antialias du renderer ne s'applique pas au post-traitement.
    const target = sceneTarget(1, 1, Math.min(this.profile.msaa, this.renderer.capabilities.maxSamples));
    this.composer = new EffectComposer(this.renderer, target);
    this.passes = addScenePasses(this.composer, this.scene, this.camera, new THREE.Vector2(256, 256), this.focus, true);
    this.composer.addPass(new OutputPass());
    applyPhoto(this.passes, this.photo, this.camera);

    // Vue intérieure (skybox) : la molette change le champ de vision. Vol libre : elle fait avancer.
    this.renderer.domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.mode === 'orbit') return;
        e.preventDefault();
        if (this.mode === 'fly') {
          this.moveBy(new THREE.Vector3(0, 0, e.deltaY < 0 ? 1 : -1).multiplyScalar(this.flySpeed * 0.3));
          return;
        }
        const fov = THREE.MathUtils.clamp(this.camera.fov * (e.deltaY > 0 ? 1.08 : 1 / 1.08), 10, 110);
        // La molette change la focale si elle est imposée, sinon le champ de vision du mode.
        if (this.photo.focal !== null) this.photo.focal = focalFromFov(fov);
        else this.baseFov = fov;
        this.applyLens();
        for (const fn of this.lensListeners) fn();
      },
      { passive: false },
    );
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'fly' || typing(e) || e.ctrlKey || e.metaKey) return;
      if (e.code in FLY_KEYS || e.code.startsWith('Shift')) {
        this.keys.add(e.code);
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  /**
   * Compile d'avance, en parallèle et sans bloquer la page, les shaders de la scène et du ciel (sinon la
   * première image les compile un à un, page figée). À attendre avant `start`.
   */
  async warmUp(): Promise<void> {
    await Promise.all([this.compile(this.scene), this.sky.warmUp()]);
  }

  /**
   * Compile en parallèle les shaders des objets visibles de `root` (la scène, ou un objet qui n'y est
   * pas encore affiché), éclairés comme dans la scène. Compilé pour la cible du composer (sans tone
   * mapping, espace linéaire), comme à l'affichage : pour l'écran, three produirait d'autres
   * programmes, recompilés quand même à la première image.
   */
  compile(root: THREE.Object3D): Promise<void> {
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer.renderTarget1);
    const done = this.renderer.compileAsync(root, this.camera, this.scene);
    this.renderer.setRenderTarget(prev);
    return done.then(() => undefined);
  }

  /** Lance la boucle d'affichage. */
  start() {
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setLight(l: LightSettings) {
    const az = THREE.MathUtils.degToRad(l.azimuth);
    const el = THREE.MathUtils.degToRad(l.elevation);
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.sun.position.copy(this.sunDir).multiplyScalar(20);
    this.renderer.toneMappingExposure = l.exposure;
    this.setSunColor(l.color ? new THREE.Color(l.color) : null);
  }

  /** Applique les réglages photo (objectif et rendu) à l'affichage ; les captures les reprennent. */
  setPhoto(s: PhotoSettings) {
    const point = this.photo.focusPoint.join() !== s.focusPoint.join() || this.photo.focus !== s.focus;
    this.photo = s;
    applyPhoto(this.passes, s, this.camera);
    if (point) this.focus.reset();
    this.applyLens();
  }

  /** Prévient quand la focale change hors du panneau (molette dans une skybox). */
  onLensChange(fn: () => void) {
    this.lensListeners.push(fn);
  }

  /** Focale effective (mm) de la caméra. */
  get focal(): number {
    return focalFromFov(this.camera.fov);
  }

  /**
   * Champ de vision d'après la focale imposée, sinon celui du mode de caméra. Sans effet dans une vue
   * (cadrage imposé : son propre champ de vision).
   */
  applyLens() {
    if (this.composition) return;
    const fov = this.photo.focal !== null ? fovFromFocal(this.photo.focal) : this.baseFov;
    if (Math.abs(fov - this.camera.fov) > 1e-6) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Couleur de la lumière (null = blanche) : la lumière directionnelle et les atmosphères la suivent. */
  setSunColor(color: THREE.Color | null) {
    this.sunColor.copy(color ?? new THREE.Color(1, 1, 1));
    this.sun.color.copy(this.sunColor);
  }

  /**
   * Plan proche selon l'éloignement, autour d'un objet (orbite sans déplacement latéral) : la précision de la
   * profondeur baisse comme le carré de la distance divisé par le plan proche. Fixé à 0,01, elle tombait à 1 cm
   * à 40 m (longue focale, caméra reculée), plus que les 6 mm entre le sol et les nuages : ils se disputaient les
   * pixels et clignotaient quand la planète tournait (signalé par Hugo).
   */
  private fitNear() {
    const c = this.camera;
    const near = this.mode === 'orbit' && !this.controls.enablePan ? Math.min(1, Math.max(0.01, c.position.length() * 0.02)) : 0.01;
    if (Math.abs(near - c.near) > 1e-4) {
      c.near = near;
      c.updateProjectionMatrix();
    }
  }

  /** Ajuste la caméra d'ombre à la taille de l'objet affiché. */
  setShadowExtent(r: number) {
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -r * 1.1;
    cam.right = cam.top = r * 1.1;
    cam.near = 1;
    cam.far = 40;
    cam.updateProjectionMatrix();
  }

  /** Applique un niveau de qualité d'affichage (anticrénelage, densité de pixels, ombres). */
  applyProfile(p: DisplayProfile) {
    this.profile = p;
    const samples = Math.min(p.msaa, this.renderer.capabilities.maxSamples);
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== samples) {
        rt.samples = samples;
        rt.dispose(); // réalloué au prochain rendu avec le nouveau nombre d'échantillons
      }
    }
    if (this.sun.shadow.mapSize.x !== p.shadowMapSize) {
      this.sun.shadow.mapSize.set(p.shadowMapSize, p.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.passes.dof.rings = DOF_RINGS[p.level];
    this.dynamic.reset();
    this.updatePixelRatio();
  }

  /** Densité de pixels effective : celle de l'écran, plafonnée par le niveau, réduite si ça rame. */
  private updatePixelRatio() {
    const ratio = Math.min(window.devicePixelRatio, this.profile.maxPixelRatio) * this.dynamic.scale;
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.resize();
  }

  /** État courant, pour l'affichage. */
  get renderInfo() {
    return { level: this.profile.level, scale: this.dynamic.scale, pixelRatio: this.renderer.getPixelRatio() };
  }

  /** Vitesse du vol libre (unités de scène par seconde). */
  setFlySpeed(speed: number) {
    this.flySpeed = speed;
  }

  /** Déplace la caméra (et le point visé) dans son propre repère : x droite, y haut, z avant. */
  private moveBy(local: THREE.Vector3) {
    const forward = this.controls.target.clone().sub(this.camera.position).normalize();
    const right = forward.clone().cross(this.camera.up).normalize();
    const up = right.clone().cross(forward);
    const d = right.multiplyScalar(local.x).add(up.multiplyScalar(local.y)).add(forward.multiplyScalar(local.z));
    this.camera.position.add(d);
    this.controls.target.add(d);
  }

  /** Remet la caméra au point de départ du décor, regard vers -z. */
  resetFly() {
    this.camera.position.set(0, 0, 0.01);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  /** Regard « inside » : tourne la caméra vers une direction (ciel : le cœur de la voie lactée). */
  lookToward(dir: THREE.Vector3) {
    if (this.mode !== 'inside') return;
    this.camera.position.copy(dir).normalize().multiplyScalar(-0.01);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  setCameraMode(mode: CameraMode, limits: { min: number; max: number; pan?: boolean } = { min: 1.25, max: 40 }) {
    const c = this.controls;
    if (mode === 'orbit') {
      c.minDistance = limits.min;
      c.maxDistance = limits.max;
      // Déplacement latéral (clic droit) : seulement là où il a un sens (champs d'astéroïdes).
      c.enablePan = !!limits.pan;
      if (!limits.pan) c.target.set(0, 0, 0);
    }
    (this.container.parentElement ?? this.container).dataset.camera = mode;
    if (mode === this.mode) {
      c.update();
      return;
    }
    this.keys.clear();
    if (mode === 'inside' || mode === 'fly') {
      if (this.mode === 'orbit') this.orbitPosition.copy(this.camera.position);
      // La caméra tourne autour d'un point tout proche : on regarde autour de soi.
      c.minDistance = c.maxDistance = 0.01;
      c.enablePan = false;
      c.enableZoom = false;
      c.rotateSpeed = -0.35;
      this.resetFly();
      // Vol : champ de vision plus large, plus immersif.
      this.baseFov = mode === 'fly' ? 60 : 35;
    } else {
      c.enableZoom = true;
      c.rotateSpeed = 1;
      this.baseFov = 35;
      this.camera.position.copy(this.orbitPosition);
    }
    this.applyLens();
    this.focus.reset();
    c.update();
    this.mode = mode;
  }

  /** Recule la caméra si l'objet (rayon englobant `extent`) ne tient pas dans le champ. */
  fitDistance(extent: number) {
    const min = extent / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.15;
    const offset = this.camera.position.clone().sub(this.controls.target);
    if (offset.length() < min) this.camera.position.copy(this.controls.target).add(offset.setLength(min));
  }

  /** Place la caméra pour qu'une sphère de rayon `extent` remplisse `fill` de la hauteur de l'image. */
  frameDistance(extent: number, fill: number) {
    const d = extent / Math.sin(Math.atan(fill * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))));
    const offset = this.camera.position.clone().sub(this.controls.target);
    this.camera.position.copy(this.controls.target).add(offset.setLength(d));
  }

  /** Applique le cadrage imposé pour une image au format `aspect`. */
  private applyComposition(aspect: number) {
    if (!this.composition) return;
    const { fov, aspect: frame } = this.composition;
    const t = Math.tan(THREE.MathUtils.degToRad(fov) / 2) * Math.max(1, frame / aspect);
    const fitted = THREE.MathUtils.radToDeg(2 * Math.atan(t));
    if (Math.abs(fitted - this.camera.fov) > 1e-4) {
      this.camera.fov = fitted;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Netteté des étoiles : taille angulaire d'un pixel pour une image de `heightPx` de haut. */
  private updatePixelAngle(heightPx: number) {
    this.sky.setPixelAngle(THREE.MathUtils.degToRad(this.camera.fov) / heightPx);
  }

  /** Prévient de la perte (true) ou du retour (false) de la carte graphique. */
  onContextChange(fn: (lost: boolean) => void) {
    this.contextListeners.push(fn);
  }

  onTick(fn: (dt: number) => void) {
    this.tickers.push(fn);
  }

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    // Halo lumineux calculé à plus basse résolution sur les petites machines (image quasi identique,
    // ≈ 13 % d'une image en moins) ; les captures ont leur propre chaîne, en pleine résolution.
    const bloom = this.renderer.getPixelRatio() * this.profile.bloomScale;
    if (this.profile.bloomScale !== 1) this.passes.bloom.setSize(Math.round(w * bloom), Math.round(h * bloom));
    const ratio = this.renderer.getPixelRatio();
    lensUniforms(this.passes).uResolution.value.set(Math.round(w * ratio), Math.round(h * ratio));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private frame() {
    this.timer.update();
    const raw = this.timer.getDelta();
    if (this.dynamic.frame(raw * 1000)) this.updatePixelRatio();
    const dt = Math.min(raw, 0.1);
    if (this.mode === 'fly' && this.keys.size) {
      const dir = new THREE.Vector3();
      for (const k of this.keys) if (FLY_KEYS[k]) dir.add(new THREE.Vector3(...FLY_KEYS[k]));
      const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 4 : 1;
      if (dir.lengthSq()) this.moveBy(dir.normalize().multiplyScalar(this.flySpeed * boost * dt));
    }
    this.applyComposition(this.camera.aspect);
    this.controls.update();
    this.fitNear();
    for (const t of this.tickers) t(dt);
    this.sky.position.copy(this.camera.position);
    this.updatePixelAngle(this.container.clientHeight * this.renderer.getPixelRatio());
    this.passes.dof.dt = dt;
    const lens = lensUniforms(this.passes);
    applyLens(lens, this.photo, this.camera);
    lens.uSeed.value = Math.random() * 100;
    this.composer.render();
    // Aides d'édition (poignées) : par-dessus l'image, hors post-traitement et jamais dans les captures.
    if (this.overlay.children.some((o) => o.visible)) {
      const r = this.renderer;
      // Toujours vers l'écran : après une capture, la dernière cible utilisée n'est plus l'écran (poignée invisible).
      r.setRenderTarget(null);
      r.autoClear = false;
      r.clearDepth();
      r.render(this.overlay, this.camera);
      r.autoClear = true;
    }
  }

  /**
   * Rendu hors écran à une résolution donnée (export PNG, vignettes), suréchantillonné :
   * rendu à `supersample` fois la taille puis réduit, en plus du MSAA. Le canvas affiché n'est
   * jamais touché (le redimensionner provoquait un flash noir visible).
   */
  async capture(width: number, height: number, supersample = this.exportProfile.imageSupersample, photo = true): Promise<Blob> {
    const r = this.renderer;
    const max = Math.min(r.capabilities.maxTextureSize, 16384);
    const factor = Math.max(1, Math.min(supersample, Math.floor(max / Math.max(width, height))));
    const rw = width * factor;
    const rh = height * factor;
    const aspect = this.camera.aspect;
    const ratio = r.getPixelRatio();

    const composer = new EffectComposer(
      r,
      // Rendu agrandi (factor > 1) : il lisse déjà l'image, le MSAA en plus ne ferait que multiplier la
      // mémoire graphique (≈ 1 Go pour un PNG 4K).
      sceneTarget(rw, rh, factor > 1 ? 0 : Math.min(this.exportProfile.msaa, r.capabilities.maxSamples)),
    );
    composer.renderToScreen = false;
    composer.setPixelRatio(1);
    composer.setSize(rw, rh);
    // Mise au point lue sur celle de l'affichage : même netteté à l'écran et dans l'image.
    const passes = addScenePasses(composer, this.scene, this.camera, new THREE.Vector2(rw, rh), this.focus, false);
    // Vignettes de la bibliothèque (`photo` faux) : l'objet tel quel, sans les effets d'objectif.
    const settings = photo ? this.photo : DEFAULT_PHOTO;
    lensUniforms(passes).uResolution.value.set(rw, rh);
    lensUniforms(passes).uGrainScale.value = factor;
    const output = new OutputPass();
    const ldr = new THREE.WebGLRenderTarget(rw, rh, { type: THREE.UnsignedByteType, depthBuffer: false });

    try {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.applyComposition(width / height);
      // Étoiles dimensionnées pour l'image finale, pas pour le rendu suréchantillonné.
      this.sky.position.copy(this.camera.position);
      this.updatePixelAngle(height);
      applyPhoto(passes, settings, this.camera);
      composer.render();
      // Tonemapping et sRGB vers une cible 8 bits, relue ensuite par bandes.
      output.render(r, ldr, composer.readBuffer, 0, false);

      const full = document.createElement('canvas');
      full.width = rw;
      full.height = rh;
      const fctx = full.getContext('2d')!;
      const img = fctx.createImageData(rw, rh);
      const rows = 512;
      const strip = new Uint8Array(rw * rows * 4);
      const row = rw * 4;
      for (let y = 0; y < rh; y += rows) {
        const n = Math.min(rows, rh - y);
        r.readRenderTargetPixels(ldr, 0, y, rw, n, strip);
        for (let i = 0; i < n; i++) img.data.set(strip.subarray(i * row, (i + 1) * row), (rh - 1 - (y + i)) * row);
      }
      fctx.putImageData(img, 0, 0);

      let canvas = full;
      if (factor > 1) {
        canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(full, 0, 0, width, height);
      }
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture impossible'))), 'image/png'),
      );
    } finally {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      this.applyComposition(aspect);
      this.updatePixelAngle(this.container.clientHeight * ratio);
      for (const pass of composer.passes) pass.dispose();
      output.dispose();
      ldr.dispose();
      composer.dispose();
    }
  }
}
