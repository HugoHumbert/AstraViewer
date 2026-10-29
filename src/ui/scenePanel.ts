import type { LinkStatus } from '../../shared/link.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { icon } from './icons.ts';

/** Une ligne du panneau : le fond (index -1) ou un élément de la vue. */
export interface SceneRow {
  index: number;
  type: string;
  name: string;
  status: LinkStatus;
  thumb: string | null;
}

export interface ScenePanelActions {
  save(index: number): void;
  revert(index: number): void;
  open(index: number): void;
  saveAll(): void;
  /** Ouvre le choix d'un objet à ajouter (sous le bouton). */
  add(anchor: HTMLElement): void;
  remove(index: number): void;
}

/** États qui ont quelque chose à enregistrer. */
export const SAVABLE: LinkStatus[] = ['new', 'missing', 'modified'];

/**
 * Panneau « Scène » des vues : le fond et les objets, leur état par rapport à la bibliothèque,
 * et les actions possibles (enregistrer dans la bibliothèque, rétablir l'original, ouvrir).
 */
export class ScenePanel {
  constructor(private el: HTMLElement, private actions: ScenePanelActions) {}

  render(rows: SceneRow[]) {
    this.el.replaceChildren();
    const head = document.createElement('div');
    head.className = 'scene-head';
    head.append(Object.assign(document.createElement('h3'), { textContent: t('scene.title') }));
    const pending = rows.filter((r) => SAVABLE.includes(r.status)).length;
    if (pending > 1) {
      const all = Object.assign(document.createElement('button'), { className: 'small scene-save-all', textContent: t('scene.saveAll', { n: pending }) });
      all.addEventListener('click', () => this.actions.saveAll());
      head.append(all);
    }
    const add = Object.assign(document.createElement('button'), { className: 'small scene-add', textContent: t('scene.add'), title: t('scene.addTitle') });
    add.prepend(icon('add'));
    add.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.add(add);
    });
    head.append(add);
    this.el.append(head);

    const list = document.createElement('ul');
    list.className = 'scene-list';
    for (const row of rows) {
      const li = document.createElement('li');
      li.dataset.index = String(row.index);
      li.dataset.status = row.status;
      const img = row.thumb
        ? Object.assign(document.createElement('img'), { src: row.thumb, alt: '' })
        : Object.assign(document.createElement('span'), { className: 'noimg' });
      if (img instanceof HTMLImageElement) img.addEventListener('error', () => img.replaceWith(Object.assign(document.createElement('span'), { className: 'noimg' })));
      const text = document.createElement('div');
      text.className = 'scene-text';
      text.append(
        Object.assign(document.createElement('span'), { className: 'scene-name', textContent: row.name, title: row.name }),
        Object.assign(document.createElement('span'), { className: 'scene-type', textContent: t(`type.${row.type}` as MessageKey) }),
      );
      const badge = Object.assign(document.createElement('span'), {
        className: `badge badge-${row.status}`,
        textContent: t(`scene.status.${row.status}` as MessageKey),
        title: t(`scene.hint.${row.status}` as MessageKey),
      });
      const buttons = document.createElement('div');
      buttons.className = 'scene-actions';
      const button = (label: MessageKey, title: MessageKey, fn: () => void) => {
        const b = Object.assign(document.createElement('button'), { className: 'small', textContent: t(label), title: t(title) });
        b.addEventListener('click', fn);
        buttons.append(b);
      };
      if (SAVABLE.includes(row.status)) button('scene.save', row.status === 'modified' ? 'scene.saveTitle' : 'scene.saveNewTitle', () => this.actions.save(row.index));
      if (row.status === 'modified') button('scene.revert', 'scene.revertTitle', () => this.actions.revert(row.index));
      if (row.status !== 'new' && row.status !== 'missing') button('scene.open', 'scene.openTitle', () => this.actions.open(row.index));
      if (row.index >= 0) button('scene.remove', 'scene.removeTitle', () => this.actions.remove(row.index));
      li.append(img, text, badge, buttons);
      list.append(li);
    }
    this.el.append(list);
  }
}
