import { blackholeSpec, type BlackholeParams } from '../../shared/blackhole.ts';
import type { Params } from '../../shared/spec.ts';
import { BlackholeObject } from '../render/blackhole/BlackholeObject.ts';
import { fileName } from '../export/planet.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

export class BlackholeEditor implements Editor {
  readonly type = 'blackhole';
  readonly spec = blackholeSpec;
  readonly usesLightDirection = false;
  readonly usesBackground = true;
  get texts() {
    return editorTexts('blackhole');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
    ];
  }

  readonly blackhole: BlackholeObject;
  private params: BlackholeParams | null = null;

  constructor(private ctx: EditorContext) {
    const q = ctx.quality();
    this.blackhole = new BlackholeObject(q.blackholeCube, q.blackholeSteps, q.blackholeReliefLite);
    this.blackhole.visible = false;
    ctx.viewer.scene.add(this.blackhole);
    ctx.viewer.onTick((dt) => this.blackhole.visible && this.blackhole.tick(dt, ctx.viewer.camera));
  }

  activate() {
    const v = this.ctx.viewer;
    v.setCameraMode('orbit', { min: 0.6, max: 60 });
    v.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
    this.applySkyMode();
    this.backgroundChanged();
    this.blackhole.visible = true;
    // Le trou noir redessine tout le fond (déformé) : la skybox directe est masquée.
    v.sky.visible = false;
  }

  deactivate() {
    this.blackhole.visible = false;
    this.ctx.viewer.sky.visible = true;
  }

  warmUp() {
    // Seuls les objets visibles sont compilés ; la visibilité n'est changée que le temps de l'appel.
    this.applySkyMode();
    const shown = this.blackhole.visible;
    this.blackhole.visible = true;
    const done = this.ctx.viewer.compile(this.blackhole);
    this.blackhole.visible = shown;
    return done;
  }

  qualityChanged() {
    const q = this.ctx.quality();
    this.blackhole.setQuality(q.blackholeCube, q.blackholeSteps, q.blackholeReliefLite);
    this.applySkyMode();
  }

  /** Qualité haute : fond diffus calculé dans chaque rayon (net à tout zoom) ; sinon cubemap capturée. */
  private applySkyMode() {
    this.blackhole.useSky(this.ctx.viewer.sky.sharedUniforms, this.ctx.quality().skyLive);
  }

  /** Le fond a changé : nouvelle capture du ciel à travers lequel la lumière est déviée. */
  backgroundChanged() {
    const v = this.ctx.viewer;
    this.blackhole.captureSky(v.renderer, v.scene, v.sky);
  }

  update(params: Params) {
    const first = !this.params;
    this.params = params as unknown as BlackholeParams;
    this.blackhole.update(this.params);
    if (first) this.ctx.viewer.fitDistance(this.blackhole.extent * 1.6);
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    switch (id) {
      case 'png-1080':
        return { blob: await this.ctx.viewer.capture(1920, 1080), filename: `${base}.png` };
      // Le lancer de rayons est coûteux : pas de suréchantillonnage en 4K (évite le délai GPU de Windows).
      case 'png-4k':
        return { blob: await this.ctx.viewer.capture(3840, 2160, 1), filename: `${base}_4k.png` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
