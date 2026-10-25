import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Sky } from './sky/Sky.ts';
import { defaults } from '../../shared/spec.ts';
import { skyboxSpec, type SkyboxParams } from '../../shared/skybox.ts';

export interface LightSettings {
  azimuth: number; // degrés
  elevation: number; // degrés
  exposure: number;
}

export type CameraMode = 'orbit' | 'inside';

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 1, 0.01, 2000);
  readonly controls: OrbitControls;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3.2);
  readonly sunDir = new THREE.Vector3(1, 0, 0);
  private composer: EffectComposer;
  readonly sky: Sky;
  private mode: CameraMode = 'orbit';
  private orbitPosition = new THREE.Vector3(0, 0.6, 4.2);
  private bloom: UnrealBloomPass;
  private timer = new THREE.Timer();
  private tickers: ((dt: number) => void)[] = [];

  constructor(private container: HTMLElement) {
    // Pas d'antialias sur le canvas : le rendu passe par le composer, qui a son propre MSAA.
    this.renderer = new THREE.WebGLRenderer({ antialias: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
    this.sky.update(defaults(skyboxSpec) as unknown as SkyboxParams, 2048);
    this.scene.add(this.sky);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.015));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    this.setLight({ azimuth: 80, elevation: 10, exposure: 1 });

    // Cible HDR multi-échantillonnée : l'antialias du renderer ne s'applique pas au post-traitement.
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: Math.min(4, this.renderer.capabilities.maxSamples),
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.6, 0.85);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // En vue intérieure (skybox), la molette change le champ de vision.
    this.renderer.domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'inside') return;
        e.preventDefault();
        this.camera.fov = THREE.MathUtils.clamp(this.camera.fov * (e.deltaY > 0 ? 1.08 : 1 / 1.08), 10, 110);
        this.camera.updateProjectionMatrix();
      },
      { passive: false },
    );

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setLight(l: LightSettings) {
    const az = THREE.MathUtils.degToRad(l.azimuth);
    const el = THREE.MathUtils.degToRad(l.elevation);
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.sun.position.copy(this.sunDir).multiplyScalar(20);
    this.renderer.toneMappingExposure = l.exposure;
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

  /** 'orbit' : on tourne autour de l'objet. 'inside' : on regarde autour de soi (skybox). */
  setCameraMode(mode: CameraMode, limits = { min: 1.25, max: 40 }) {
    const c = this.controls;
    if (mode === 'orbit') {
      c.minDistance = limits.min;
      c.maxDistance = limits.max;
    }
    if (mode === this.mode) {
      c.update();
      return;
    }
    if (mode === 'inside') {
      this.orbitPosition.copy(this.camera.position);
      // La caméra tourne autour d'un point tout proche : on regarde autour de soi.
      c.minDistance = c.maxDistance = 0.01;
      this.camera.position.set(0, 0, 0.01);
      c.enableZoom = false;
      c.rotateSpeed = -0.35;
    } else {
      c.enableZoom = true;
      c.rotateSpeed = 1;
      this.camera.fov = 35;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.orbitPosition);
    }
    c.update();
    this.mode = mode;
  }

  /** Recule la caméra si l'objet (rayon englobant `extent`) ne tient pas dans le champ. */
  fitDistance(extent: number) {
    const min = extent / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.15;
    if (this.camera.position.length() < min) this.camera.position.setLength(min);
  }

  /** Netteté des étoiles : taille angulaire d'un pixel pour une image de `heightPx` de haut. */
  private updatePixelAngle(heightPx: number) {
    this.sky.setPixelAngle(THREE.MathUtils.degToRad(this.camera.fov) / heightPx);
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
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private frame() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    this.controls.update();
    for (const t of this.tickers) t(dt);
    this.sky.position.copy(this.camera.position);
    this.updatePixelAngle(this.container.clientHeight * this.renderer.getPixelRatio());
    this.composer.render();
  }

  /**
   * Rendu hors écran à une résolution donnée (export PNG, vignettes).
   * Suréchantillonné : rendu à `supersample` fois la taille puis réduit, en plus du MSAA.
   */
  async capture(width: number, height: number, supersample = 2): Promise<Blob> {
    const max = Math.min(this.renderer.capabilities.maxTextureSize, 16384);
    const factor = Math.max(1, Math.min(supersample, Math.floor(max / Math.max(width, height))));
    const rw = width * factor;
    const rh = height * factor;
    const ratio = this.renderer.getPixelRatio();
    this.renderer.setAnimationLoop(null);
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(rw, rh, false);
      this.composer.setPixelRatio(1);
      this.composer.setSize(rw, rh);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      // Étoiles dimensionnées pour l'image finale, pas pour le rendu suréchantillonné.
      this.sky.position.copy(this.camera.position);
      this.updatePixelAngle(height);
      this.composer.render();
      // Copie immédiate, avant que le navigateur n'efface le tampon WebGL.
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const ctx = out.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.renderer.domElement, 0, 0, rw, rh, 0, 0, width, height);
      return await new Promise<Blob>((resolve, reject) =>
        out.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture impossible'))), 'image/png'),
      );
    } finally {
      this.renderer.setPixelRatio(ratio);
      this.composer.setPixelRatio(ratio);
      this.resize();
      this.renderer.setAnimationLoop(() => this.frame());
    }
  }
}
