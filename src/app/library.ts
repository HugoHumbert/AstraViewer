import type { LibraryEntry } from '../../shared/registry.ts';
import { defaults } from '../../shared/spec.ts';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { askText } from '../ui/dialog.ts';
import { $, thumbnail, toast } from '../ui/dom.ts';
import { filterByName, toggleSelection } from '../ui/librarySearch.ts';
import type { Children } from './children.ts';
import type { App } from './types.ts';

/** Identifiant lisible tiré d'un nom (« Planète rouge » → « planete-rouge »). */
const slug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'objet';

/** Nouvel identifiant pour un objet de la bibliothèque. */
export const newId = (name: string) => `${slug(name)}-${Math.random().toString(36).slice(2, 6)}`;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.readAsDataURL(blob);
  });
}

/**
 * Colonne Bibliothèque : objets de l'onglet affiché, recherche par nom, sélection multiple et
 * suppression ; enregistrer, enregistrer une copie, nouvel objet.
 */
export class Library {
  /** Objets de l'onglet affiché (dernière lecture). */
  private entries: LibraryEntry[] = [];
  private type = '';
  private readonly search = $<HTMLInputElement>('#library-search');
  private selecting = false;
  private selected = new Set<string>();
  /** Dernier objet coché : Maj+clic sélectionne la plage jusqu'à lui. */
  private anchor: string | null = null;

  constructor(private app: App, private children: Children) {
    this.search.addEventListener('input', () => this.render());
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.search.value = '';
        this.render();
      }
    });
    $('#library-select').addEventListener('click', () => {
      this.setSelecting(!this.selecting);
      this.render();
    });
    $('#library-all').addEventListener('click', () => {
      const shown = this.visible();
      const all = shown.every((e) => this.selected.has(e.id));
      // Seulement les objets affichés : la recherche restreint la sélection.
      for (const e of shown) {
        if (all) this.selected.delete(e.id);
        else this.selected.add(e.id);
      }
      this.render();
    });
    $('#library-delete').addEventListener('click', async () => {
      const ids = [...this.selected];
      if (!ids.length || !confirm(t('library.confirmDeleteMany', { n: ids.length }))) return;
      await this.remove(this.type, ids);
      this.setSelecting(false);
      this.render();
    });

    $('#save').addEventListener('click', () => this.save());
    const saveMenu = $('#save-menu');
    $('#save-more').addEventListener('click', (e) => {
      e.stopPropagation();
      saveMenu.hidden = !saveMenu.hidden;
    });
    document.addEventListener('click', () => (saveMenu.hidden = true));
    $('#save-copy').addEventListener('click', () => {
      saveMenu.hidden = true;
      this.saveCopy();
    });
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (e.shiftKey) this.saveCopy();
        else this.save();
      }
    });
    $('#new').addEventListener('click', () => {
      if (!app.confirmDiscard()) return;
      app.resetHistory();
      app.setObject(null, app.editor.texts.newName, defaults(app.editor.spec), false);
    });
  }

  /** Relit la liste de l'onglet affiché. */
  async refresh() {
    const type = this.app.editor.type;
    let library: LibraryEntry[] = [];
    try {
      library = await api.list(type);
    } catch (e) {
      toast(t('library.unavailable', { error: (e as Error).message }), true);
    }
    if (type !== this.app.editor.type) return; // l'utilisateur a changé d'onglet entre-temps
    // Autre onglet : recherche et sélection repartent de zéro.
    if (type !== this.type) {
      this.type = type;
      this.search.value = '';
      this.setSelecting(false);
    }
    this.entries = library;
    // Les objets supprimés ailleurs sortent de la sélection.
    this.selected = new Set([...this.selected].filter((id) => library.some((e) => e.id === id)));
    this.render();
  }

  /** Liste affichée : objets dont le nom correspond à la recherche. */
  private visible() {
    return filterByName(this.entries, this.search.value);
  }

  render() {
    const type = this.type;
    if (!type) return;
    const app = this.app;
    const list = $('#library-list');
    list.replaceChildren();
    list.classList.toggle('selecting', this.selecting);
    const shown = this.visible();
    if (!this.entries.length) {
      list.append(Object.assign(document.createElement('li'), { className: 'empty', textContent: app.editor.texts.empty }));
    } else if (!shown.length) {
      list.append(Object.assign(document.createElement('li'), { className: 'empty', textContent: t('library.noMatch') }));
    }
    for (const entry of shown) {
      const li = document.createElement('li');
      li.dataset.id = entry.id;
      li.classList.toggle('selected', this.selected.has(entry.id));
      const img = thumbnail(entry.thumb);
      const name = Object.assign(document.createElement('span'), { className: 'lib-name', textContent: entry.name, title: entry.name });
      if (this.selecting) {
        const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'lib-check', checked: this.selected.has(entry.id), tabIndex: -1 });
        box.setAttribute('aria-label', entry.name);
        li.append(box, img, name);
      } else {
        const del = Object.assign(document.createElement('button'), { className: 'del', textContent: '×', title: t('library.delete') });
        del.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (!confirm(t('library.confirmDelete', { name: entry.name }))) return;
          await this.remove(type, [entry.id]);
        });
        li.append(img, name, del);
      }
      li.addEventListener('click', async (e) => {
        if (this.selecting) {
          this.selected = toggleSelection(this.selected, shown.map((x) => x.id), entry.id, this.anchor, e.shiftKey);
          this.anchor = entry.id;
          this.render();
          return;
        }
        if (entry.id === app.state().id || !app.confirmDiscard()) return;
        try {
          app.load(await api.load(type, entry.id));
        } catch (err) {
          toast((err as Error).message, true);
        }
      });
      list.append(li);
    }
    this.renderSelectionBar();
    this.highlight();
  }

  /** Marque l'objet affiché dans la liste. */
  highlight() {
    for (const li of document.querySelectorAll<HTMLElement>('#library-list li')) li.classList.toggle('current', li.dataset.id === this.app.state().id);
  }

  private setSelecting(on: boolean) {
    this.selecting = on;
    this.selected = new Set();
    this.anchor = null;
    $('#library-select').classList.toggle('active', on);
  }

  private renderSelectionBar() {
    $('#library-selection').hidden = !this.selecting;
    $('#library-select').textContent = t(this.selecting ? 'library.selectDone' : 'library.select');
    $('#library-count').textContent = t('library.selectedCount', { n: this.selected.size });
    const shown = this.visible();
    const all = shown.length > 0 && shown.every((e) => this.selected.has(e.id));
    $('#library-all').textContent = t(all ? 'library.selectNone' : 'library.selectAll');
    $<HTMLButtonElement>('#library-all').disabled = !shown.length;
    $<HTMLButtonElement>('#library-delete').disabled = !this.selected.size;
  }

  /** Supprime des objets de la bibliothèque et répercute la suppression partout (fond, vues, catalogue). */
  private async remove(type: string, ids: string[]) {
    let failed = 0;
    for (const id of ids) {
      try {
        await api.remove(type, id);
        if (this.app.states[type].id === id) this.app.states[type].id = null;
        this.app.libraryChanged(type, id, null);
      } catch {
        failed++;
      }
    }
    if (failed) toast(t('library.deleteFailed', { n: failed }), true);
    else if (ids.length > 1) toast(t('library.deletedMany', { n: ids.length }));
    await this.refresh();
  }

  /** Enregistre l'objet affiché (le parent, pendant l'édition d'un enfant) ; renvoie vrai si c'est fait. */
  async save(): Promise<boolean> {
    if (this.children.editing()) this.children.close();
    const app = this.app;
    const s = app.state();
    const type = app.editor.type;
    const name = s.name.trim() || t('library.untitled');
    const id = s.id ?? newId(name);
    try {
      const thumbnail = await blobToDataUrl(await app.viewer.capture(256, 256, undefined, false));
      await api.save(type, id, { name, params: s.params, thumbnail });
      s.id = id;
      app.markDirty(false);
      toast(t('library.saved', { name }));
      this.refresh();
      app.libraryChanged(type, id, s.params);
      return true;
    } catch (e) {
      toast(t('library.saveFailed', { error: (e as Error).message }), true);
      return false;
    }
  }

  /**
   * Enregistre une copie de l'objet affiché sous un autre nom : la copie (nouvel identifiant) devient
   * l'objet affiché, l'original reste tel qu'il est dans la bibliothèque. Les retouches non
   * enregistrées vont dans la copie. Pendant l'édition d'une lune ou d'un compagnon, c'est le parent
   * qui est copié (avec elle).
   */
  async saveCopy(): Promise<boolean> {
    if (this.children.editing()) this.children.close();
    const s = this.app.state();
    const base = s.name.trim() || t('library.untitled');
    const name = await askText(t('library.copyPrompt'), t('library.copyName', { name: base }), { ok: t('library.copySave'), cancel: t('moon.cancel') });
    if (name === null) return false;
    s.id = null;
    s.name = name;
    $<HTMLInputElement>('#name').value = name;
    return this.save();
  }
}
