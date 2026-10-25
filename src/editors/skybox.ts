import { zipSync } from 'fflate';
import { skyboxSpec, type SkyboxParams } from '../../shared/skybox.ts';
import type { Params } from '../../shared/spec.ts';
import { fileName } from '../export/planet.ts';
import type { Editor, EditorContext, ExportOption } from './types.ts';

const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

const canvasToPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encodage PNG impossible'))), 'image/png'));

export class SkyboxEditor implements Editor {
  readonly type = 'skybox';
  readonly spec = skyboxSpec;
  readonly texts = {
    tab: 'Skyboxes',
    newName: 'Nouvelle skybox',
    newButton: '+ Nouvelle skybox',
    empty: 'Aucune skybox enregistrée.',
    placeholder: 'Une nébuleuse rouge et dorée traversée de poussière sombre, près du cœur lumineux de la galaxie…',
  };
  readonly exports: ExportOption[];
  readonly usesBackground = false;

  private params: SkyboxParams | null = null;
  private previewWidth: number;
  private hdrWidth: number;

  constructor(private ctx: EditorContext) {
    this.previewWidth = ctx.mobile ? 1024 : 4096;
    this.hdrWidth = ctx.mobile ? 4096 : 8192;
    const k = this.hdrWidth / 1024;
    this.exports = [
      { id: 'hdr', label: `Panorama HDR ${k}K (.hdr) — Blender, Unreal` },
      { id: 'png-pano', label: `Panorama PNG ${k}K` },
      { id: 'cube', label: 'Cubemap PNG 6 × 2048 (.zip)' },
      { id: 'png-view', label: 'Image de la vue 1920×1080' },
    ];
  }

  activate() {
    this.ctx.viewer.setCameraMode('inside');
    if (this.params) this.ctx.viewer.sky.update(this.params, this.previewWidth);
  }

  deactivate() {}

  update(params: Params, draft: boolean) {
    this.params = params as unknown as SkyboxParams;
    this.ctx.viewer.sky.update(this.params, draft ? 1024 : this.previewWidth);
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    const sky = this.ctx.viewer.sky;
    const exposure = this.ctx.exposure();
    switch (id) {
      case 'hdr':
        return { blob: sky.exportHdr(this.hdrWidth), filename: `${base}.hdr` };
      case 'png-pano':
        return { blob: await canvasToPng(sky.exportCanvas(this.hdrWidth, this.hdrWidth / 2, -1, exposure)), filename: `${base}_panorama.png` };
      case 'cube': {
        const files: Record<string, Uint8Array> = {};
        for (let f = 0; f < 6; f++) {
          const png = await canvasToPng(sky.exportCanvas(2048, 2048, f, exposure));
          files[`${base}_${FACES[f]}.png`] = new Uint8Array(await png.arrayBuffer());
        }
        // Les PNG sont déjà compressés : on les range sans recompresser.
        return { blob: new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), filename: `${base}_cubemap.zip` };
      }
      case 'png-view':
        return { blob: await this.ctx.viewer.capture(1920, 1080, this.ctx.mobile ? 1 : 2), filename: `${base}.png` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
