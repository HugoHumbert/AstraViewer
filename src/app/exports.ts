import { t } from '../i18n/index.ts';
import { download, fileName } from '../export/planet.ts';
import { $, busy, toast } from '../ui/dom.ts';
import type { App } from './types.ts';

/** Menu « Exporter » : les exports de l'éditeur affiché, plus la fiche JSON (réimportable). */
export class Exports {
  private readonly menu = $('#export-menu');

  constructor(private app: App, private mobile: boolean) {
    $('#export-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      this.menu.hidden = !this.menu.hidden;
    });
    document.addEventListener('click', () => (this.menu.hidden = true));
  }

  /** Reconstruit le menu pour l'éditeur affiché. */
  render() {
    this.menu.replaceChildren();
    for (const o of [...this.app.editor.exports, { id: 'json', label: t('export.json'), desktopOnly: false }]) {
      if (o.desktopOnly && this.mobile) continue;
      const btn = Object.assign(document.createElement('button'), { textContent: o.label });
      btn.dataset.export = o.id;
      btn.addEventListener('click', () => this.run(o.id, o.label));
      this.menu.append(btn);
    }
  }

  private async run(id: string, label: string) {
    this.menu.hidden = true;
    const { editor } = this.app;
    const s = this.app.state();
    try {
      if (id === 'json') {
        const json = JSON.stringify({ type: editor.type, name: s.name, version: editor.spec.version, params: s.params }, null, 2);
        return download(new Blob([json], { type: 'application/json' }), `${fileName(s.name)}.json`);
      }
      const { blob, filename } = await busy(`${label}…`, () => editor.export(id, s.name, s.params));
      download(blob, filename);
    } catch (e) {
      toast(t('export.failed', { error: (e as Error).message }), true);
    }
  }
}
