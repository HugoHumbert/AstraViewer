import { t, type MessageKey } from '../i18n/index.ts';
import type { Suggestion } from './autocomplete.ts';
import { filterByName } from './librarySearch.ts';

/**
 * Menu « + Ajouter » du panneau « Dans la scène » : les objets de la bibliothèque (recherche par nom,
 * vignette, type) et « Depuis un fichier… ». Choisir une skybox remplace le fond.
 */
export class AddMenu {
  private readonly el: HTMLElement;
  private readonly list: HTMLUListElement;
  private readonly search: HTMLInputElement;
  private entries: Suggestion[] = [];

  constructor(
    private onPick: (entry: Suggestion) => void,
    private onFile: () => void,
  ) {
    this.el = Object.assign(document.createElement('div'), { className: 'menu-items add-menu', hidden: true });
    this.search = Object.assign(document.createElement('input'), { type: 'search', autocomplete: 'off', className: 'add-search' });
    this.search.addEventListener('input', () => this.renderList());
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
      if (e.key === 'Enter') this.list.querySelector('button')?.click();
    });
    this.list = Object.assign(document.createElement('ul'), { className: 'add-list' });
    const file = Object.assign(document.createElement('button'), { type: 'button', className: 'add-file' });
    file.addEventListener('click', () => {
      this.close();
      this.onFile();
    });
    this.el.append(this.search, this.list, file);
    this.el.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => this.close());
  }

  get isOpen() {
    return !this.el.hidden;
  }

  /** Ouvre le menu sous `anchor` (le bouton « + Ajouter »), avec les objets de la bibliothèque. */
  open(anchor: HTMLElement, entries: Suggestion[]) {
    this.entries = entries;
    anchor.after(this.el);
    this.search.placeholder = t('library.search');
    this.el.querySelector('.add-file')!.textContent = t('scene.addFile');
    this.search.value = '';
    this.renderList();
    this.el.hidden = false;
    this.search.focus();
  }

  close() {
    this.el.hidden = true;
  }

  private renderList() {
    const shown = filterByName(this.entries, this.search.value);
    this.list.replaceChildren();
    if (!shown.length) {
      this.list.append(Object.assign(document.createElement('li'), { className: 'add-empty', textContent: t(this.entries.length ? 'scene.addNoMatch' : 'scene.addEmpty') }));
      return;
    }
    for (const entry of shown) {
      const li = document.createElement('li');
      const b = Object.assign(document.createElement('button'), { type: 'button' });
      b.dataset.id = entry.id;
      b.dataset.type = entry.type;
      const img = entry.thumb
        ? Object.assign(document.createElement('img'), { src: entry.thumb, alt: '' })
        : Object.assign(document.createElement('span'), { className: 'noimg' });
      if (img instanceof HTMLImageElement) img.addEventListener('error', () => img.replaceWith(Object.assign(document.createElement('span'), { className: 'noimg' })));
      const type = entry.type === 'skybox' ? t('scene.addSkybox') : t(`type.${entry.type}` as MessageKey);
      b.append(
        img,
        Object.assign(document.createElement('span'), { className: 'add-name', textContent: entry.name, title: entry.name }),
        Object.assign(document.createElement('span'), { className: 'add-type', textContent: type }),
      );
      b.addEventListener('click', () => {
        this.close();
        this.onPick(entry);
      });
      li.append(b);
      this.list.append(li);
    }
  }
}
