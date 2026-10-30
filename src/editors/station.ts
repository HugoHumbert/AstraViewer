import * as THREE from 'three';
import { stationSpec, type StationParams } from '../../shared/station.ts';
import type { Params } from '../../shared/spec.ts';
import { StationObject } from '../render/station/StationObject.ts';
import { fileName, toGlb } from '../export/planet.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

/** Station spatiale vue de l'extérieur, éclairée par le soleil orientable. */
export class StationEditor implements Editor {
  readonly type = 'station';
  readonly spec = stationSpec;
  readonly usesLightDirection = true;
  readonly usesBackground = true;
  get texts() {
    return editorTexts('station');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
      { id: 'glb', label: t('export.glbStation') },
    ];
  }

  readonly station = new StationObject();
  /** Lumière d'appoint : la lueur bleutée de l'espace et d'une planète proche, faces à l'ombre lisibles. */
  private fill = new THREE.HemisphereLight(0x8fa6c8, 0x1a1712, 0.35);
  private params: StationParams | null = null;

  constructor(private ctx: EditorContext) {
    this.station.visible = false;
    this.fill.visible = false;
    ctx.viewer.scene.add(this.station, this.fill);
    ctx.viewer.onTick((dt) => this.station.visible && this.station.tick(dt));
  }

  activate() {
    const v = this.ctx.viewer;
    v.setCameraMode('orbit', { min: 0.25, max: 12 });
    v.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
    v.setShadowExtent(this.station.extent);
    this.station.visible = true;
    this.fill.visible = true;
  }

  deactivate() {
    this.station.visible = false;
    this.fill.visible = false;
  }

  update(params: Params) {
    const first = !this.params;
    this.params = params as unknown as StationParams;
    this.station.update(this.params);
    this.ctx.viewer.setShadowExtent(this.station.extent);
    // Premier affichage : la station remplit bien l'image (rayon englobant 1).
    if (first) {
      const { camera, controls } = this.ctx.viewer;
      camera.position.sub(controls.target).setLength(2.6).add(controls.target);
      controls.update();
    }
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    switch (id) {
      case 'png-1080':
        return { blob: await this.ctx.viewer.capture(1920, 1080), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.ctx.viewer.capture(3840, 2160), filename: `${base}_4k.png` };
      case 'glb': {
        // Échelle réelle : 1 unité = 1 mètre (la station mesure `sizeM` de bout en bout).
        const root = new THREE.Group();
        root.name = name;
        const copy = this.station.inner.clone();
        copy.scale.setScalar(this.params!.sizeM / 2);
        root.add(copy);
        root.userData = { astraviewer: { type: 'station', name, sizeM: this.params!.sizeM } };
        return { blob: await toGlb(root), filename: `${base}.glb` };
      }
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
