import * as THREE from 'three';
import type { Sky } from '../sky/Sky.ts';
import type { BlackholeParams } from '../../../shared/blackhole.ts';
import { blackbody } from '../../../shared/star.ts';
import { seedVector } from '../planet/bake.ts';
import noiseSrc from '../glsl/noise.glsl?raw';
import skySrc from '../sky/glsl/sky.glsl?raw';
import bhSrc from './glsl/blackhole.glsl?raw';
import { depthProxy, isDepthProxy } from '../depthProxy.ts';

const [bhVertex, bhFragment] = bhSrc.split('//#fragment');

/** Calque des objets placés derrière le trou noir : absents du rendu normal, vus seulement à travers la lentille. */
const BEHIND_LAYER = 1;
/** Plus grand côté de l'image des objets de derrière (au-delà, réduite : exports 4K suréchantillonnés). */
const BEHIND_MAX = 4096;

/** Taille d'un rayon de Schwarzschild en unités de scène (le disque par défaut fait ~3,5 unités). */
const WORLD_PER_RS = 0.25;

/**
 * Table de couleurs du corps noir (linéaire), 1000 K → 40000 K. En demi-flottants : WebGL2 sait toujours les
 * interpoler. En flottants 32 bits, l'interpolation linéaire demande `OES_texture_float_linear`, absente de la
 * plupart des téléphones : la table s'y lisait en noir, et le disque d'accrétion était invisible (signalé par Hugo).
 */
function blackbodyLut(): THREE.DataTexture {
  const n = 256;
  const data = new Uint16Array(n * 4);
  const c = new THREE.Color();
  const half = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < n; i++) {
    const [r, g, b] = blackbody(1000 + (39000 * i) / (n - 1));
    c.setRGB(r, g, b, THREE.SRGBColorSpace);
    data.set([half(c.r), half(c.g), half(c.b), half(1)], i * 4);
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Trou noir : une sphère qui entoure la caméra et redessine tout le fond, déformé par la
 * gravité, avec le disque d'accrétion et les jets. Le ciel est lu dans une cubemap capturée
 * depuis la skybox de fond.
 *
 * Objets derrière lui (`lensTargets` : étoiles d'un système, planètes d'une vue) : à chaque image,
 * ceux dont le centre est plus loin que le trou noir passent sur un calque à part ; juste avant de
 * dessiner le fond, ils sont rendus seuls dans une image (`behindTarget`), que le fond lit dans la
 * direction déviée de chaque rayon. Ils sont ainsi cachés par l'ombre et le disque, et déformés
 * (anneau d'Einstein quand ils sont alignés). Avant, ils se dessinaient par-dessus, sans déformation.
 */
export class BlackholeObject extends THREE.Group {
  /** Repère du trou noir : origine, inclinaison du disque, échelle (1 unité locale = 1 Rs). */
  readonly frame = new THREE.Object3D();
  /**
   * Profondeur pour la profondeur de champ (le trou noir est dessiné par le fond, sans profondeur) : l'ombre et
   * l'arc du disque qui passe au-dessus d'elle (sphère), le disque dans son plan (anneau). Une doublure plus
   * large laissait nettes les étoiles du fond tout autour.
   */
  private shadowDepth = depthProxy(new THREE.SphereGeometry(1, 32, 16));
  private diskDepth = depthProxy(new THREE.RingGeometry(1, 2, 96), { side: THREE.DoubleSide });
  private mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private cubeTarget!: THREE.WebGLCubeRenderTarget;
  private cubeCamera!: THREE.CubeCamera;
  private time = 0;
  /** Objets qui peuvent passer derrière le trou noir. */
  lensTargets: (() => THREE.Object3D[]) | null = null;
  private behind: THREE.Object3D[] = [];
  private behindTarget: THREE.WebGLRenderTarget | null = null;
  params!: BlackholeParams;

  constructor(cubeSize: number, maxSteps: number, reliefLite = false) {
    super();
    this.frame.scale.setScalar(WORLD_PER_RS);
    this.add(this.frame);
    this.shadowDepth.scale.setScalar(4);
    this.diskDepth.rotation.x = -Math.PI / 2;
    this.frame.add(this.shadowDepth, this.diskDepth);
    this.createCube(cubeSize);

    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(450, 64, 32),
      new THREE.ShaderMaterial({
        vertexShader: bhVertex,
        fragmentShader: bhFragment.replace('#include <noise>', noiseSrc).replace('#include <sky>', skySrc),
        defines: { MAX_STEPS: maxSteps, ...(reliefLite ? { RELIEF_LITE: '' } : {}) },
        uniforms: {
          uSky: { value: this.cubeTarget.texture },
          uBlackbody: { value: blackbodyLut() },
          uWorldToLocal: { value: new THREE.Matrix4() },
          uLocalToWorld: { value: new THREE.Matrix4() },
          uTime: { value: 0 },
          uDiskSeed: { value: new THREE.Vector3() },
          uLensing: { value: 1 },
          uDisk: { value: true },
          uInner: { value: 3 }, uOuter: { value: 14 }, uTemp: { value: 7000 }, uBrightness: { value: 1 },
          uOpacity: { value: 1 }, uTurbulence: { value: 0.5 }, uSpeed: { value: 0.5 },
          uPert: { value: 0 }, uPertSize: { value: 1 }, uPertExtent: { value: 1 }, uPertAngle: { value: 0 }, uPertDistance: { value: 0.5 },
          uTint: { value: new THREE.Color() },
          uDoppler: { value: 0.7 }, uRedshift: { value: 0.5 },
          uJets: { value: false }, uJetLength: { value: 30 }, uJetWidth: { value: 0.6 }, uJetIntensity: { value: 1 },
          uJetColor: { value: new THREE.Color() },
          uMarchRadius: { value: 40 },
          uBehindOn: { value: false },
          uBehind: { value: null },
          uBehindDepth: { value: null },
          uViewProj: { value: new THREE.Matrix4() },
          uBehindPoint: { value: new THREE.Vector3() },
          uCamForward: { value: new THREE.Vector3() },
        },
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
    this.mesh.onBeforeRender = (renderer, scene, camera) => this.renderBehind(renderer, scene, camera);
    // La sphère suit la caméra : elle n'appartient pas au repère du trou noir.
    this.add(this.mesh);
  }

  private createCube(size: number) {
    this.cubeTarget?.dispose();
    this.cubeTarget = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cubeCamera = new THREE.CubeCamera(0.1, 2000, this.cubeTarget);
    if (this.mesh) this.mesh.material.uniforms.uSky.value = this.cubeTarget.texture;
  }

  /**
   * Ciel vu à travers la lentille (uniformes partagés avec la skybox affichée). Les étoiles sont
   * toujours calculées en direct ; le fond diffus aussi si `live` (qualité haute), sinon il est lu
   * dans la cubemap capturée (`captureSky`).
   */
  useSky(uniforms: Record<string, THREE.IUniform>, live: boolean) {
    const m = this.mesh.material;
    Object.assign(m.uniforms, uniforms);
    this.setDefine('LIVE_SKY', live);
  }

  /** Ajoute ou retire un `#define` du shader (recompilé seulement s'il change). */
  private setDefine(name: string, on: boolean) {
    const m = this.mesh.material;
    if (on === name in m.defines) return;
    if (on) m.defines[name] = '';
    else delete m.defines[name];
    m.needsUpdate = true;
  }

  /** Qualité : taille des faces de la cubemap du ciel et étapes par rayon. Recapturer le ciel ensuite. */
  setQuality(cubeSize: number, maxSteps: number, reliefLite = false) {
    if (this.cubeTarget.width !== cubeSize) this.createCube(cubeSize);
    this.setDefine('RELIEF_LITE', reliefLite);
    const m = this.mesh.material;
    if (m.defines.MAX_STEPS !== maxSteps) {
      m.defines.MAX_STEPS = maxSteps;
      m.needsUpdate = true;
    }
  }

  update(p: BlackholeParams) {
    this.params = p;
    const u = this.mesh.material.uniforms;
    u.uDiskSeed.value.copy(seedVector(p.seed));
    u.uLensing.value = p.relativity.lensing;
    u.uDisk.value = p.disk.enabled;
    u.uInner.value = p.disk.inner;
    u.uOuter.value = Math.max(p.disk.outer, p.disk.inner + 0.5);
    u.uTemp.value = p.disk.temperature;
    u.uBrightness.value = p.disk.brightness;
    u.uOpacity.value = p.disk.opacity;
    u.uTurbulence.value = p.disk.turbulence;
    u.uSpeed.value = p.disk.speed;
    // Relief tourmenté du disque, sur tout le disque ou une région (angle, distance entre bord intérieur et extérieur).
    u.uPert.value = p.disk.perturbation ?? 0;
    // Code du relief compilé seulement s'il sert (variante du shader, voir `DISK_RELIEF`).
    this.setDefine('DISK_RELIEF', u.uPert.value > 0);
    u.uPertSize.value = p.disk.perturbationSize ?? 1;
    u.uPertExtent.value = p.disk.perturbationExtent ?? 1;
    u.uPertAngle.value = THREE.MathUtils.degToRad(p.disk.perturbationAngle ?? 0);
    u.uPertDistance.value = p.disk.perturbationDistance ?? 0.5;
    u.uTint.value.set(p.disk.tint);
    u.uDoppler.value = p.relativity.doppler;
    u.uRedshift.value = p.relativity.redshift;
    u.uJets.value = p.jets.enabled;
    u.uJetLength.value = p.jets.length;
    u.uJetWidth.value = p.jets.width;
    u.uJetIntensity.value = p.jets.intensity;
    u.uJetColor.value.set(p.jets.color);
    // Assez grand pour contenir le disque et les jets ; au-delà, la déviation analytique suffit.
    u.uMarchRadius.value = Math.max(30, u.uOuter.value * 2, p.jets.enabled ? p.jets.length * 1.2 : 0);
    // Inclinaison dans l'image (autour de l'axe de visée), puis bascule vers la caméra (axe horizontal) :
    // le disque change d'angle sans que la caméra bouge, donc sans changer le fond.
    this.frame.rotation.set(THREE.MathUtils.degToRad(p.disk.pitch ?? 0), 0, THREE.MathUtils.degToRad(p.disk.tilt));
    this.diskDepth.visible = p.disk.enabled;
    this.diskDepth.geometry.dispose();
    this.diskDepth.geometry = new THREE.RingGeometry(p.disk.inner, u.uOuter.value, 96);
  }

  /** Rayon englobant (disque ou jets), en unités de scène. */
  get extent(): number {
    if (!this.params) return 4;
    const r = Math.max(this.params.disk.outer, this.params.jets.enabled ? this.params.jets.length * 0.6 : 0, 6);
    return r * WORLD_PER_RS * 1.1;
  }

  /** Capture le fond diffus de la skybox (seule visible, sans ses étoiles) dans la cubemap. */
  captureSky(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sky: Sky) {
    // Seul le ciel entre dans la capture : une planète de la vue y resterait figée, et le trou noir
    // (qui redessine tout le fond) l'afficherait comme un disque fantôme qui ne suit pas la caméra.
    const hidden = scene.children.filter((o) => o !== sky && o.visible && !(o instanceof THREE.Light));
    for (const o of hidden) o.visible = false;
    const skyVisible = sky.visible;
    sky.visible = true;
    sky.position.set(0, 0, 0);
    sky.diffuseOnly = true;
    this.cubeCamera.position.set(0, 0, 0);
    this.cubeCamera.update(renderer, scene);
    sky.diffuseOnly = false;
    for (const o of hidden) o.visible = true;
    sky.visible = skyVisible;
  }

  /** Répartit les objets devant et derrière le trou noir (d'après leur centre, vu de la caméra). */
  private sortTargets(camera: THREE.Camera) {
    const targets = this.visible && this.lensTargets ? this.lensTargets() : [];
    const forward = camera.getWorldDirection(new THREE.Vector3());
    this.frame.updateMatrixWorld();
    const center = new THREE.Vector3().setFromMatrixPosition(this.frame.matrixWorld);
    const ahead = forward.dot(center.sub(camera.position));
    const depth = (o: THREE.Object3D) => forward.dot(o.getWorldPosition(new THREE.Vector3()).sub(camera.position));
    const next = ahead > 0 ? targets.filter((o) => o.visible && depth(o) > ahead) : [];
    for (const o of this.behind) if (!next.includes(o)) setLayer(o, 0);
    for (const o of next) setLayer(o, BEHIND_LAYER);
    this.behind = next;
  }

  /** Rend les objets de derrière dans une image, lue par le fond à travers la lentille. */
  private renderBehind(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const u = this.mesh.material.uniforms;
    u.uBehindOn.value = this.behind.length > 0 && camera instanceof THREE.PerspectiveCamera;
    if (!u.uBehindOn.value) return;
    const target = renderer.getRenderTarget();
    const size = target ? new THREE.Vector2(target.width, target.height) : renderer.getDrawingBufferSize(new THREE.Vector2());
    size.multiplyScalar(Math.min(1, BEHIND_MAX / Math.max(size.x, size.y))).round();
    if (!this.behindTarget || this.behindTarget.width !== size.x || this.behindTarget.height !== size.y) {
      this.behindTarget?.dispose();
      this.behindTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
        type: THREE.HalfFloatType,
        depthTexture: new THREE.DepthTexture(size.x, size.y),
      });
    }
    // Les lumières doivent être sur le calque pour éclairer les planètes.
    const lights: THREE.Light[] = [];
    scene.traverse((o) => {
      if (o instanceof THREE.Light && !o.layers.isEnabled(BEHIND_LAYER)) {
        o.layers.enable(BEHIND_LAYER);
        lights.push(o);
      }
    });
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    const autoClear = renderer.autoClear;
    const shadows = renderer.shadowMap.autoUpdate;
    const mask = camera.layers.mask;
    try {
      camera.layers.set(BEHIND_LAYER);
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.behindTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
    } finally {
      camera.layers.mask = mask;
      renderer.shadowMap.autoUpdate = shadows;
      renderer.setClearColor(clear, alpha);
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(target);
      for (const l of lights) l.layers.disable(BEHIND_LAYER);
    }
    // Plan des objets de derrière (leur centre moyen), où l'on prolonge les rayons déviés.
    const point = new THREE.Vector3();
    for (const o of this.behind) point.add(o.getWorldPosition(new THREE.Vector3()));
    u.uBehindPoint.value.copy(point.multiplyScalar(1 / this.behind.length));
    u.uCamForward.value.copy(camera.getWorldDirection(new THREE.Vector3()));
    u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uBehind.value = this.behindTarget.texture;
    u.uBehindDepth.value = this.behindTarget.depthTexture;
  }

  /** Remet tous les objets de derrière dans le rendu normal (trou noir caché ou retiré). */
  releaseTargets() {
    for (const o of this.behind) setLayer(o, 0);
    this.behind = [];
  }

  tick(dt: number, camera: THREE.Camera) {
    if (!this.params) return;
    this.sortTargets(camera);
    this.time += dt;
    const u = this.mesh.material.uniforms;
    u.uTime.value = this.time;
    this.mesh.position.copy(camera.position);
    this.frame.updateMatrixWorld();
    u.uLocalToWorld.value.copy(this.frame.matrixWorld);
    u.uWorldToLocal.value.copy(this.frame.matrixWorld).invert();
  }

  dispose() {
    this.releaseTargets();
    this.behindTarget?.dispose();
    this.cubeTarget.dispose();
    this.mesh.material.uniforms.uBlackbody.value.dispose();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
    for (const m of [this.shadowDepth, this.diskDepth]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

/**
 * Place un objet et tous ses descendants sur un seul calque. Ses doublures de profondeur ne vont pas dans
 * l'image des objets de derrière (une atmosphère y deviendrait opaque) : calque inutilisé.
 */
function setLayer(object: THREE.Object3D, layer: number) {
  object.traverse((o) => o.layers.set(layer !== 0 && isDepthProxy(o) ? 31 : layer));
}
