import * as THREE from 'three';
import { CITY_PATTERNS, type PlanetParams } from '../../../shared/planet.ts';
import { citySites, PlanetBaker, seedVector } from './bake.ts';
import { moonPlacement } from '../../../shared/moons.ts';
import { ringAtlas, ringBelts, ringCanvas, ringGeometry } from './rings.ts';
import { addRingShadow, cloudLayerMaterial, createRingShadowUniforms, RING_GLSL } from './ringShadow.ts';
import atmosphereSrc from './glsl/atmosphere.glsl?raw';
import { depthProxy } from '../depthProxy.ts';
import { CloudVolume } from './cloudVolume.ts';
import { PaintMask } from './paintMask.ts';
import type { LatLon } from '../../../shared/paint.ts';

const [atmVertex, atmFragment] = atmosphereSrc.split('//#fragment');

const CLOUD_RADIUS = 1.006;
/** Voiles d'altitude : au-dessus des nuages. */
const CIRRUS_RADIUS = 1.013;
const SUN_INTENSITY = 14;
/** Intensité de la lumière directionnelle de la visionneuse (Viewer.sun). */
const SUN_LIGHT = 3.2;
const WHITE = new THREE.Color(1, 1, 1);

/** Planète affichée dans la visionneuse. Rayon 1 en unités de scène. */
export class PlanetObject extends THREE.Group {
  readonly baker: PlanetBaker;
  private tilt = new THREE.Group();
  private spin = new THREE.Group();
  private surface: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private clouds: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  /** Sommets des nuages épais, un peu plus haut que la couche des nuages (relief au bord et de près). */
  private cloudTops: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  /** Voiles d'altitude (cirrus), plus haut encore. Les deux tournent avec les nuages (enfants). */
  private cirrus: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  /** Nuages volumétriques (option) : remplacent les deux couches basses. */
  private volume: CloudVolume;
  private atmosphere: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  /** Profondeur de l'atmosphère pour la profondeur de champ (sinon son halo serait flou comme le fond). */
  private atmosphereDepth = depthProxy(new THREE.SphereGeometry(1, 48, 24));
  private rings: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  private ringTexture: THREE.CanvasTexture | null = null;
  private ringUniforms = createRingShadowUniforms();
  /** Lunes : de petites planètes sur le plan de l'équateur ; `key` évite de les recalculer pour rien. */
  private moonGroup = new THREE.Group();
  private moons: { object: PlanetObject; key: string; radius: number }[] = [];
  private volumeLite = false;
  params!: PlanetParams;
  /** Paramètres des textures précalculées (voir `update`). */
  private bakeKey = '';
  private readonly inverseWorld = new THREE.Matrix4();
  private readonly sunRadiance = new THREE.Color(SUN_LIGHT, SUN_LIGHT, SUN_LIGHT);
  /** Retouches peintes (pinceau, gomme), lues par le précalcul. */
  readonly paint = new PaintMask();
  /** Mode peinture : rotation arrêtée, nuages masqués (on voit le sol qu'on peint), cercle du pinceau. */
  private painting = false;
  private cloudsShown = false;
  private brush: THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial> | null = null;

  constructor(private renderer: THREE.WebGLRenderer) {
    super();
    this.baker = new PlanetBaker(renderer);
    this.add(this.tilt);
    this.tilt.add(this.spin);
    this.moonGroup.name = 'lunes';
    this.tilt.add(this.moonGroup);

    this.surface = new THREE.Mesh(new THREE.SphereGeometry(1, 256, 128), new THREE.MeshStandardMaterial({ metalness: 0, fog: false }));
    // La planète projette son ombre sur les anneaux ; l'ombre des anneaux est calculée dans le shader.
    // Projection activée seulement s'il y a des anneaux (voir `update`).
    addRingShadow(this.surface.material, this.ringUniforms, 'surface');
    this.spin.add(this.surface);

    // Trois couches sur la même sphère, mises à l'échelle (dessinées de bas en haut).
    const cloudSphere = new THREE.SphereGeometry(CLOUD_RADIUS, 192, 96);
    this.clouds = new THREE.Mesh(cloudSphere, cloudLayerMaterial(this.ringUniforms, 0));
    this.clouds.renderOrder = 1;
    this.spin.add(this.clouds);
    this.cloudTops = new THREE.Mesh(cloudSphere, cloudLayerMaterial(this.ringUniforms, 1));
    this.cloudTops.renderOrder = 1.1;
    this.clouds.add(this.cloudTops);
    this.cirrus = new THREE.Mesh(cloudSphere, cloudLayerMaterial(this.ringUniforms, 2));
    this.cirrus.renderOrder = 1.2;
    this.cirrus.scale.setScalar(CIRRUS_RADIUS / CLOUD_RADIUS);
    this.clouds.add(this.cirrus);
    this.volume = new CloudVolume(this.ringUniforms);
    this.clouds.add(this.volume);

    this.atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 96, 48),
      new THREE.ShaderMaterial({
        vertexShader: atmVertex,
        fragmentShader: RING_GLSL + atmFragment,
        uniforms: {
          ...this.ringUniforms,
          uCenter: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uAtmRadius: { value: 1.05 },
          uSunDir: { value: new THREE.Vector3(1, 0, 0) },
          uBeta: { value: new THREE.Vector3() },
          uMie: { value: 0 },
          uSunIntensity: { value: SUN_INTENSITY },
          uSunColor: { value: new THREE.Color(1, 1, 1) },
        },
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    // Après les anneaux (voir atmosphere.glsl).
    this.atmosphere.renderOrder = 3;
    // Caméra hors de la coque : face avant avec test de profondeur, pour qu'un objet placé devant
    // (une lune, une autre planète) masque l'atmosphère. Caméra dans la coque : face arrière, sans test.
    this.atmosphere.onBeforeRender = (_r, _s, camera) => {
      const u = this.atmosphere.material.uniforms;
      const outside = camera.position.distanceTo(u.uCenter.value) > u.uAtmRadius.value * 1.02;
      this.atmosphere.material.side = outside ? THREE.FrontSide : THREE.BackSide;
      this.atmosphere.material.depthTest = outside;
    };
    this.add(this.atmosphere);
    this.add(this.atmosphereDepth);
  }

  /**
   * Recalcule les textures (largeur de l'équirectangulaire) et met à jour les matériaux. `detailWidth` :
   * largeur d'après laquelle le relief fin se règle ; pendant un glissement de curseur (textures réduites),
   * celle du rendu complet. Réglé sur les textures réduites, il s'allumait partout et s'éteignait au
   * relâchement du curseur (signalé par Hugo).
   */
  update(p: PlanetParams, width: number, detailWidth = width) {
    this.params = p;
    // Textures refaites seulement si ce qu'elles dessinent a changé : l'atmosphère, les anneaux,
    // l'orientation ou une lune se retouchent sans tout recalculer (avant : 4096 px à chaque curseur).
    this.paint.sync(p.paint);
    const bakeKey = JSON.stringify([width, p.seed, p.kind, p.terrain, p.ocean, p.land, p.ice, p.lava, p.clouds, p.storms, p.gas, p.gasStorms, p.cities, this.paint.key]);
    if (bakeKey !== this.bakeKey) {
      this.bakeFor(width);
      this.bakeKey = bakeKey;
    }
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
    const cities = this.hasCities;
    this.ringUniforms.uCityMap.value = cities ? b.texture('cities') : null;
    this.ringUniforms.uCityIntensity.value = cities ? p.cities.intensity * 1.5 : 0;
    // Relief fin de près (voir ringShadow.ts) : sol des planètes telluriques seulement.
    this.ringUniforms.uDetailTexel.value = (2 * Math.PI) / detailWidth;
    this.ringUniforms.uDetail.value = p.kind === 'terrestrial' ? Math.min(p.terrain.relief, 2) : 0;
    this.ringUniforms.uCityDetail.value = p.kind === 'gas' && p.cities.amount > 0 ? Math.min(1, p.cities.day * 2.5) : 0;
    this.ringUniforms.uCityFine.value = p.kind === 'terrestrial' && cities ? 1 : 0;
    this.ringUniforms.uCityPattern.value = Math.max(0, CITY_PATTERNS.indexOf(p.cities.pattern));
    this.ringUniforms.uCityScale.value = p.cities.blockSize;
    this.ringUniforms.uCityDayColor.value.set(p.cities.dayColor);
    // Villes en flocons : mêmes sites et même croissance que le précalcul (flake.glsl).
    if (p.kind === 'gas' && p.cities.amount > 0) {
      const ru = this.ringUniforms;
      citySites(p.seed).forEach((v, i) => ru.uFlakeSites.value[i].copy(v));
      ru.uFlakeAmount.value = p.cities.amount;
      ru.uFlakeMetro.value = p.cities.metro;
      ru.uFlakeSeed.value.copy(seedVector(p.seed));
    }
    m.needsUpdate = true;

    const rocky = p.kind === 'terrestrial' && p.clouds.opacity > 0;
    const low = rocky && p.clouds.coverage > 0;
    const high = rocky && p.clouds.cirrus > 0;
    for (const [mesh, layer] of [[this.clouds, 'clouds'], [this.cloudTops, 'clouds'], [this.cirrus, 'cirrus']] as const) {
      mesh.material.map = b.texture(layer);
      mesh.material.needsUpdate = true;
    }
    // La couche des nuages porte les deux autres (elles tournent avec elle) : elle reste affichée, vide, pour les
    // voiles seuls (sa carte est alors transparente).
    this.cloudsShown = low || high;
    this.clouds.visible = this.cloudsShown && !this.painting;
    // Nuages volumétriques : la couche des nuages ne fait plus que porter les autres (matériau masqué).
    const volumetric = low && p.clouds.volumetric;
    this.clouds.material.visible = !volumetric;
    this.volume.visible = volumetric;
    this.volume.set(p.clouds.thickness, p.clouds.size, p.clouds.color, this.sunRadiance, p.atmosphere.enabled ? p.atmosphere.density : 0, 1 + p.atmosphere.thickness);
    this.cloudTops.visible = low && !volumetric && p.clouds.thickness > 0.05;
    this.cloudTops.scale.setScalar((CLOUD_RADIUS + 0.004 * p.clouds.thickness) / CLOUD_RADIUS);
    this.cirrus.visible = high;
    const ru = this.ringUniforms;
    ru.uCloudMap.value = b.texture('clouds');
    ru.uCirrusMap.value = b.texture('cirrus');
    ru.uCloudShadow.value = (low || high) && !this.painting ? p.clouds.shadows : 0;
    ru.uCloudThick.value = p.clouds.thickness;
    // Couchant rougi seulement avec une atmosphère (d'autant plus qu'elle est dense).
    ru.uSunset.value = p.atmosphere.enabled ? Math.min(1, p.atmosphere.density * 0.8) : 0;

    this.updateAtmosphere(p);
    this.updateRings(p);
    this.updateMoons(p, width, detailWidth);
    // L'ombre portée ne sert qu'aux anneaux (la planète et ses lunes s'y projettent) : sans anneaux, pas
    // de rendu de la carte d'ombre à chaque image (environ 10 % d'une image sur une petite machine).
    this.surface.castShadow = p.rings.enabled;
    for (const m of this.moons) m.object.surface.castShadow = p.rings.enabled;
    // Axe incliné de `tilt` sur le côté, puis tourné de `azimuth` autour de la verticale (vers la caméra à 90°).
    this.tilt.rotation.set(0, THREE.MathUtils.degToRad(p.orientation.azimuth), THREE.MathUtils.degToRad(p.orientation.tilt));
  }

  private updateMoons(p: PlanetParams, width: number, detailWidth: number) {
    const moons = p.moons ?? [];
    while (this.moons.length > moons.length) {
      const m = this.moons.pop()!;
      this.moonGroup.remove(m.object);
      m.object.dispose();
    }
    moons.forEach((moon, i) => {
      const { radius, position } = moonPlacement(moon, p.radiusKm);
      let entry = this.moons[i];
      if (!entry) {
        entry = { object: new PlanetObject(this.renderer), key: '', radius };
        entry.object.setVolumeLite(this.volumeLite);
        this.moonGroup.add(entry.object);
        this.moons.push(entry);
      }
      entry.radius = radius;
      // Résolution selon la taille de la lune par rapport à la planète (au moins 256 px).
      const widthFor = (planet: number) => Math.min(planet, Math.max(256, 2 ** Math.ceil(Math.log2(planet * radius * 2))));
      const w = widthFor(width);
      const dw = widthFor(detailWidth);
      // Le rayon (en km) ne change pas les textures : il n'entre pas dans la clé.
      const key = JSON.stringify({ ...moon.params, radiusKm: 0 }) + w + ':' + dw;
      if (key !== entry.key) {
        entry.object.update(moon.params, w, dw);
        entry.key = key;
      }
      entry.object.name = `lune_${i + 1}`;
      entry.object.scale.setScalar(radius);
      entry.object.position.set(...position);
      // Rotation propre : quelle face de la lune regarde la planète.
      entry.object.rotation.y = THREE.MathUtils.degToRad(moon.spin);
    });
  }

  /**
   * Lune sous un rayon (coordonnées du monde), ou -1. Une lune cachée par la planète
   * (derrière elle) n'est pas sélectionnée.
   */
  pickMoon(ray: THREE.Ray): number {
    const hit = (center: THREE.Vector3, r: number) => {
      const oc = ray.origin.clone().sub(center);
      const b = oc.dot(ray.direction);
      const h = b * b - (oc.lengthSq() - r * r);
      return h < 0 ? Infinity : -b - Math.sqrt(h);
    };
    const scale = this.getWorldScale(new THREE.Vector3()).x;
    const planetHit = hit(this.getWorldPosition(new THREE.Vector3()), scale);
    let best = -1;
    let bestT = planetHit;
    this.moons.forEach((m, i) => {
      // Un peu plus large que la lune : plus facile à viser quand elle est petite à l'écran.
      const t = hit(m.object.getWorldPosition(new THREE.Vector3()), m.radius * scale * 1.15);
      if (t > 0 && t < bestT) {
        best = i;
        bestT = t;
      }
    });
    return best;
  }

  /** Lunes exportables, avec leur placement (repère de l'équateur, planète de rayon 1). */
  get moonParts() {
    return this.moons.map((m) => ({ object: m.object, radius: m.radius }));
  }

  /** Précalcul des textures à cette largeur, retouches peintes comprises (aperçu, export). */
  bakeFor(width: number) {
    const p = this.params;
    this.baker.bake(p, width, { texture: this.paint.texture, painted: this.paint.painted, cities: this.paint.shows('cities') });
  }

  /** La planète a des villes : par le curseur, ou peintes (planète tellurique). */
  get hasCities(): boolean {
    const p = this.params;
    return p.cities.amount > 0 || (p.kind === 'terrestrial' && this.paint.shows('cities'));
  }

  /**
   * Coup de pinceau en cours : textures refaites tout de suite à cette largeur (réduite pendant le tracé),
   * sans attendre que la fiche change (le coup n'y entre qu'au relâchement).
   */
  repaint(width: number, detailWidth = width) {
    // Tout le chemin d'`update` : à une autre largeur, le précalcul a de nouvelles cibles, que les matériaux
    // doivent reprendre (avant, ils gardaient les anciennes, libérées : il ne restait que l'océan).
    this.bakeKey = '';
    this.update(this.params, width, detailWidth);
    // Le rendu complet suivra (relâchement) : il devra refaire les textures.
    this.bakeKey = '';
  }

  /** Point de la surface sous un rayon (coordonnées du monde), en latitude et longitude ; null hors de la planète. */
  surfacePoint(ray: THREE.Ray): LatLon | null {
    this.surface.updateWorldMatrix(true, false);
    const local = ray.clone().applyMatrix4(this.inverseWorld.copy(this.surface.matrixWorld).invert());
    const hit = local.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
    if (!hit) return null;
    hit.normalize();
    return { lat: Math.asin(THREE.MathUtils.clamp(hit.y, -1, 1)), lon: Math.atan2(hit.z, -hit.x) };
  }

  /** Mode peinture : la planète ne tourne plus et ses nuages s'effacent, le temps de peindre. */
  setPainting(on: boolean) {
    this.painting = on;
    // Les couches de nuages sont enfants de `clouds` : la masquer suffit (voir `update`).
    if (this.params) {
      this.clouds.visible = !on && this.cloudsShown;
      // Ni les nuages, ni leurs ombres sur le sol.
      this.ringUniforms.uCloudShadow.value = !on && this.cloudsShown ? this.params.clouds.shadows : 0;
    }
    if (!on) this.showBrush(null, 0, false);
  }

  /** Cercle du pinceau sur la surface (null : caché) ; rouge pour la gomme. */
  showBrush(at: LatLon | null, size: number, erase: boolean) {
    if (!at) {
      if (this.brush) this.brush.visible = false;
      return;
    }
    if (!this.brush) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(96 * 3), 3));
      this.brush = new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false, fog: false }));
      this.brush.renderOrder = 10;
      this.brush.frustumCulled = false;
      this.spin.add(this.brush);
    }
    const c = new THREE.Vector3(-Math.cos(at.lon) * Math.cos(at.lat), Math.sin(at.lat), Math.sin(at.lon) * Math.cos(at.lat));
    const e1 = new THREE.Vector3(0, 1, 0).cross(c);
    if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0);
    e1.normalize();
    const e2 = c.clone().cross(e1);
    const pos = this.brush.geometry.getAttribute('position') as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      p.copy(c).multiplyScalar(Math.cos(size)).addScaledVector(e1, Math.sin(size) * Math.cos(a)).addScaledVector(e2, Math.sin(size) * Math.sin(a)).multiplyScalar(1.004);
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    pos.needsUpdate = true;
    this.brush.material.color.set(erase ? 0xff6b6b : 0xffffff);
    this.brush.visible = true;
  }

  /** Après un précalcul fait ailleurs (export), les textures de la planète devront être refaites. */
  forgetBake() {
    this.bakeKey = '';
  }

  /** Après un précalcul fait ailleurs (export), les lunes devront être recalculées. */
  forgetMoonBakes() {
    for (const m of this.moons) m.key = '';
  }

  private updateAtmosphere(p: PlanetParams) {
    const a = p.atmosphere;
    this.atmosphere.visible = a.enabled && a.density > 0;
    const u = this.atmosphere.material.uniforms;
    const atmR = 1 + a.thickness;
    this.atmosphere.scale.setScalar(atmR);
    // Le bas de l'atmosphère, là où son halo est visible (au-delà, le ciel reste « au fond »).
    this.atmosphereDepth.visible = this.atmosphere.visible;
    this.atmosphereDepth.scale.setScalar(1 + a.thickness * 0.35);
    u.uAtmRadius.value = atmR;
    const col = new THREE.Color(a.color); // linéaire
    // Normalisé par l'épaisseur pour qu'une atmosphère épaisse ne sature pas.
    const k = (a.density * 0.9) / a.thickness;
    u.uBeta.value.set(col.r, col.g, col.b).multiplyScalar(k);
    u.uMie.value = k * 0.08;
    // Lumière du ciel sur le sol : couleur de l'atmosphère, d'autant plus forte qu'elle est dense.
    const fill = this.atmosphere.visible ? 0.14 * Math.min(a.density, 1.5) : 0;
    this.ringUniforms.uSkyFill.value.copy(col).multiplyScalar(fill / Math.max(col.r, col.g, col.b, 1e-3));
  }

  private updateRings(p: PlanetParams) {
    for (const ring of this.rings) {
      this.tilt.remove(ring);
      for (const proxy of ring.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) proxy.material.dispose();
      ring.geometry.dispose();
      ring.material.map?.dispose();
      ring.material.dispose();
    }
    this.rings = [];
    this.ringTexture?.dispose();
    this.ringTexture = null;
    const r = p.rings;
    if (!r.enabled) {
      this.ringUniforms.uRingCount.value = 0;
      return;
    }
    const belts = ringBelts(p);
    // Atlas pour l'ombre (lu au niveau 0, sans mipmaps : les rangées ne se mélangent jamais) ;
    // chaque ceinture affichée a sa propre texture, avec mipmaps.
    this.ringTexture = new THREE.CanvasTexture(ringAtlas(p, belts));
    this.ringTexture.colorSpace = THREE.SRGBColorSpace;
    this.ringTexture.generateMipmaps = false;
    this.ringTexture.minFilter = THREE.LinearFilter;
    this.ringUniforms.uRingMap.value = this.ringTexture;
    this.ringUniforms.uRingCount.value = belts.length;
    belts.forEach((belt, i) => {
      const map = new THREE.CanvasTexture(ringCanvas(p, 2048, i));
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      const mat = new THREE.MeshStandardMaterial({
        name: 'anneaux',
        map,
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
      const mesh = new THREE.Mesh(ringGeometry(belt.inner, belt.outer), mat);
      mesh.name = i === 0 ? 'anneaux' : `anneaux_${i + 1}`;
      mesh.rotation.set(0, belt.yaw, 0);
      mesh.rotateX(belt.tilt);
      mesh.userData.belt = belt;
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      // Profondeur des parties assez opaques de l'anneau (profondeur de champ).
      mesh.add(depthProxy(mesh.geometry, { side: THREE.DoubleSide, map, alphaTest: 0.3 }));
      this.rings.push(mesh);
      this.tilt.add(mesh);
    });
  }


  /** Rayon englobant (anneaux compris), en unités de scène. */
  get extent(): number {
    const p = this.params;
    if (!p) return 1;
    return Math.max(1 + (p.atmosphere.enabled ? p.atmosphere.thickness : 0), p.rings.enabled ? Math.max(p.rings.outer, p.rings.inner + 0.05) : 0);
  }

  /** `sunColor` : couleur de la lumière, pour l'atmosphère (la surface suit la lumière directionnelle). */
  tick(dt: number, sunDir: THREE.Vector3, sunColor = WHITE) {
    if (!this.params) return;
    const s = this.params.orientation.spin;
    for (const m of this.moons) m.object.tick(dt, sunDir, sunColor);
    if (!this.painting) {
      this.spin.rotation.y += dt * s * 0.25;
      this.clouds.rotation.y += dt * s * 0.03;
    }
    this.ringUniforms.uCloudTurn.value = this.clouds.rotation.y;
    const u = this.atmosphere.material.uniforms;
    this.getWorldPosition(u.uCenter.value);
    u.uSunDir.value.copy(sunDir).normalize();
    u.uSunColor.value.copy(sunColor);
    // Lumière reçue par les nuages volumétriques (même intensité que la lumière directionnelle).
    this.sunRadiance.copy(sunColor).multiplyScalar(SUN_LIGHT);
    this.volume.material.uniforms.uSunRad.value.copy(this.sunRadiance);
    u.uRadius.value = this.getWorldScale(new THREE.Vector3()).x;
    u.uAtmRadius.value = u.uRadius.value * (1 + this.params.atmosphere.thickness);

    const ru = this.ringUniforms;
    // La direction du soleil sert aussi aux lumières des villes.
    ru.uRingSunDir.value.copy(u.uSunDir.value);
    // Soleil dans le repère de la surface (qui tourne) : ombres portées des îlots des villes flottantes.
    ru.uSunLocal.value.copy(u.uSunDir.value).transformDirection(this.inverseWorld.copy(this.surface.matrixWorld).invert());
    const scale = u.uRadius.value;
    ru.uRingCenter.value.copy(u.uCenter.value);
    const q = new THREE.Quaternion();
    this.rings.forEach((ring, i) => {
      const belt = ring.userData.belt as { inner: number; outer: number };
      ru.uRingNormals.value[i].set(0, 1, 0).applyQuaternion(ring.getWorldQuaternion(q));
      ru.uRingInner.value[i] = belt.inner * scale;
      ru.uRingOuter.value[i] = belt.outer * scale;
    });
  }

  /** Nuages volumétriques allégés (qualité basse), lunes comprises. */
  setVolumeLite(on: boolean) {
    this.volumeLite = on;
    this.volume.setLite(on);
    for (const m of this.moons) m.object.setVolumeLite(on);
  }

  /**
   * Compile d'avance le shader des nuages volumétriques (masqué par défaut : sinon compilé quand on coche la
   * case, page figée un instant). Visibilité changée le temps de l'appel seulement.
   */
  warmUpVolume(compile: (o: THREE.Object3D) => Promise<void>): Promise<void> {
    const shown = this.volume.visible;
    this.volume.visible = true;
    const done = compile(this.volume);
    this.volume.visible = shown;
    return done;
  }

  /** Meshes exportables (sans l'atmosphère, qui est un effet de rendu). */
  get exportParts() {
    return { surface: this.surface, clouds: this.clouds, cirrus: this.cirrus, rings: this.rings, tilt: this.tilt.rotation };
  }

  dispose() {
    for (const m of this.moons) m.object.dispose();
    this.moons = [];
    this.baker.dispose();
    this.paint.dispose();
    this.brush?.geometry.dispose();
    this.brush?.material.dispose();
    this.surface.geometry.dispose();
    this.surface.material.dispose();
    this.clouds.geometry.dispose();
    for (const m of [this.clouds, this.cloudTops, this.cirrus]) m.material.dispose();
    this.volume.dispose();
    this.atmosphere.geometry.dispose();
    this.atmosphere.material.dispose();
    this.atmosphereDepth.geometry.dispose();
    this.atmosphereDepth.material.dispose();
    this.updateRings({ ...this.params, rings: { ...this.params.rings, enabled: false } });
  }
}
