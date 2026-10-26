import * as THREE from 'three';
import { starColor, type StarObject } from '../render/star/StarObject.ts';

/**
 * Groupe exportable d'une étoile : sphère émissive (photosphère figée). La couronne et les effets
 * de lentille sont des effets de rendu : leurs paramètres partent dans les extras glTF.
 */
export function buildStarExport(star: StarObject, name: string, width: number): { root: THREE.Group; dispose: () => void } {
  const p = star.params;
  const tex = new THREE.CanvasTexture(star.bakeSurface(width));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.name = `${name}_emission`;
  const mat = new THREE.MeshStandardMaterial({
    name: `${name}_photosphere`,
    color: 0x000000,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: star.emissionStrength,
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
  return {
    root,
    dispose: () => {
      tex.dispose();
      mat.dispose();
      mesh.geometry.dispose();
    },
  };
}
