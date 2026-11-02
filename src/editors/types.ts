import type { ObjectSpec, Params } from '../../shared/spec.ts';
import type { Viewer } from '../render/viewer.ts';
import type { SkyboxParams } from '../../shared/skybox.ts';
import { t } from '../i18n/index.ts';
import type { DisplayProfile, ExportProfile } from '../render/quality.ts';

export interface ExportOption {
  id: string;
  label: string;
  desktopOnly?: boolean;
}

/** Textes d'un éditeur, lus dans les fichiers de langue (`editor.<type>.*`). */
export function editorTexts(type: 'planet' | 'star' | 'blackhole' | 'galaxy' | 'asteroids' | 'skybox' | 'view') {
  return {
    newName: t(`editor.${type}.newName`),
    newButton: t(`editor.${type}.newButton`),
    empty: t(`editor.${type}.empty`),
    placeholder: t(`editor.${type}.placeholder`),
  };
}

/** Demande de modification par prompt, avec l'objet affiché. */
export interface PromptRequest {
  prompt: string;
  provider: string;
  model: string;
  current: { name: string; params: Params };
  /** Derniers prompts sur cet objet, du plus ancien au plus récent. */
  history?: string[];
}

export interface EditorContext {
  viewer: Viewer;
  /** Niveau de qualité d'affichage courant (automatique ou forcé). */
  quality: () => DisplayProfile;
  /** Capacités d'export de la machine. */
  exports: () => ExportProfile;
  /** Exposition choisie dans le panneau Lumière. */
  exposure: () => number;
  /** Skybox choisie comme fond des objets (planètes, étoiles). */
  background: () => SkyboxParams;
}

/** Un type d'objet éditable : son rendu, ses exports et ses textes d'interface. */
export interface Editor {
  readonly type: string;
  readonly spec: ObjectSpec;
  /** Textes d'interface dans la langue courante. */
  readonly texts: { newName: string; newButton: string; empty: string; placeholder: string };
  readonly exports: ExportOption[];
  /** L'objet s'affiche devant la skybox de fond choisie dans le panneau Lumière. */
  readonly usesBackground: boolean;
  /** L'objet est éclairé par un soleil orientable (planètes) ; sinon seule l'exposition est proposée. */
  readonly usesLightDirection: boolean;
  activate(): void;
  deactivate(): void;
  /** Recalcule le rendu ; `draft` = résolution réduite pendant un glissement de curseur. */
  update(params: Params, draft: boolean): void;
  export(id: string, name: string, params: Params): Promise<{ blob: Blob; filename: string }>;
  /** Appelé quand la skybox de fond change (si `usesBackground`). */
  backgroundChanged?(): void;
  /** Compile d'avance ses shaders, en arrière-plan (sinon le premier affichage fige la page). */
  warmUp?(): Promise<void>;
  /** Appelé quand le niveau de qualité d'affichage change. */
  qualityChanged?(): void;
  /** Traitement propre du prompt (ex. vues : composition puis création de plusieurs objets). */
  prompt?(req: PromptRequest, progress: (text: string) => void): Promise<{ name: string; params: Params }>;
}
