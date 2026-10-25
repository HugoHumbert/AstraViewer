import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { starSpec, type StarParams } from '../../shared/star.ts';
import type { Params } from '../../shared/spec.ts';
import { StarObject, starColor } from '../render/star/StarObject.ts';
import { fileName } from '../export/planet.ts';
import type { Editor, EditorContext, ExportOption } from './types.ts';

export class StarEditor implements Editor {
  readonly type = 'star';
  readonly spec = starSpec;
  readonly texts = {
    tab: 'Étoiles',
    newName: 'Nouvelle étoile',
    newButton: '+ Nouvelle étoile',
    empty: 'Aucune étoile enregistrée.',
    placeholder: 'Une géante bleue furieuse, couverte de taches, avec une couronne immense et des aigrettes…',
  };
  readonly exports: ExportOption[] = [
    { id: 'png-1080', label: 'Image PNG 1920×1080' },
    { id: 'png-4k', label: 'Image PNG 3840×2160' },
    { id: 'glb-4k', label: 'Modèle GLB, texture émissive 4K' },
  ];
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
    this.ctx.viewer.setCameraMode('orbit');
    this.star.visible = true;
    this.ctx.viewer.sky.update(this.ctx.background(), this.ctx.mobile ? 1024 : 2048);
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

  /**
   * GLB : sphère émissive (photosphère figée). La couronne et les effets de lentille sont des
   * effets de rendu : leurs paramètres partent dans les extras glTF.
   */
  private async exportGlb(name: string, width: number): Promise<Blob> {
    const p = this.params!;
    const tex = new THREE.CanvasTexture(this.star.bakeSurface(width));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.name = `${name}_emission`;
    const mat = new THREE.MeshStandardMaterial({
      name: `${name}_photosphere`,
      color: 0x000000,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: this.star.emissionStrength,
      roughness: 1,
      metalness: 0,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), mat);
    mesh.name = 'photosphere';
    const root = new THREE.Group();
    root.name = name;
    root.add(mesh);
    root.userData = {
      astraviewer: {
        type: 'star',
        name,
        params: p,
        lightColor: '#' + starColor(p).getHexString(THREE.SRGBColorSpace),
        unit: '1 unité = 1 rayon stellaire',
        radiusSolar: p.radiusSolar,
      },
    };
    try {
      const glb = (await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer;
      return new Blob([glb], { type: 'model/gltf-binary' });
    } finally {
      tex.dispose();
      mat.dispose();
      mesh.geometry.dispose();
    }
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    const ss = this.ctx.mobile ? 1 : 2;
    switch (id) {
      case 'png-1080':
        return { blob: await this.ctx.viewer.capture(1920, 1080, ss), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.ctx.viewer.capture(3840, 2160, ss), filename: `${base}_4k.png` };
      case 'glb-4k':
        return { blob: await this.exportGlb(name, 4096), filename: `${base}.glb` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
