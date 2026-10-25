import type { ObjectSpec, Params } from '../../shared/spec.ts';
import type { Viewer } from '../render/viewer.ts';
import type { SkyboxParams } from '../../shared/skybox.ts';

export interface ExportOption {
  id: string;
  label: string;
  desktopOnly?: boolean;
}

export interface EditorContext {
  viewer: Viewer;
  mobile: boolean;
  /** Exposition choisie dans le panneau Lumière. */
  exposure: () => number;
  /** Skybox choisie comme fond des objets (planètes, étoiles). */
  background: () => SkyboxParams;
}

/** Un type d'objet éditable : son rendu, ses exports et ses textes d'interface. */
export interface Editor {
  readonly type: string;
  readonly spec: ObjectSpec;
  readonly texts: { tab: string; newName: string; newButton: string; empty: string; placeholder: string };
  readonly exports: ExportOption[];
  /** L'objet s'affiche devant la skybox de fond choisie dans le panneau Lumière. */
  readonly usesBackground: boolean;
  activate(): void;
  deactivate(): void;
  /** Recalcule le rendu ; `draft` = résolution réduite pendant un glissement de curseur. */
  update(params: Params, draft: boolean): void;
  export(id: string, name: string, params: Params): Promise<{ blob: Blob; filename: string }>;
}
