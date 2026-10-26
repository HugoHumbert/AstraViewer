import * as THREE from 'three';
import type { BlackholeParams } from '../../../shared/blackhole.ts';
import { blackbody } from '../../../shared/star.ts';
import { seedVector } from '../planet/bake.ts';
import noiseSrc from '../glsl/noise.glsl?raw';
import skySrc from '../sky/glsl/sky.glsl?raw';
import bhSrc from './glsl/blackhole.glsl?raw';

const [bhVertex, bhFragment] = bhSrc.split('//#fragment');

/** Taille d'un rayon de Schwarzschild en unités de scène (le disque par défaut fait ~3,5 unités). */
export const WORLD_PER_RS = 0.25;

/** Table de couleurs du corps noir (linéaire), 1000 K → 40000 K. */
function blackbodyLut(): THREE.DataTexture {
  const n = 256;
  const data = new Float32Array(n * 4);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const [r, g, b] = blackbody(1000 + (39000 * i) / (n - 1));
    c.setRGB(r, g, b, THREE.SRGBColorSpace);
    data.set([c.r, c.g, c.b, 1], i * 4);
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Trou noir : une sphère qui entoure la caméra et redessine tout le fond, déformé par la
 * gravité, avec le disque d'accrétion et les jets. Le ciel est lu dans une cubemap capturée
 * depuis la skybox de fond.
 */
export class BlackholeObject extends THREE.Group {
  /** Repère du trou noir : origine, inclinaison du disque, échelle (1 unité locale = 1 Rs). */
  readonly frame = new THREE.Object3D();
  private mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private cubeTarget!: THREE.WebGLCubeRenderTarget;
  private cubeCamera!: THREE.CubeCamera;
  private time = 0;
  params!: BlackholeParams;

  constructor(cubeSize: number, maxSteps: number) {
    super();
    this.frame.scale.setScalar(WORLD_PER_RS);
    this.add(this.frame);
    this.createCube(cubeSize);

    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(450, 64, 32),
      new THREE.ShaderMaterial({
        vertexShader: bhVertex,
        fragmentShader: bhFragment.replace('#include <noise>', noiseSrc).replace('#include <sky>', skySrc),
        defines: { MAX_STEPS: maxSteps },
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
          uTint: { value: new THREE.Color() },
          uDoppler: { value: 0.7 }, uRedshift: { value: 0.5 },
          uJets: { value: false }, uJetLength: { value: 30 }, uJetWidth: { value: 0.6 }, uJetIntensity: { value: 1 },
          uJetColor: { value: new THREE.Color() },
          uMarchRadius: { value: 40 },
        },
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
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
   * Ciel calculé en direct (uniformes partagés avec la skybox affichée) ou lu dans la cubemap
   * capturée. En direct, la capture n'est plus utilisée.
   */
  useLiveSky(uniforms: Record<string, THREE.IUniform> | null) {
    const m = this.mesh.material;
    const live = !!uniforms;
    if (uniforms) Object.assign(m.uniforms, uniforms);
    if (live === 'LIVE_SKY' in m.defines) return;
    if (live) m.defines.LIVE_SKY = '';
    else delete m.defines.LIVE_SKY;
    m.needsUpdate = true;
  }

  /** Qualité : taille des faces de la cubemap du ciel et étapes par rayon. Recapturer le ciel ensuite. */
  setQuality(cubeSize: number, maxSteps: number) {
    if (this.cubeTarget.width !== cubeSize) this.createCube(cubeSize);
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
    this.frame.rotation.z = THREE.MathUtils.degToRad(p.disk.tilt);
  }

  /** Rayon englobant (disque ou jets), en unités de scène. */
  get extent(): number {
    if (!this.params) return 4;
    const r = Math.max(this.params.disk.outer, this.params.jets.enabled ? this.params.jets.length * 0.6 : 0, 6);
    return r * WORLD_PER_RS * 1.1;
  }

  /** Capture la skybox de fond (seule visible pendant la capture) dans la cubemap. */
  captureSky(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sky: THREE.Object3D & { setPixelAngle(a: number): void }) {
    // Seul le ciel entre dans la capture : une planète de la vue y resterait figée, et le trou noir
    // (qui redessine tout le fond) l'afficherait comme un disque fantôme qui ne suit pas la caméra.
    const hidden = scene.children.filter((o) => o !== sky && o.visible && !(o instanceof THREE.Light));
    for (const o of hidden) o.visible = false;
    const skyVisible = sky.visible;
    sky.visible = true;
    sky.position.set(0, 0, 0);
    sky.setPixelAngle(Math.PI / 2 / this.cubeTarget.width);
    this.cubeCamera.position.set(0, 0, 0);
    this.cubeCamera.update(renderer, scene);
    for (const o of hidden) o.visible = true;
    sky.visible = skyVisible;
  }

  tick(dt: number, camera: THREE.Camera) {
    if (!this.params) return;
    this.time += dt;
    const u = this.mesh.material.uniforms;
    u.uTime.value = this.time;
    this.mesh.position.copy(camera.position);
    this.frame.updateMatrixWorld();
    u.uLocalToWorld.value.copy(this.frame.matrixWorld);
    u.uWorldToLocal.value.copy(this.frame.matrixWorld).invert();
  }

  dispose() {
    this.cubeTarget.dispose();
    this.mesh.material.uniforms.uBlackbody.value.dispose();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
  }
}
