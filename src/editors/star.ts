import { starSpec, type StarParams } from '../../shared/star.ts';
import type { Params } from '../../shared/spec.ts';
import { StarObject } from '../render/star/StarObject.ts';
import { fileName, toGlb } from '../export/planet.ts';
import { buildStarExport } from '../export/star.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

export class StarEditor implements Editor {
  readonly type = 'star';
  readonly spec = starSpec;
  get texts() {
    return editorTexts('star');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
      { id: 'glb-4k', label: t('export.glbEmissive') },
    ];
  }
  readonly usesLightDirection = false;
  readonly usesBackground = true;

  readonly star: StarObject;
  private params: StarParams | null = null;

  constructor(private ctx: EditorContext) {
    this.star = new StarObject(ctx.viewer.renderer);
    this.star.visible = false;
    ctx.viewer.scene.add(this.star);
    ctx.viewer.onTick((dt) => this.star.visible && this.star.tick(dt));
  }

  activate() {
    this.ctx.viewer.setCameraMode('orbit', { min: 1.25, max: 40 });
    this.star.visible = true;
    this.ctx.viewer.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
  }

  deactivate() {
    this.star.visible = false;
  }

  update(params: Params) {
    const first = !this.params;
    this.params = params as unknown as StarParams;
    this.star.update(this.params);
    if (first) this.ctx.viewer.fitDistance(this.star.extent);
  }

  /** GLB : sphère émissive ; couronne et effets de lentille en extras (voir buildStarExport). */
  private async exportGlb(name: string, width: number): Promise<Blob> {
    const built = buildStarExport(this.star, name, width);
    try {
      return await toGlb(built.root);
    } finally {
      built.dispose();
    }
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    switch (id) {
      case 'png-1080':
        return { blob: await this.ctx.viewer.capture(1920, 1080), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.ctx.viewer.capture(3840, 2160), filename: `${base}_4k.png` };
      case 'glb-4k':
        return { blob: await this.exportGlb(name, 4096), filename: `${base}.glb` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
