import * as THREE from 'three';
import type { PlanetParams } from '../../../shared/planet.ts';
import { random } from '../../../shared/moons.ts';
import { MAX_PLATES, tectonicPlates } from '../../../shared/tectonics.ts';
import noiseSrc from '../glsl/noise.glsl?raw';
import capsSrc from './glsl/caps.glsl?raw';
import flakeSrc from './glsl/flake.glsl?raw';
import heightSrc from './glsl/height.frag?raw';
import surfaceSrc from './glsl/surface.frag?raw';

const VERTEX = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const withNoise = (src: string) => src.replace('#include <noise>', noiseSrc).replace('#include <caps>', capsSrc).replace('#include <flake>', flakeSrc);

export type Layer = 'map' | 'normal' | 'rough' | 'emissive' | 'clouds' | 'cities' | 'cirrus';
const OUTPUT: Record<Layer, number> = { map: 0, normal: 1, rough: 2, emissive: 3, clouds: 4, cities: 5, cirrus: 6 };
const SRGB_LAYERS: Layer[] = ['map', 'emissive', 'clouds', 'cities', 'cirrus'];
const LAYERS: Layer[] = ['map', 'normal', 'rough', 'emissive', 'clouds', 'cities', 'cirrus'];
/** Couches précalculées à demi-largeur (motifs doux : voiles d'altitude). */
const HALF_LAYERS: Layer[] = ['cirrus'];

/** Décalage de bruit déterministe à partir de la graine (petit, pour garder la précision float). */
export function seedVector(seed: number): THREE.Vector3 {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return new THREE.Vector3(rnd() * 60, rnd() * 60, rnd() * 60);
}

/** Convertit la couverture océanique (0..1) en seuil de hauteur (la hauteur suit à peu près une gaussienne). */
export function seaThreshold(level: number): number {
  if (level <= 0.01) return -10;
  if (level >= 0.99) return 10;
  return 0.1 * Math.log(level / (1 - level));
}

const color = (hex: string) => new THREE.Color(hex); // converti en linéaire par three

export class PlanetBaker {
  private quad: THREE.Mesh;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private heightMat: THREE.RawShaderMaterial;
  /** Uniformes de la passe 2, partagés par toutes ses variantes. */
  private surfaceUniforms: Record<string, THREE.IUniform>;
  private variants = new Map<string, THREE.RawShaderMaterial>();
  private heightRT: THREE.WebGLRenderTarget | null = null;
  readonly targets = new Map<Layer, THREE.WebGLRenderTarget>();
  width = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.heightMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERTEX,
      fragmentShader: withNoise(heightSrc),
      uniforms: {
        uSeed: { value: new THREE.Vector3() },
        uScale: { value: 1 }, uDetail: { value: 7 }, uWarp: { value: 0 },
        uMountains: { value: 0 }, uRidges: { value: 0 }, uErosion: { value: 0 }, uErosionOctaves: { value: 1 }, uCaps: { value: 0 }, uCapsBalance: { value: 0 }, uCapsEdge: { value: 0.5 }, uCraters: { value: 0 },
        uTectonics: { value: 0 }, uPlateCount: { value: 0 },
        uPlates: { value: Array.from({ length: MAX_PLATES }, () => new THREE.Vector4()) },
        uPlateSpin: { value: Array.from({ length: MAX_PLATES }, () => new THREE.Vector3()) },
        uLandNorth: { value: 0 }, uLandEquator: { value: 0 }, uCraterSize: { value: 1 },
      },
    });
    this.surfaceUniforms = Object.fromEntries(
        ['uHeight', 'uTexel', 'uSeed', 'uSea', 'uDeep', 'uShallow', 'uLowland', 'uForest', 'uForests', 'uDry', 'uHighland',
          'uRock', 'uSnow', 'uMoisture', 'uSnowLine', 'uCaps', 'uIce', 'uLava', 'uVolcanoes', 'uLavaColor', 'uBands', 'uTurbulence',
          'uContrast', 'uStorms', 'uGas1', 'uGas2', 'uGas3', 'uStormColor', 'uCloudCoverage', 'uCloudScale',
          'uCloudSwirl', 'uCloudOpacity', 'uCloudColor', 'uCapsBalance', 'uCapsEdge', 'uCapsFade', 'uCloudEquator', 'uCloudBands', 'uCyclones',
          'uCycloneSize', 'uCycloneLatitude', 'uCirrus', 'uCities', 'uCityColor', 'uCityDayColor', 'uCityDay', 'uStormGreat', 'uStormSize', 'uStormStretch',
          'uStormSwirl', 'uStormLatitude', 'uStormStrength', 'uStormGreatPos', 'uCitySites', 'uCityMetro', 'uVolcanoSites', 'uPaint', 'uPainted'].map((k) => [k, { value: null as unknown }]),
    );
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.heightMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Variante de la passe 2 pour une sortie et un type de planète (créée au premier besoin). */
  private surfaceMat(kind: number, output: number): THREE.RawShaderMaterial {
    const key = `${kind}/${output}`;
    let mat = this.variants.get(key);
    if (!mat) {
      mat = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: VERTEX,
        fragmentShader: withNoise(surfaceSrc),
        defines: { OUTPUT: output, KIND: kind },
        uniforms: this.surfaceUniforms,
      });
      this.variants.set(key, mat);
    }
    return mat;
  }

  /**
   * Compile d'avance, en parallèle et sans bloquer la page, tous les shaders du précalcul : sinon le premier
   * précalcul les compile un à un en figeant l'interface (plusieurs secondes sous Windows). Les programmes
   * compilés sont partagés par tous les précalculateurs (cache de three, même source).
   */
  warmUp(): Promise<void> {
    const scene = new THREE.Scene();
    const geometry = this.quad.geometry;
    scene.add(new THREE.Mesh(geometry, this.heightMat));
    for (const kind of [0, 1]) for (const layer of LAYERS) scene.add(new THREE.Mesh(geometry, this.surfaceMat(kind, OUTPUT[layer])));
    scene.traverse((o) => (o.frustumCulled = false));
    return this.renderer.compileAsync(scene, this.camera).then(() => undefined);
  }

  private ensureTargets(width: number) {
    if (this.width === width) return;
    this.disposeTargets();
    const height = width / 2;
    const floatOk = this.renderer.extensions.has('EXT_color_buffer_float');
    this.heightRT = new THREE.WebGLRenderTarget(width, height, {
      type: floatOk ? THREE.FloatType : THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      wrapS: THREE.RepeatWrapping,
    });
    for (const layer of LAYERS) if (layer !== 'cities') this.targets.set(layer, this.makeTarget(layer, width));
    this.width = width;
  }

  /** Cible d'une couche ; celle des villes n'est créée que pour une planète habitée. */
  private makeTarget(layer: Layer, width: number) {
    if (HALF_LAYERS.includes(layer)) width /= 2;
    return new THREE.WebGLRenderTarget(width, width / 2, {
        type: THREE.UnsignedByteType,
        colorSpace: SRGB_LAYERS.includes(layer) ? THREE.SRGBColorSpace : THREE.NoColorSpace,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        wrapS: THREE.RepeatWrapping,
        anisotropy: this.renderer.capabilities.getMaxAnisotropy(),
      });
  }

  /**
   * `paint` : retouches peintes (`PaintMask`) : texture lue par la passe 2, et si des villes y sont peintes
   * (la carte des villes est alors nécessaire même sans urbanisation).
   */
  bake(p: PlanetParams, width: number, paint?: { texture: THREE.Texture; painted: boolean; cities: boolean }) {
    this.ensureTargets(width);
    const seed = seedVector(p.seed);
    const prevTarget = this.renderer.getRenderTarget();

    if (p.kind === 'terrestrial') {
      const h = this.heightMat.uniforms;
      h.uSeed.value.copy(seed);
      h.uScale.value = 1.6 / p.terrain.size; // taille → fréquence du bruit
      h.uDetail.value = p.terrain.detail;
      h.uWarp.value = p.terrain.warp;
      h.uMountains.value = p.terrain.mountains;
      h.uRidges.value = p.terrain.ridges;
      h.uErosion.value = p.terrain.erosion;
      h.uCaps.value = p.ice.caps;
      h.uCapsBalance.value = p.ice.balance;
      h.uCapsEdge.value = p.ice.edge;
      // Cellule de la k-ième octave : 1 / (40·2^k) radian, au moins trois texels (2π / largeur chacun).
      h.uErosionOctaves.value = Math.max(1, Math.log2(width / (40 * 6 * Math.PI)) + 1);
      h.uCraters.value = p.terrain.craters;
      h.uLandNorth.value = p.terrain.north;
      h.uLandEquator.value = p.terrain.equator;
      h.uCraterSize.value = p.terrain.craterSize;
      // Plaques tectoniques : autant de continents qu'il faut pour la part de terres voulue.
      const plates = tectonicPlates(p.seed, p.terrain.plates, Math.min(1, 1.1 * (1 - p.ocean.level)));
      h.uTectonics.value = p.terrain.tectonics;
      h.uPlateCount.value = plates.length;
      plates.forEach((pl, i) => {
        (h.uPlates.value as THREE.Vector4[])[i].set(...pl.center, pl.continental ? 1 : 0);
        (h.uPlateSpin.value as THREE.Vector3[])[i].set(...pl.spin);
      });
      this.quad.material = this.heightMat;
      this.renderer.setRenderTarget(this.heightRT);
      this.renderer.render(this.scene, this.camera);
    }

    const u = this.surfaceUniforms;
    const set = (k: string, v: unknown) => (u[k].value = v);
    set('uHeight', this.heightRT!.texture);
    set('uTexel', new THREE.Vector2(1 / width, 2 / width));
    set('uSeed', seed);
    set('uSea', seaThreshold(p.ocean.level));
    set('uDeep', color(p.ocean.deep));
    set('uShallow', color(p.ocean.shallow));
    set('uLowland', color(p.land.lowland));
    set('uForest', color(p.land.forest));
    set('uForests', p.land.forests);
    set('uDry', color(p.land.dry));
    set('uHighland', color(p.land.highland));
    set('uRock', color(p.land.rock));
    set('uSnow', color(p.land.snow));
    set('uMoisture', p.land.moisture);
    set('uSnowLine', p.land.snowLine);
    set('uCaps', p.ice.caps);
    set('uIce', color(p.ice.color));
    set('uLava', p.lava.amount);
    set('uVolcanoes', p.lava.volcanoes);
    set('uLavaColor', color(p.lava.color));
    set('uBands', p.gas.bands);
    set('uTurbulence', p.gas.turbulence);
    set('uContrast', p.gas.contrast);
    set('uStorms', p.gasStorms.count);
    set('uStormGreat', p.gasStorms.great);
    set('uStormSize', p.gasStorms.size);
    set('uStormStretch', p.gasStorms.stretch);
    set('uStormSwirl', p.gasStorms.swirl);
    set('uStormLatitude', THREE.MathUtils.degToRad(p.gasStorms.latitude));
    set('uStormGreatPos', new THREE.Vector2(THREE.MathUtils.degToRad(p.gasStorms.greatLatitude), THREE.MathUtils.degToRad(p.gasStorms.greatLongitude)));
    set('uStormStrength', p.gasStorms.strength);
    set('uGas1', color(p.gas.color1));
    set('uGas2', color(p.gas.color2));
    set('uGas3', color(p.gas.color3));
    set('uStormColor', color(p.gasStorms.color));
    set('uCloudCoverage', p.clouds.coverage);
    set('uCloudScale', 2.5 / p.clouds.size);
    set('uCloudSwirl', p.clouds.swirl);
    set('uCloudOpacity', p.clouds.opacity);
    set('uCloudColor', color(p.clouds.color));
    set('uCapsBalance', p.ice.balance);
    set('uCapsEdge', p.ice.edge);
    set('uCapsFade', p.ice.transition);
    set('uCities', p.cities.amount);
    set('uCityColor', color(p.cities.color));
    set('uCityDayColor', color(p.cities.dayColor));
    set('uCityDay', p.cities.day);
    set('uCitySites', citySites(p.seed));
    set('uVolcanoSites', volcanoSites(p.seed));
    set('uCityMetro', p.cities.metro);
    set('uCloudEquator', p.clouds.equator);
    set('uCloudBands', p.clouds.bands);
    set('uCirrus', p.kind === 'terrestrial' ? p.clouds.cirrus : 0);
    set('uPaint', paint?.texture ?? null);
    set('uPainted', p.kind === 'terrestrial' && paint?.painted ? 1 : 0);
    set('uCyclones', p.storms.count);
    set('uCycloneSize', p.storms.size);
    set('uCycloneLatitude', THREE.MathUtils.degToRad(p.storms.latitude));

    const kind = p.kind === 'gas' ? 1 : 0;
    // Villes : couche calculée (et allouée) seulement si la planète en a.
    const cities = p.cities.amount > 0 || (p.kind === 'terrestrial' && !!paint?.cities);
    if (cities && !this.targets.has('cities')) this.targets.set('cities', this.makeTarget('cities', width));
    for (const layer of LAYERS) {
      if (layer === 'cities' && !cities) continue;
      this.quad.material = this.surfaceMat(kind, OUTPUT[layer]);
      this.renderer.setRenderTarget(this.targets.get(layer)!);
      this.renderer.render(this.scene, this.camera);
    }
    this.renderer.setRenderTarget(prevTarget);
  }

  texture(layer: Layer): THREE.Texture {
    return this.targets.get(layer)!.texture;
  }

  /** Relit une couche dans un canvas (orientation image standard : nord en haut). */
  toCanvas(layer: Layer): HTMLCanvasElement {
    const rt = this.targets.get(layer)!;
    const { width, height } = rt;
    const px = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, width, height, px);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(width, height);
    const row = width * 4;
    for (let y = 0; y < height; y++) img.data.set(px.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  private disposeTargets() {
    this.heightRT?.dispose();
    for (const rt of this.targets.values()) rt.dispose();
    this.targets.clear();
    this.width = 0;
  }

  dispose() {
    this.disposeTargets();
    this.heightMat.dispose();
    for (const mat of this.variants.values()) mat.dispose();
    this.quad.geometry.dispose();
  }
}

/** Nombre de sites de villes candidats (`CITY_SITES` dans surface.frag). */
const CITY_SITES = 96;

/**
 * Sites des villes : directions tirées au hasard sur la sphère, dans leur ordre de naissance. Le shader
 * ne garde que ceux qui tombent sur des terres habitables ; l'urbanisation fait naître les premiers,
 * puis les suivants, et grandir chacun.
 */
export function citySites(seed: number): THREE.Vector3[] {
  return sphereSites(seed, CITY_SITES);
}

/** Nombre de sites de volcans candidats (`VOLCANO_SITES` dans surface.frag). */
const VOLCANO_SITES = 48;

/**
 * Sites des volcans : bien espacés (le meilleur de 20 tirages, le plus loin des sites déjà placés), pour que
 * deux volcans ne se superposent jamais ; dans leur ordre de naissance.
 */
function volcanoSites(seed: number): THREE.Vector3[] {
  const candidates = sphereSites(seed * 7919 + 3, VOLCANO_SITES * 20);
  const sites: THREE.Vector3[] = [];
  for (let i = 0; i < VOLCANO_SITES; i++) {
    let best = candidates[i * 20];
    let bestGap = -1;
    for (const c of candidates.slice(i * 20, i * 20 + 20)) {
      const gap = Math.min(...sites.map((s) => s.distanceTo(c)), 9);
      if (gap > bestGap) { bestGap = gap; best = c; }
    }
    sites.push(best);
  }
  return sites;
}

/** Directions tirées au hasard sur la sphère (sites des villes, candidats des volcans). */
function sphereSites(seed: number, count: number): THREE.Vector3[] {
  const rand = random(seed * 92821 + 7);
  return Array.from({ length: count }, () => {
    const z = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    return new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a));
  });
}
