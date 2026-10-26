import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { PlanetParams } from '../../shared/planet.ts';
import type { PlanetObject } from '../render/planet/PlanetObject.ts';
import type { Layer } from '../render/planet/bake.ts';

export function download(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export const fileName = (name: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9-_]+/g, '_').replace(/^_|_$/g, '') || 'objet';

/**
 * Exporte la planète en .glb avec des textures précalculées à la résolution demandée.
 * L'atmosphère n'est pas une géométrie : ses paramètres partent dans les extras glTF
 * pour être recréée dans Blender ou Unreal.
 */
export async function exportPlanetGlb(planet: PlanetObject, name: string, width: number, previewWidth: number): Promise<Blob> {
  const built = buildPlanetExport(planet, name, width);
  try {
    return await toGlb(built.root);
  } finally {
    built.dispose();
    // Retour aux textures d'aperçu.
    planet.update(planet.params, previewWidth);
  }
}

/** Écrit un groupe en .glb. */
export async function toGlb(root: THREE.Object3D): Promise<Blob> {
  const result = await new GLTFExporter().parseAsync(root, { binary: true });
  return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
}

/**
 * Groupe exportable d'une planète (textures précalculées à `width`). Laisse le précalculateur
 * à cette résolution : l'appelant restaure l'aperçu.
 */
export function buildPlanetExport(planet: PlanetObject, name: string, width: number): { root: THREE.Group; dispose: () => void } {
  const p: PlanetParams = planet.params;
  planet.baker.bake(p, width);
  const created: THREE.Texture[] = [];
  const tex = (layer: Layer, srgb: boolean) => {
    const t = new THREE.CanvasTexture(planet.baker.toCanvas(layer));
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.name = `${name}_${layer}`;
    created.push(t);
    return t;
  };

  const root = new THREE.Group();
  root.name = name;
  const tilt = new THREE.Group();
  tilt.name = 'axe';
  tilt.rotation.z = planet.exportParts.tilt;
  root.add(tilt);

  const lava = p.kind === 'terrestrial' && p.lava.amount > 0;
  const surfaceMat = new THREE.MeshStandardMaterial({
    name: `${name}_surface`,
    map: tex('map', true),
    normalMap: tex('normal', false),
    normalScale: new THREE.Vector2(p.terrain.relief, p.terrain.relief),
    roughnessMap: tex('rough', false),
    roughness: 1,
    metalness: 0,
    emissiveMap: lava ? tex('emissive', true) : null,
    emissive: lava ? 0xffffff : 0x000000,
    emissiveIntensity: lava ? p.lava.intensity : 1,
  });
  const surface = new THREE.Mesh(new THREE.SphereGeometry(1, 256, 128), surfaceMat);
  surface.name = 'surface';
  tilt.add(surface);

  if (p.clouds.coverage > 0 && p.clouds.opacity > 0) {
    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(1.006, 192, 96),
      new THREE.MeshStandardMaterial({ name: `${name}_nuages`, map: tex('clouds', true), transparent: true, roughness: 1, metalness: 0 }),
    );
    clouds.name = 'nuages';
    tilt.add(clouds);
  }

  const rings = planet.exportParts.rings;
  if (rings) {
    const r = rings.clone();
    r.name = 'anneaux';
    tilt.add(r);
  }

  root.userData = {
    astraviewer: {
      type: 'planet',
      name,
      params: p,
      atmosphere: p.atmosphere.enabled
        ? { color: p.atmosphere.color, density: p.atmosphere.density, heightRelative: p.atmosphere.thickness }
        : null,
      unit: '1 unité = 1 rayon planétaire',
      radiusKm: p.radiusKm,
    },
  };

  return {
    root,
    dispose: () => {
      for (const t of created) t.dispose();
      // Les anneaux clonés partagent le matériau de l'aperçu : on ne libère que ce qui a été créé ici.
      for (const o of tilt.children) {
        if (o instanceof THREE.Mesh && o.name !== 'anneaux') {
          o.material.dispose();
          o.geometry.dispose();
        }
      }
    },
  };
}
