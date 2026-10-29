import { sanitize, type Params } from '../../shared/spec.ts';
import { NO_LINK, type SourceLink } from '../../shared/link.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { choose } from '../ui/dialog.ts';
import { $, toast } from '../ui/dom.ts';
import type { App } from './types.ts';

/**
 * Import d'une fiche exportée (`{ type, name, version, params }`) : bouton « Importer » ou
 * glisser-déposer sur la vue. L'objet arrive non enregistré dans l'onglet de son type ; pendant une vue,
 * il peut aussi y être ajouté (`putInView`).
 */
export class Importer {
  private readonly input = $<HTMLInputElement>('#import-file');
  /** Le prochain fichier choisi va dans la vue (« + Ajouter » → « Depuis un fichier… »). */
  private intoView = false;

  constructor(private app: App, private putInView: (type: string, name: string, params: Params, link: SourceLink) => void) {
    $('#import-btn').addEventListener('click', () => this.input.click());
    this.input.addEventListener('change', () => {
      const file = this.input.files?.[0];
      this.input.value = '';
      const into = this.intoView;
      this.intoView = false;
      if (file) this.importFile(file, into);
    });
    // Fenêtre de fichier fermée sans choix : le prochain import est un import ordinaire.
    this.input.addEventListener('cancel', () => (this.intoView = false));

    const stage = $('.stage');
    const dropHint = $('#drop-hint');
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    stage.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dropHint.hidden = false;
    });
    stage.addEventListener('dragleave', (e) => {
      if (!stage.contains(e.relatedTarget as Node)) dropHint.hidden = true;
    });
    stage.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dropHint.hidden = true;
      const file = e.dataTransfer!.files[0];
      if (file) this.importFile(file);
    });
  }

  /** Choisir un fichier à ajouter à la vue affichée. */
  pickForView() {
    this.intoView = true;
    this.input.click();
  }

  private async importFile(file: File, intoView = false) {
    const app = this.app;
    try {
      let data: { type?: unknown; name?: unknown; version?: unknown; params?: unknown };
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error(t('import.notJson'));
      }
      const type = typeof data.type === 'string' ? data.type : app.editor.type;
      if (!app.editors[type]) throw new Error(t('import.unknownType', { type: String(data.type) }));
      if (!data.params || typeof data.params !== 'object') throw new Error(t('import.noParams'));
      const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 80) : file.name.replace(/\.json$/i, '');
      // Dans une vue, un objet importé peut y être ajouté plutôt qu'ouvert dans son onglet.
      if (app.editor.type === 'view' && type !== 'view') {
        const choice = intoView ? 'view' : await choose(t('import.whereTo', { name }), [
          { value: 'view', label: t('import.toView') },
          { value: 'tab', label: t('import.toTab', { type: t(`type.${type}` as MessageKey) }) },
          { value: 'cancel', label: t('moon.cancel') },
        ]);
        if (choice === 'view') return this.putInView(type, name, sanitize(app.editors[type].spec, data.params as Params), NO_LINK);
        if (choice !== 'tab') return;
      }
      if (type !== app.editor.type) app.switchEditor(type);
      if (!app.confirmDiscard()) return;
      app.resetHistory();
      app.setObject(null, name, data.params as Params, true);
      toast(t('import.done', { name }));
      if (typeof data.version === 'number' && data.version > app.editor.spec.version) toast(t('import.newer'), true);
    } catch (e) {
      toast(t('import.failed', { error: (e as Error).message }), true);
    }
  }
}
