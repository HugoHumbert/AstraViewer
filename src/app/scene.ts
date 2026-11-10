import type { LibraryEntry } from '../../shared/registry.ts';
import { sanitize, type Params } from '../../shared/spec.ts';
import { linkStatus, linkTo, paramsHash, type SourceLink } from '../../shared/link.ts';
import { addElement, removeElement, rescaledSize, VIEW_LIMITS, type ViewElement, type ViewParams } from '../../shared/view.ts';
import { api } from '../api.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import type { ViewEditor } from '../editors/view.ts';
import { AddMenu } from '../ui/addMenu.ts';
import { Autocomplete, type Suggestion } from '../ui/autocomplete.ts';
import { $, toast } from '../ui/dom.ts';
import { SAVABLE, ScenePanel, type SceneRow } from '../ui/scenePanel.ts';
import { newId } from './library.ts';
import type { App } from './types.ts';

type SceneItem = { type: string; name: string; params: Params } & SourceLink;
type Original = { params: unknown; updatedAt: string } | null;

/** Objets citables dans le prompt d'une vue ou ajoutables à la main : toute la bibliothèque, sauf les vues. */
const CITABLE_TYPES = ['planet', 'star', 'blackhole', 'galaxy', 'asteroids', 'skybox'];

/** Le fond (index -1) et les éléments d'une fiche de vue. */
function sceneItems(p: ViewParams): SceneItem[] {
  return [{ ...p.scene.skybox, type: 'skybox' }, ...p.scene.elements];
}
function sceneTarget(p: ViewParams, index: number): SceneItem {
  return index < 0 ? (p.scene.skybox as SceneItem) : (p.scene.elements[index] as SceneItem);
}
const typeOf = (p: ViewParams, index: number) => (index < 0 ? 'skybox' : p.scene.elements[index].type);

/**
 * Contenu d'une vue côté interface : panneau « Dans la scène » (état de chaque copie par rapport à la
 * bibliothèque, enregistrer, rétablir, ouvrir, retirer), ajout à la main (menu « + Ajouter »), reprise
 * automatique des originaux changés, et catalogue de la bibliothèque (autocomplétion « @ » du prompt).
 * Les objets d'une vue sont des copies ; `originals` garde la dernière version lue de chaque original.
 */
export class Scene {
  /** Originaux des objets de la vue (clé « type/id ») ; null = supprimé de la bibliothèque. */
  private readonly originals = new Map<string, Original>();
  private readonly panel: ScenePanel;
  private readonly addMenu: AddMenu;
  readonly autocomplete: Autocomplete;
  private catalog: Suggestion[] = [];

  constructor(private app: App, private viewEditor: ViewEditor, opts: { pickFile(): void }) {
    this.panel = new ScenePanel($('#scene-panel'), {
      save: (i) => this.saveItems([i]),
      revert: (i) => this.revert(i),
      open: (i) => this.open(i),
      add: async (anchor) => {
        if (this.addMenu.isOpen) return this.addMenu.close();
        await this.refreshCatalog();
        this.addMenu.open(anchor, this.catalog);
      },
      remove: (i) => {
        const next = this.copy();
        removeElement(next.scene, i);
        this.apply(next);
      },
      saveAll: () => {
        const p = this.view();
        this.saveItems(sceneItems(p).map((it, k) => (SAVABLE.includes(this.statusOf(it)) ? k - 1 : null)).filter((k): k is number => k !== null));
      },
    });
    this.addMenu = new AddMenu((entry) => this.addFromLibrary(entry), opts.pickFile);
    this.autocomplete = new Autocomplete(
      $<HTMLTextAreaElement>('#prompt'),
      () => this.catalog,
      () => app.editor.type === 'view',
      (type) => t(`type.${type}` as MessageKey),
      () => [t('autocomplete.open'), t('autocomplete.close')],
    );
  }

  private view = () => this.app.states.view.params as unknown as ViewParams;
  private copy = () => structuredClone(this.app.states.view.params) as unknown as ViewParams;
  /** Remplace la fiche de la vue affichée (`dirty` : la vue devient « non enregistrée »). */
  private apply(next: ViewParams, dirty = true) {
    const s = this.app.states.view;
    this.app.setObject(s.id, s.name, next as unknown as Params, dirty);
  }
  private original = (type: string, id: string | null) => (id ? this.originals.get(`${type}/${id}`) : null);
  private statusOf = (item: SceneItem) => linkStatus(item, this.original(item.type, item.sourceId));

  /** Relit la bibliothèque (pour « @ » et « + Ajouter »). */
  async refreshCatalog() {
    const lists = await Promise.all(CITABLE_TYPES.map((type) => api.list(type).catch(() => [] as LibraryEntry[])));
    this.catalog = lists.flat().map((e) => ({ id: e.id, type: e.type, name: e.name, thumb: e.thumb }));
  }

  render() {
    if (this.app.editor.type !== 'view') return;
    const rows: SceneRow[] = sceneItems(this.view()).map((item, k) => ({
      index: k - 1,
      type: item.type,
      name: item.name,
      status: this.statusOf(item),
      thumb: this.original(item.type, item.sourceId) ? `/api/library/${item.type}/${item.sourceId}/thumb.png` : null,
    }));
    this.panel.render(rows);
  }

  /**
   * Relit les originaux des objets de la vue, puis reprend automatiquement ceux qui ont changé
   * dans la bibliothèque sans avoir été retouchés dans la vue.
   */
  async sync() {
    await Promise.all(
      sceneItems(this.view())
        .filter((it) => it.sourceId)
        .map(async (it) => {
          const key = `${it.type}/${it.sourceId}`;
          try {
            const item = await api.load(it.type, it.sourceId!);
            this.originals.set(key, { params: item.params, updatedAt: item.updatedAt });
          } catch (e) {
            if ((e as { status?: number }).status === 404) this.originals.set(key, null);
          }
        }),
    );
    if (this.app.editor.type !== 'view') return;
    const next = this.copy();
    const updated: string[] = [];
    sceneItems(next).forEach((it, k) => {
      if (this.statusOf(it) !== 'outdated') return;
      this.takeOriginal(next, k - 1);
      updated.push(it.name);
    });
    if (updated.length) {
      // Reprise automatique, pas une retouche : la vue garde son état « enregistrée » (rechargée, elle
      // reprendrait de même les originaux). Pas une étape de Ctrl+Z non plus.
      const s = this.app.states.view;
      this.app.undo.untracked(s, () => this.apply(next, s.dirty));
      toast(t('scene.updated', { names: updated.join(', ') }));
    } else this.render();
  }

  /** Remet l'original dans la copie `index` ; un rayon changé garde la distance (la taille à l'écran suit). */
  private takeOriginal(next: ViewParams, index: number) {
    const item = sceneTarget(next, index);
    const o = this.original(typeOf(next, index), item.sourceId)!;
    if (index >= 0) next.scene.elements[index].size = rescaledSize(typeOf(next, index), item.params, o.params as Params, next.scene.elements[index].size);
    Object.assign(item, { params: o.params, ...linkTo(item.sourceId!, o.updatedAt, o.params) });
  }

  private async addFromLibrary(entry: Suggestion) {
    try {
      const item = await api.load(entry.type, entry.id);
      this.originals.set(`${item.type}/${item.id}`, { params: item.params, updatedAt: item.updatedAt });
      // Fiche validée comme dans la vue : la copie est identique à l'original (« bibliothèque »).
      const params = sanitize(this.app.editors[item.type].spec, item.params as Params);
      this.put(item.type, item.name, params, linkTo(item.id, item.updatedAt, params));
    } catch (e) {
      toast(t('scene.addFailed', { error: (e as Error).message }), true);
    }
  }

  /** Met un objet dans la vue affichée : une skybox remplace le fond, un objet prend une place libre. */
  put(type: string, name: string, params: Params, link: SourceLink) {
    const next = this.copy();
    if (type === 'skybox') next.scene.skybox = { name, params, ...link };
    else {
      const i = addElement(next.scene, { type: type as ViewElement['type'], name, params, ...link });
      if (i < 0) return toast(t('scene.full', { max: VIEW_LIMITS.elements }), true);
      // Prêt à être glissé à sa place.
      this.viewEditor.selectSoon(i);
    }
    this.apply(next);
    toast(t(type === 'skybox' ? 'scene.skyboxChanged' : 'scene.added', { name }));
  }

  /** Enregistre des objets de la vue dans la bibliothèque (met à jour l'original, ou crée l'objet). */
  private async saveItems(indices: number[]) {
    const next = this.copy();
    let done = 0;
    try {
      for (const i of indices) {
        const item = sceneTarget(next, i);
        const type = typeOf(next, i);
        const saved = await api.save(type, item.sourceId ?? newId(item.name), { name: item.name, params: item.params });
        Object.assign(item, linkTo(saved.id, saved.updatedAt, saved.params));
        this.originals.set(`${type}/${saved.id}`, { params: saved.params, updatedAt: saved.updatedAt });
        this.app.libraryChanged(type, saved.id, saved.params as Params);
        done++;
      }
      this.apply(next);
      toast(t('scene.saved', { n: indices.length }));
    } catch (e) {
      // Arrêt en route (quota, bibliothèque pleine) : les objets déjà enregistrés restent rattachés, sinon
      // un nouvel essai les créait en double.
      if (done) this.apply(next);
      toast(t('library.saveFailed', { error: (e as Error).message }), true);
    }
  }

  /** Reprend la version de la bibliothèque pour un objet retouché dans la vue. */
  private revert(i: number) {
    const next = this.copy();
    if (!this.original(typeOf(next, i), sceneTarget(next, i).sourceId)) return;
    this.takeOriginal(next, i);
    this.apply(next);
  }

  /**
   * Ouvre l'objet dans son onglet, tel qu'il est dans la vue, rattaché à son original : l'enregistrer
   * là-bas met à jour la bibliothèque, et la vue le reprend en y revenant.
   */
  private open(i: number) {
    const app = this.app;
    const view = this.copy();
    const item = sceneTarget(view, i);
    const type = typeOf(view, i);
    if (!this.original(type, item.sourceId) || !app.confirmDiscard(type)) return;
    // La copie est confiée à l'onglet : elle sera reprise automatiquement si l'original y est enregistré.
    item.sourceHash = paramsHash(item.params);
    app.undo.untracked(app.states.view, () => (app.states.view.params = view as unknown as Params));
    const differs = this.statusOf({ ...item, type }) !== 'linked';
    app.states[type].history = [];
    app.switchEditor(type);
    app.setObject(item.sourceId, item.name, item.params, differs);
  }
}
