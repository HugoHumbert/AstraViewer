import * as THREE from 'three';
import { planetSpec, type PlanetParams } from '../../shared/planet.ts';
import { moonPlacement } from '../../shared/moons.ts';
import type { Params } from '../../shared/spec.ts';
import { PlanetObject } from '../render/planet/PlanetObject.ts';
import { planetLodWidth } from '../render/quality.ts';
import { exportPlanetGlb, fileName } from '../export/planet.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

export class PlanetEditor implements Editor {
  readonly type = 'planet';
  readonly spec = planetSpec;
  get texts() {
    return editorTexts('planet');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
      { id: 'glb-4k', label: t('export.glbTextures', { k: 4 }) },
      ...(this.ctx.exports().planetTextures >= 8192 ? [{ id: 'glb-8k', label: t('export.glbTextures', { k: 8 }) }] : []),
    ];
  }

  readonly usesLightDirection = true;
  readonly usesBackground = true;
  readonly planet: PlanetObject;
  private params: PlanetParams | null = null;
  /** Largeur actuelle des textures (niveau de détail selon la taille à l'écran), et celle visée. */
  private lodWidth = 0;
  private lodTarget = 0;
  private lodWait = 0;
  /** Glissement de curseur en cours : textures réduites, pas de changement de palier. */
  private drafting = false;

  constructor(private ctx: EditorContext) {
    this.planet = new PlanetObject(ctx.viewer.renderer);
    this.planet.setVolumeLite(ctx.quality().cloudVolumeLite);
    this.planet.visible = false;
    ctx.viewer.scene.add(this.planet);
    ctx.viewer.onTick((dt) => {
      if (!this.planet.visible) return;
      this.planet.tick(dt, ctx.viewer.sunDir, ctx.viewer.sunColor);
      this.updateLod(dt);
    });
  }

  /** Bornes des paliers : celles du niveau d'affichage, sans dépasser ce que la machine sait exporter. */
  private lodRange(): [number, number] {
    const q = this.ctx.quality();
    return [q.planetMin, Math.min(q.planetMax, this.ctx.exports().planetTextures)];
  }

  /** Diamètre apparent de la planète, en pixels réels de l'image. */
  private diameterPx(): number {
    const { camera, renderer } = this.ctx.viewer;
    const dist = camera.position.distanceTo(this.planet.position);
    const height = renderer.domElement.height; // pixels réels (densité et résolution dynamique comprises)
    const half = Math.asin(Math.min(1, 1 / Math.max(dist, 1.0001))); // demi-angle sous lequel on voit la sphère
    return (height * Math.tan(half)) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  }

  /**
   * Change de palier quand la planète grossit ou rapetisse à l'écran, une fois la caméra posée (0,4 s sur
   * le même palier visé) : un recalcul coûte 15 à 25 ms en 4096, davantage en 8192.
   */
  private updateLod(dt: number) {
    if (!this.params || this.drafting) return;
    const [min, max] = this.lodRange();
    const target = planetLodWidth(this.diameterPx(), this.lodWidth, min, max);
    if (target === this.lodWidth) {
      this.lodWait = 0;
      return;
    }
    if (target !== this.lodTarget) {
      this.lodTarget = target;
      this.lodWait = 0;
    }
    this.lodWait += dt;
    if (this.lodWait < 0.4) return;
    this.lodWidth = target;
    this.planet.update(this.params, this.lodWidth);
  }

  activate() {
    this.ctx.viewer.setCameraMode('orbit', { min: 1.25, max: 40 });
    this.planet.visible = true;
    this.ctx.viewer.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
  }

  deactivate() {
    this.planet.visible = false;
  }

  update(params: Params, draft: boolean) {
    const before = this.params?.moons.length ?? 0;
    this.params = params as unknown as PlanetParams;
    const q = this.ctx.quality();
    this.drafting = draft;
    // Premier affichage : palier d'après le cadrage actuel (sans attendre un premier calcul inutile).
    if (!this.lodWidth) this.lodWidth = planetLodWidth(this.diameterPx(), q.planetPreview, ...this.lodRange());
    this.planet.update(this.params, draft ? q.planetDraft : this.lodWidth, this.lodWidth);
    this.ctx.viewer.setShadowExtent(this.planet.extent);
    if (this.params.moons.length > before) this.frameMoons();
  }

  /** En arrière-plan après la première image : le shader des nuages volumétriques (option). */
  warmUp() {
    return this.planet.warmUpVolume((o) => this.ctx.viewer.compile(o));
  }

  qualityChanged() {
    this.planet.setVolumeLite(this.ctx.quality().cloudVolumeLite);
    // Nouvelles bornes : le palier sera revu à la prochaine image.
    const [min, max] = this.lodRange();
    if (this.lodWidth) this.lodWidth = Math.min(max, Math.max(min, this.lodWidth));
  }

  /** Lune sous un point de l'écran (coordonnées de la page), ou -1. */
  moonAt(clientX: number, clientY: number): number {
    if (!this.planet.visible || !this.params?.moons.length) return -1;
    const rect = this.ctx.viewer.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.ctx.viewer.camera);
    return this.planet.pickMoon(ray.ray);
  }

  /** Des lunes viennent d'apparaître : on recule la caméra, si besoin, pour qu'elles tiennent dans l'image. */
  private frameMoons() {
    const far = this.params!.moons.reduce((m, x) => {
      const { radius, position } = moonPlacement(x, this.params!.radiusKm);
      return Math.max(m, Math.hypot(...position) + radius);
    }, 0);
    const { camera, controls } = this.ctx.viewer;
    // Les lunes sont sur les côtés : c'est le champ horizontal qui compte (le plus étroit des deux).
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const need = Math.min(controls.maxDistance, (far * 1.1) / (tanV * Math.min(1, camera.aspect)) + 0.5);
    if (camera.position.length() < need) {
      camera.position.setLength(need);
      controls.update();
    }
  }

  /** Image d'export : textures recalculées en haute résolution, puis rendu suréchantillonné. */
  private async captureHd(width: number, height: number): Promise<Blob> {
    const p = this.params!;
    this.planet.update(p, this.ctx.exports().planetTextures);
    try {
      return await this.ctx.viewer.capture(width, height);
    } finally {
      this.planet.update(p, this.lodWidth);
    }
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    switch (id) {
      case 'png-1080':
        return { blob: await this.captureHd(1920, 1080), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.captureHd(3840, 2160), filename: `${base}_4k.png` };
      case 'glb-4k':
      case 'glb-8k':
        return { blob: await exportPlanetGlb(this.planet, name, id === 'glb-8k' ? 8192 : 4096, this.lodWidth), filename: `${base}.glb` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
