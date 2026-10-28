import type { LibraryFolderInfo } from '../../shared/registry.ts';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { choose } from './dialog.ts';

/** Chemin raccourci pour la colonne étroite : `…\AstraViewer\library` (le chemin complet est en infobulle). */
export function shortPath(path: string): string {
  const sep = path.includes('\\') ? '\\' : '/';
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length > 2 ? `…${sep}${parts.slice(-2).join(sep)}` : path;
}

/**
 * Bas de la colonne Bibliothèque : le dossier où sont rangées les créations et « Changer… »
 * (application locale seulement ; caché en démo). `changed` : la bibliothèque est à relire.
 */
export class LibraryFolderPanel {
  private info: LibraryFolderInfo | null = null;
  private busy = false;

  constructor(
    private el: HTMLElement,
    private toast: (msg: string, error?: boolean) => void,
    private changed: () => void,
  ) {}

  async refresh() {
    this.info = await api.libraryFolder().catch(() => null);
    this.render();
  }

  render() {
    const info = this.info;
    this.el.hidden = !info;
    this.el.replaceChildren();
    if (!info) return;
    const label = Object.assign(document.createElement('span'), { className: 'lf-label', textContent: t('folder.label') });
    const path = Object.assign(document.createElement('span'), { className: 'lf-path', textContent: shortPath(info.path), title: info.path });
    const row = Object.assign(document.createElement('div'), { className: 'lf-actions' });
    const change = Object.assign(document.createElement('button'), {
      className: 'lf-change',
      textContent: this.busy ? t('folder.picking') : t('folder.change'),
      disabled: this.busy,
    });
    change.addEventListener('click', () => this.change());
    row.append(change);
    if (!info.isDefault) {
      const reset = Object.assign(document.createElement('button'), { className: 'lf-reset link', textContent: t('folder.reset'), disabled: this.busy });
      reset.addEventListener('click', () => this.apply(null));
      row.append(reset);
    }
    this.el.append(label, path, row);
  }

  private async change() {
    if (!this.info || this.busy) return;
    let path: string | null;
    if (this.info.canPick) {
      // La boîte de Windows s'ouvre sur l'ordinateur ; le bouton attend sa réponse.
      this.busy = true;
      this.render();
      try {
        path = (await api.pickLibraryFolder(t('folder.pickTitle'))).path;
      } catch (e) {
        this.toast((e as Error).message, true);
        path = null;
      } finally {
        this.busy = false;
        this.render();
      }
    } else {
      path = prompt(t('folder.prompt'), this.info.path);
    }
    if (path) await this.apply(path);
  }

  /** Passe au dossier `path` (null : celui par défaut), en proposant d'y déplacer les créations. */
  private async apply(path: string | null) {
    if (!this.info) return;
    let move = false;
    if (this.info.objects > 0) {
      const choice = await choose(t('folder.moveQuestion', { count: String(this.info.objects) }), [
        { value: 'move', label: t('folder.move'), primary: true },
        { value: 'leave', label: t('folder.leave') },
        { value: 'cancel', label: t('keys.cancel') },
      ]);
      if (!choice || choice === 'cancel') return;
      move = choice === 'move';
    }
    try {
      const r = await api.setLibraryFolder(path, move);
      this.info = r.folder;
      this.render();
      this.changed();
      let msg = move ? t('folder.moved', { path: r.folder.path, count: String(r.moved) }) : t('folder.switched', { path: r.folder.path });
      if (r.kept) msg += ' ' + t('folder.kept', { count: String(r.kept) });
      this.toast(msg, r.kept > 0);
    } catch (e) {
      this.toast((e as Error).message, true);
    }
  }
}
