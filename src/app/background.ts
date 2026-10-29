import type { LibraryEntry } from '../../shared/registry.ts';
import { defaults, type Params } from '../../shared/spec.ts';
import { skyboxSpec, type SkyboxParams } from '../../shared/skybox.ts';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import type { DisplayProfile } from '../render/quality.ts';
import { $, storage } from '../ui/dom.ts';
import type { App } from './types.ts';

const BACKGROUND_KEY = 'astra.background';

/**
 * Fond partagé des planètes et des étoiles : une skybox de la bibliothèque choisie dans le sélecteur
 * « Fond » (en haut à gauche de la vue), ou le ciel par défaut. C'est une copie lue au choix.
 */
export class Background {
  params = defaults(skyboxSpec) as unknown as SkyboxParams;
  private readonly select = $<HTMLSelectElement>('#background');

  constructor(private app: App, private display: () => DisplayProfile) {
    this.select.addEventListener('change', () => this.apply(this.select.value));
  }

  /** Relit la liste des skyboxes. */
  async refresh() {
    let skies: LibraryEntry[] = [];
    try {
      skies = await api.list('skybox');
    } catch { /* fond par défaut seulement */ }
    const current = storage.get(BACKGROUND_KEY) ?? '';
    this.select.replaceChildren(new Option(t('stage.defaultSky'), ''));
    for (const s of skies) this.select.add(new Option(s.name, s.id, false, s.id === current));
    if (current && !skies.some((s) => s.id === current)) storage.set(BACKGROUND_KEY, '');
  }

  /** Choisit le fond (`''` = ciel par défaut) ; au démarrage, celui mémorisé. */
  async apply(id = storage.get(BACKGROUND_KEY) ?? '') {
    let params: Params = defaults(skyboxSpec);
    if (id) {
      try {
        params = (await api.load('skybox', id)).params as Params;
      } catch {
        id = '';
      }
    }
    storage.set(BACKGROUND_KEY, id);
    this.show(params);
  }

  /**
   * Une skybox vient d'être enregistrée (`params`) ou supprimée (`null`) : si c'est le fond choisi, il
   * change aussitôt (sinon il restait l'ancienne version, signalé par Hugo).
   */
  libraryChanged(id: string, params: Params | null) {
    this.refresh();
    if (id !== (storage.get(BACKGROUND_KEY) ?? '')) return;
    if (params) this.show(structuredClone(params));
    else this.apply('');
  }

  private show(params: Params) {
    this.params = params as unknown as SkyboxParams;
    const editor = this.app.editor;
    if (!editor.usesBackground) return;
    this.app.viewer.sky.update(this.params, this.display().skyPanorama);
    editor.backgroundChanged?.();
  }
}
