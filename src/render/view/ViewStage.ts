import * as THREE from 'three';
import type { ViewElement, ViewParams } from '../../../shared/view.ts';
import type { PlanetParams } from '../../../shared/planet.ts';
import type { StarParams } from '../../../shared/star.ts';
import type { BlackholeParams } from '../../../shared/blackhole.ts';
import type { AsteroidsParams } from '../../../shared/asteroids.ts';
import type { GalaxyParams } from '../../../shared/galaxy.ts';
import type { SkyboxParams } from '../../../shared/skybox.ts';
import { PlanetObject } from '../planet/PlanetObject.ts';
import { StarSystem } from '../star/StarSystem.ts';
import { BlackholeObject } from '../blackhole/BlackholeObject.ts';
import { AsteroidField } from '../asteroids/AsteroidField.ts';
import { GalaxyObject } from '../galaxy/GalaxyObject.ts';
import type { Viewer } from '../viewer.ts';
import type { DisplayProfile } from '../quality.ts';
import { lightDirection, placeOnScreen, VIEW_ASPECT } from './layout.ts';

type Built =
  | { kind: 'planet'; element: ViewElement; object: PlanetObject; width: number }
  | { kind: 'star'; element: ViewElement; object: StarSystem }
  | { kind: 'blackhole'; element: ViewElement; object: BlackholeObject }
  | { kind: 'galaxy'; element: ViewElement; object: GalaxyObject }
  | { kind: 'asteroids'; element: ViewElement; object: AsteroidField };

/** Rayon de référence des objets d'une vue (unités de scène) : seule la distance change avec la taille. */
export const RADIUS = 1;

/**
 * Largeur des textures d'une planète selon sa taille dans une image de `imageHeight` pixels de haut
 * (inutile de précalculer en 4K un point).
 */
export function planetTextureWidth(size: number, max: number, imageHeight = 1080): number {
  const needed = size * imageHeight * 3.3; // circonférence apparente en pixels
  return Math.min(max, Math.max(512, 2 ** Math.ceil(Math.log2(needed))));
}

/**
 * Scène d'une vue : objets construits à partir de la fiche, placés selon le cadrage, éclairés par
 * l'étoile choisie ou par la direction réglée. La caméra part de l'origine et regarde vers -z.
 */
export class ViewStage extends THREE.Group {
  private built: Built[] = [];
  private sceneKey = '';
  private fog = new THREE.FogExp2(0x000000, 0);
  private hasBlackhole = false;
  /** Fond déjà précalculé (paramètres et mode) : on ne le refait que s'il change. */
  private skyKey = '';
  params: ViewParams | null = null;

  constructor(private viewer: Viewer, private quality: () => DisplayProfile) {
    super();
  }

  /** Met à jour la vue ; les objets ne sont reconstruits que si la composition a changé. */
  update(p: ViewParams) {
    this.params = p;
    const key = JSON.stringify(p.scene.elements.map((e) => [e.type, e.params]));
    if (key !== this.sceneKey) {
      this.sceneKey = key;
      this.rebuild(p);
    }
    // Position, taille et nom peuvent changer sans reconstruction : chaque objet suit sa fiche.
    const q = this.quality();
    this.built.forEach((b, i) => {
      b.element = p.scene.elements[i];
      if (b.kind === 'planet') {
        const width = planetTextureWidth(b.element.size, q.planetPreview);
        if (width !== b.width) {
          b.object.update(b.object.params, width);
          b.width = width;
        }
      }
    });
    this.layout(p);
    const skyKey = JSON.stringify([p.scene.skybox.params, q.skyPanorama, q.skyLive, this.sceneKey]);
    if (skyKey !== this.skyKey) {
      this.skyKey = skyKey;
      this.viewer.sky.update(p.scene.skybox.params as unknown as SkyboxParams, q.skyPanorama);
      // En ciel direct, le trou noir n'utilise pas sa capture.
      if (!q.skyLive) for (const b of this.built) if (b.kind === 'blackhole') this.captureBlackholeSky(b.object);
      for (const b of this.stars) b.object.refreshSky();
    }
    this.viewer.composition = { fov: p.camera.fov, aspect: VIEW_ASPECT };
  }

  private rebuild(p: ViewParams) {
    this.disposeObjects();
    const q = this.quality();
    for (const element of p.scene.elements) {
      switch (element.type) {
        case 'planet': {
          const object = new PlanetObject(this.viewer.renderer);
          object.setVolumeLite(q.cloudVolumeLite);
          const width = planetTextureWidth(element.size, q.planetPreview);
          object.update(element.params as unknown as PlanetParams, width);
          this.built.push({ kind: 'planet', element, object, width });
          this.add(object);
          break;
        }
        case 'star': {
          // L'étoile et ses compagnons, orbites figées : le cadrage de la vue ne bouge pas.
          const object = new StarSystem(this.viewer, this.quality);
          object.frozen = true;
          object.update(element.params as unknown as StarParams);
          this.built.push({ kind: 'star', element, object });
          this.add(object, object.overlay);
          break;
        }
        case 'blackhole': {
          const object = new BlackholeObject(q.blackholeCube, q.blackholeSteps, q.blackholeReliefLite);
          object.update(element.params as unknown as BlackholeParams);
          object.useSky(this.viewer.sky.sharedUniforms, q.skyLive);
          // Planètes, étoiles et galaxies placées derrière lui : vues à travers la lentille.
          object.lensTargets = () => this.built.filter((x) => x.kind === 'planet' || x.kind === 'star' || x.kind === 'galaxy').map((x) => x.object);
          this.built.push({ kind: 'blackhole', element, object });
          this.add(object);
          break;
        }
        case 'galaxy': {
          const object = new GalaxyObject(this.viewer.renderer, q.galaxyMap, q.galaxySteps);
          object.update(element.params as unknown as GalaxyParams);
          this.built.push({ kind: 'galaxy', element, object });
          this.add(object);
          break;
        }
        case 'asteroids': {
          const object = new AsteroidField();
          const [big, mid, small] = q.asteroidDetail;
          object.build(element.params as unknown as AsteroidsParams, { maxRocks: q.asteroidMax, detail: [big, mid, small], display: true });
          this.built.push({ kind: 'asteroids', element, object });
          this.add(object);
          break;
        }
      }
    }
    this.hasBlackhole = this.built.some((b) => b.kind === 'blackhole' || (b.kind === 'star' && b.object.hasBlackhole));
  }

  /** Place chaque objet pour qu'il tombe à sa position et à sa taille dans le cadre. */
  private layout(p: ViewParams) {
    const fov = p.camera.fov;
    for (const b of this.built) {
      if (b.kind === 'asteroids') continue; // décor autour de la caméra
      const e = b.element;
      const pos = placeOnScreen(e.x, e.y, e.size, RADIUS, fov);
      if (b.kind === 'blackhole') {
        // Le rayon de référence est celui du disque d'accrétion (en rayons de Schwarzschild).
        const outer = (b.element.params as unknown as BlackholeParams).disk.outer;
        b.object.frame.position.copy(pos);
        b.object.frame.scale.setScalar(RADIUS / outer);
      } else {
        b.object.position.copy(pos);
        b.object.scale.setScalar(RADIUS);
      }
    }
    // Brume seulement s'il y a un champ d'astéroïdes (elle n'agit que sur les rochers).
    const field = this.built.find((b) => b.kind === 'asteroids');
    if (field) {
      const ap = field.element.params as unknown as AsteroidsParams;
      this.fog.color.setStyle(ap.dust.color, THREE.SRGBColorSpace).multiplyScalar(0.05 * ap.dust.brightness);
      this.fog.density = (ap.dust.haze * 1.9) / field.object.block.reach;
      this.viewer.scene.fog = this.fog;
    } else if (this.viewer.scene.fog === this.fog) this.viewer.scene.fog = null;
  }

  private captureBlackholeSky(bh: BlackholeObject) {
    this.viewer.sky.visible = true;
    bh.captureSky(this.viewer.renderer, this.viewer.scene, this.viewer.sky);
  }

  /** Source de lumière : l'étoile désignée, sinon la direction réglée. */
  private lightSource(p: ViewParams): { star: THREE.Vector3 | null; dir: THREE.Vector3 } {
    const star = this.built[p.scene.lightFrom];
    if (star?.kind === 'star') {
      // Direction depuis l'objet principal (le plus grand à l'écran) vers l'étoile.
      const main = this.built.filter((b) => b.kind === 'planet').sort((a, b) => b.element.size - a.element.size)[0];
      const from = main ? main.object.position : new THREE.Vector3();
      return { star: star.object.position, dir: star.object.position.clone().sub(from).normalize() };
    }
    return { star: null, dir: lightDirection(p.light.azimuth, p.light.elevation) };
  }

  tick(dt: number) {
    const p = this.params;
    if (!p) return;
    const v = this.viewer;
    const { star, dir } = this.lightSource(p);
    v.sunDir.copy(dir);
    v.sun.position.copy(dir).multiplyScalar(20);
    v.setSunColor(new THREE.Color(p.light.color));
    for (const b of this.built) {
      switch (b.kind) {
        case 'planet':
          // Chaque atmosphère est éclairée depuis la vraie position de l'étoile.
          b.object.tick(dt, star ? star.clone().sub(b.object.position).normalize() : dir, v.sunColor);
          break;
        case 'star':
          b.object.tick(dt, v.camera);
          break;
        case 'blackhole':
          b.object.tick(dt, v.camera);
          break;
        case 'galaxy':
          b.object.tick(dt);
          break;
        case 'asteroids':
          b.object.tick(dt, v.camera.position);
          break;
      }
    }
    // Le trou noir redessine tout le fond (déformé) : la skybox directe est alors masquée.
    v.sky.visible = !this.hasBlackhole;
  }

  /** Centre de l'élément `i` (repère du cadrage) ; null pour le champ d'astéroïdes, décor sans position. */
  centerOf(i: number): THREE.Vector3 | null {
    const b = this.built[i];
    if (!b || b.kind === 'asteroids') return null;
    return (b.kind === 'blackhole' ? b.object.frame.position : b.object.position).clone();
  }

  /** Élément touché par le rayon (sphère de référence de chaque objet), le plus proche ; -1 sinon. */
  pick(ray: THREE.Ray): number {
    let best = -1;
    let dist = Infinity;
    const hit = new THREE.Vector3();
    this.built.forEach((_, i) => {
      const c = this.centerOf(i);
      if (!c || !ray.intersectSphere(new THREE.Sphere(c, RADIUS), hit)) return;
      const d = hit.distanceTo(ray.origin);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    return best;
  }

  /** Planètes de la vue, pour les exports haute définition. */
  get planets() {
    return this.built.filter((b): b is Extract<Built, { kind: 'planet' }> => b.kind === 'planet');
  }

  get stars() {
    return this.built.filter((b): b is Extract<Built, { kind: 'star' }> => b.kind === 'star');
  }

  get asteroidField() {
    return this.built.find((b): b is Extract<Built, { kind: 'asteroids' }> => b.kind === 'asteroids') ?? null;
  }

  /** Textures des planètes à la qualité d'affichage. */
  restorePlanetTextures() {
    for (const b of this.planets) b.object.update(b.object.params, b.width);
  }

  /** Quitte la vue : plus de cadrage imposé ni de brume. */
  release() {
    this.viewer.composition = null;
    // Le champ de vision avait été ajusté au cadrage : retour à celui du vol libre (ou de la focale imposée).
    this.viewer.applyLens();
    if (this.viewer.scene.fog === this.fog) this.viewer.scene.fog = null;
    this.viewer.sky.visible = true;
  }

  /** Nouveau niveau de qualité : tout est reconstruit au prochain update. */
  /** Les autres onglets remplacent le fond affiché : à refaire en revenant sur la vue. */
  invalidateSky() {
    this.skyKey = '';
  }

  invalidate() {
    this.sceneKey = '';
    this.skyKey = '';
  }

  private disposeObjects() {
    for (const b of this.built) {
      this.remove(b.object);
      if (b.kind === 'star') this.remove(b.object.overlay);
      b.object.dispose();
    }
    this.built = [];
  }
}
