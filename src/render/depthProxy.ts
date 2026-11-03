import * as THREE from 'three';

/**
 * Doublures de profondeur, pour la profondeur de champ (photo/DofPass.ts) : les objets transparents (anneaux,
 * atmosphère, galaxie, disque d'un trou noir) n'écrivent pas leur profondeur, le flou les prendrait pour le
 * fond. Une doublure n'écrit que la profondeur (aucune couleur), après tout le reste : elle ne masque rien.
 * Jamais exportée (les exports GLB sont construits pièce par pièce), ni dans l'image des objets placés
 * derrière un trou noir (calque à part, voir `setLayer`).
 */
export const DEPTH_PROXY_ORDER = 50;

export const isDepthProxy = (o: THREE.Object3D) => o.userData.depthProxy === true;

/** Doublure d'une géométrie (`map` + `alphaTest` : seulement là où la texture est assez opaque). */
export function depthProxy(geometry: THREE.BufferGeometry, options: { side?: THREE.Side; map?: THREE.Texture | null; alphaTest?: number } = {}) {
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      transparent: true,
      side: options.side ?? THREE.FrontSide,
      map: options.map ?? null,
      alphaTest: options.alphaTest ?? 0,
      fog: false,
    }),
  );
  mesh.name = 'profondeur';
  mesh.renderOrder = DEPTH_PROXY_ORDER;
  mesh.userData.depthProxy = true;
  return mesh;
}

