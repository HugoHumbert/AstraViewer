import { galaxySpec, type GalaxyParams } from '../../shared/galaxy.ts';
import type { Params } from '../../shared/spec.ts';
import { GalaxyObject } from '../render/galaxy/GalaxyObject.ts';
import { fileName } from '../export/planet.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

/** Galaxie vue de l'extérieur : on tourne autour, on s'en approche. */
export class GalaxyEditor implements Editor {
  readonly type = 'galaxy';
  readonly spec = galaxySpec;
  readonly usesLightDirection = false;
  readonly usesBackground = true;
  get texts() {
    return editorTexts('galaxy');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
    ];
  }

  readonly galaxy: GalaxyObject;
  private params: GalaxyParams | null = null;

  constructor(private ctx: EditorContext) {
    const q = ctx.quality();
    this.galaxy = new GalaxyObject(ctx.viewer.renderer, q.galaxyMap, q.galaxySteps);
    this.galaxy.visible = false;
    ctx.viewer.scene.add(this.galaxy);
    ctx.viewer.onTick((dt) => this.galaxy.visible && this.galaxy.tick(dt));
  }

  activate() {
    this.ctx.viewer.setCameraMode('orbit', { min: 0.4, max: 12 });
    this.galaxy.visible = true;
    this.ctx.viewer.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
  }

  deactivate() {
    this.galaxy.visible = false;
  }

  async warmUp() {
    // Seuls les objets visibles sont compilés ; la visibilité n'est changée que le temps de l'appel.
    const shown = this.galaxy.visible;
    this.galaxy.visible = true;
    const volume = this.ctx.viewer.compile(this.galaxy);
    this.galaxy.visible = shown;
    await Promise.all([volume, this.galaxy.warmUpMaps()]);
  }

  qualityChanged() {
    const q = this.ctx.quality();
    this.galaxy.setQuality(q.galaxyMap, q.galaxySteps);
  }

  update(params: Params) {
    const first = !this.params;
    this.params = params as unknown as GalaxyParams;
    this.galaxy.update(this.params);
    // Au premier affichage, le disque (rayon 1) occupe presque toute la hauteur : plus loin, les bords
    // pâles faisaient paraître la galaxie petite.
    if (first) this.ctx.viewer.frameDistance(1, 0.9);
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    switch (id) {
      case 'png-1080':
        return { blob: await this.ctx.viewer.capture(1920, 1080), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.ctx.viewer.capture(3840, 2160), filename: `${base}_4k.png` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
