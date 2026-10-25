import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/** Champ d'étoiles provisoire, en attendant les skyboxes. */
function starfield(count = 6000): THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(900);
    pos.set([v.x, v.y, v.z], i * 3);
    const t = Math.random();
    c.setHSL(t < 0.7 ? 0.6 : 0.08, 0.5 * Math.random(), 0.5 + 0.5 * Math.random() ** 3);
    const b = 0.3 + 2.5 * Math.random() ** 8;
    col.set([c.r * b, c.g * b, c.b * b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true }));
}

export interface LightSettings {
  azimuth: number; // degrés
  elevation: number; // degrés
  exposure: number;
}

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 1, 0.01, 2000);
  readonly controls: OrbitControls;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3.2);
  readonly sunDir = new THREE.Vector3(1, 0, 0);
  private composer: EffectComposer;
  private stars: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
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

    this.stars = starfield();
    this.scene.add(this.stars);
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
    const starSize = this.stars.material.size;
    this.renderer.setAnimationLoop(null);
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(rw, rh, false);
      this.composer.setPixelRatio(1);
      this.composer.setSize(rw, rh);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      // Les étoiles ont une taille en pixels : on la garde constante dans l'image finale.
      this.stars.material.size = starSize * factor;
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
      this.stars.material.size = starSize;
      this.renderer.setPixelRatio(ratio);
      this.composer.setPixelRatio(ratio);
      this.resize();
      this.renderer.setAnimationLoop(() => this.frame());
    }
  }
}
