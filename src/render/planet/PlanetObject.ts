import * as THREE from 'three';
import type { PlanetParams } from '../../../shared/planet.ts';
import { PlanetBaker } from './bake.ts';
import { ringCanvas, ringGeometry } from './rings.ts';
import { addRingShadow, createRingShadowUniforms } from './ringShadow.ts';
import atmosphereSrc from './glsl/atmosphere.glsl?raw';

const [atmVertex, atmFragment] = atmosphereSrc.split('//#fragment');

const CLOUD_RADIUS = 1.006;
const SUN_INTENSITY = 14;

/** Planète affichée dans la visionneuse. Rayon 1 en unités de scène. */
export class PlanetObject extends THREE.Group {
  readonly baker: PlanetBaker;
  private tilt = new THREE.Group();
  private spin = new THREE.Group();
  private surface: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private clouds: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private atmosphere: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private rings: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  private ringTexture: THREE.CanvasTexture | null = null;
  private ringUniforms = createRingShadowUniforms();
  params!: PlanetParams;

  constructor(renderer: THREE.WebGLRenderer) {
    super();
    this.baker = new PlanetBaker(renderer);
    this.add(this.tilt);
    this.tilt.add(this.spin);

    this.surface = new THREE.Mesh(new THREE.SphereGeometry(1, 256, 128), new THREE.MeshStandardMaterial({ metalness: 0, fog: false }));
    // La planète projette son ombre sur les anneaux ; l'ombre des anneaux est calculée dans le shader.
    this.surface.castShadow = true;
    addRingShadow(this.surface.material, this.ringUniforms);
    this.spin.add(this.surface);

    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(CLOUD_RADIUS, 192, 96),
      new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 1, metalness: 0, fog: false }),
    );
    this.clouds.renderOrder = 1;
    addRingShadow(this.clouds.material, this.ringUniforms);
    this.spin.add(this.clouds);

    this.atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 96, 48),
      new THREE.ShaderMaterial({
        vertexShader: atmVertex,
        fragmentShader: atmFragment,
        uniforms: {
          uCenter: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uAtmRadius: { value: 1.05 },
          uSunDir: { value: new THREE.Vector3(1, 0, 0) },
          uBeta: { value: new THREE.Vector3() },
          uMie: { value: 0 },
          uSunIntensity: { value: SUN_INTENSITY },
        },
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.atmosphere.renderOrder = 2;
    this.add(this.atmosphere);
  }

  /** Recalcule les textures (largeur de l'équirectangulaire) et met à jour les matériaux. */
  update(p: PlanetParams, width: number) {
    this.params = p;
    this.baker.bake(p, width);
    const b = this.baker;

    const m = this.surface.material;
    m.map = b.texture('map');
    m.normalMap = b.texture('normal');
    m.normalScale.set(p.terrain.relief, p.terrain.relief);
    m.roughnessMap = b.texture('rough');
    m.roughness = 1;
    const lava = p.kind === 'terrestrial' && p.lava.amount > 0;
    m.emissiveMap = lava ? b.texture('emissive') : null;
    m.emissive.set(lava ? 0xffffff : 0x000000);
    m.emissiveIntensity = p.lava.intensity;
    m.needsUpdate = true;

    const c = this.clouds.material;
    c.map = b.texture('clouds');
    c.needsUpdate = true;
    this.clouds.visible = p.clouds.coverage > 0 && p.clouds.opacity > 0;

    this.updateAtmosphere(p);
    this.updateRings(p);
    this.tilt.rotation.z = THREE.MathUtils.degToRad(p.orientation.tilt);
  }

  private updateAtmosphere(p: PlanetParams) {
    const a = p.atmosphere;
    this.atmosphere.visible = a.enabled && a.density > 0;
    const u = this.atmosphere.material.uniforms;
    const atmR = 1 + a.thickness;
    this.atmosphere.scale.setScalar(atmR);
    u.uAtmRadius.value = atmR;
    const col = new THREE.Color(a.color); // linéaire
    // Normalisé par l'épaisseur pour qu'une atmosphère épaisse ne sature pas.
    const k = (a.density * 0.9) / a.thickness;
    u.uBeta.value.set(col.r, col.g, col.b).multiplyScalar(k);
    u.uMie.value = k * 0.08;
  }

  private updateRings(p: PlanetParams) {
    if (this.rings) {
      this.tilt.remove(this.rings);
      this.rings.geometry.dispose();
      this.rings.material.dispose();
      this.ringTexture?.dispose();
      this.rings = null;
    }
    const r = p.rings;
    this.ringUniforms.uRingEnabled.value = r.enabled ? 1 : 0;
    if (!r.enabled) return;
    const outer = Math.max(r.outer, r.inner + 0.05);
    this.ringTexture = new THREE.CanvasTexture(ringCanvas(p));
    this.ringTexture.colorSpace = THREE.SRGBColorSpace;
    this.ringTexture.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({
      name: 'anneaux',
      map: this.ringTexture,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 1,
      metalness: 0,
      depthWrite: false,
      fog: false,
    });
    // Les anneaux diffusent la lumière des deux côtés : la face non éclairée reste visible.
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        #if NUM_DIR_LIGHTS > 0
          if (dot(normal, directionalLights[0].direction) < 0.0) normal = -normal;
        #endif`,
      );
    };
    this.rings = new THREE.Mesh(ringGeometry(r.inner, outer), mat);
    this.rings.receiveShadow = true;
    this.ringUniforms.uRingMap.value = this.ringTexture;
    this.rings.renderOrder = 3;
    this.tilt.add(this.rings);
  }

  /** Rayon englobant (anneaux compris), en unités de scène. */
  get extent(): number {
    const p = this.params;
    if (!p) return 1;
    return Math.max(1 + (p.atmosphere.enabled ? p.atmosphere.thickness : 0), p.rings.enabled ? p.rings.outer : 0);
  }

  tick(dt: number, sunDir: THREE.Vector3) {
    if (!this.params) return;
    const s = this.params.orientation.spin;
    this.spin.rotation.y += dt * s * 0.25;
    this.clouds.rotation.y += dt * s * 0.03;
    const u = this.atmosphere.material.uniforms;
    this.getWorldPosition(u.uCenter.value);
    u.uSunDir.value.copy(sunDir).normalize();
    u.uRadius.value = this.getWorldScale(new THREE.Vector3()).x;
    u.uAtmRadius.value = u.uRadius.value * (1 + this.params.atmosphere.thickness);

    const ru = this.ringUniforms;
    if (ru.uRingEnabled.value) {
      const scale = u.uRadius.value;
      ru.uRingCenter.value.copy(u.uCenter.value);
      ru.uRingNormal.value.set(0, 1, 0).applyQuaternion(this.tilt.getWorldQuaternion(new THREE.Quaternion()));
      ru.uRingInner.value = this.params.rings.inner * scale;
      ru.uRingOuter.value = Math.max(this.params.rings.outer, this.params.rings.inner + 0.05) * scale;
      ru.uRingSunDir.value.copy(u.uSunDir.value);
    }
  }

  /** Meshes exportables (sans l'atmosphère, qui est un effet de rendu). */
  get exportParts() {
    return { surface: this.surface, clouds: this.clouds, rings: this.rings, tilt: this.tilt.rotation.z };
  }

  dispose() {
    this.baker.dispose();
    this.surface.geometry.dispose();
    this.surface.material.dispose();
    this.clouds.geometry.dispose();
    this.clouds.material.dispose();
    this.atmosphere.geometry.dispose();
    this.atmosphere.material.dispose();
    this.updateRings({ ...this.params, rings: { ...this.params.rings, enabled: false } });
  }
}
