// Lien entre un objet d'une vue (copie) et son original de la bibliothèque.

/** Lien d'une copie : objet d'origine, version copiée (date) et empreinte des paramètres copiés. */
export interface SourceLink {
  sourceId: string | null;
  sourceUpdatedAt: string | null;
  sourceHash: string | null;
}

/** Empreinte stable d'une fiche (FNV-1a 32 bits sur le JSON ; les fiches validées ont un ordre de clés fixe). */
export function paramsHash(params: unknown): string {
  const s = JSON.stringify(params);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * État d'une copie par rapport à la bibliothèque :
 * - `new` : jamais enregistrée ;
 * - `missing` : l'original a été supprimé ;
 * - `linked` : identique à l'original ;
 * - `modified` : différente (retouchée dans la vue, ou original changé alors que la copie l'a été aussi) ;
 * - `outdated` : l'original a changé et la copie n'a pas été retouchée : à reprendre automatiquement.
 */
export type LinkStatus = 'new' | 'missing' | 'linked' | 'modified' | 'outdated';

export function linkStatus(
  copy: SourceLink & { params: unknown },
  original: { params: unknown; updatedAt: string } | null | undefined,
): LinkStatus {
  if (!copy.sourceId) return 'new';
  if (!original) return 'missing';
  const current = paramsHash(copy.params);
  if (current === paramsHash(original.params)) return 'linked';
  const untouched = copy.sourceHash !== null && copy.sourceHash === current;
  const originalChanged = original.updatedAt !== copy.sourceUpdatedAt;
  return untouched && originalChanged ? 'outdated' : 'modified';
}

/** Lien d'une copie fraîchement faite à partir d'un original. */
export function linkTo(id: string, updatedAt: string, params: unknown): SourceLink {
  return { sourceId: id, sourceUpdatedAt: updatedAt, sourceHash: paramsHash(params) };
}

export const NO_LINK: SourceLink = { sourceId: null, sourceUpdatedAt: null, sourceHash: null };
