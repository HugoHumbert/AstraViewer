import { HISTORY_LENGTH, type LlmStatus, type SessionInfo } from '../../shared/registry.ts';
import { sanitize, type Params } from '../../shared/spec.ts';
import { api, type HostedProvider, type KeyInfo } from '../api.ts';
import { t } from '../i18n/index.ts';
import { AiSetup, type InstallState } from '../ui/aiSetup.ts';
import { AI_SOURCES, companyOf, renderKeyForm, renderSourceTabs, type AiSourceId } from '../ui/aiSource.ts';
import { $, busy, storage, toast } from '../ui/dom.ts';
import type { App } from './types.ts';

const SOURCE_KEY = 'astra.aiSource';
/** Modèle choisi, mémorisé par source (`astra.model.claude`…). */
const modelKey = (source: AiSourceId) => `astra.model.${source}`;

export interface PromptOptions {
  session(): SessionInfo;
  /** Le prompt peut tirer une graine au hasard (pas pendant l'édition d'une lune ou d'un compagnon). */
  mayRandomizeSeed(): boolean;
  /** Liste d'autocomplétion ouverte : Entrée y choisit un nom au lieu de valider. */
  completing(): boolean;
  /** Après un prompt réussi sur l'onglet `type` (ou un échec : `ok` faux). */
  done(type: string, ok: boolean): void;
}

/**
 * Onglet Prompt : source de l'IA (Local / Claude / ChatGPT, une seule à la fois), modèles, encart
 * « IA indisponible » ou clé, historique de l'objet, et l'envoi du prompt.
 */
export class Prompt {
  private readonly modelSelect = $<HTMLSelectElement>('#model');
  private readonly input = $<HTMLTextAreaElement>('#prompt');
  private available = true;
  /** Un prompt attend sa réponse. */
  private running = false;
  private install: InstallState = null;
  private status: LlmStatus = { providers: [] };
  /** Source choisie (mémorisée) ; null au premier lancement. */
  private source = AI_SOURCES.find((s) => s.id === storage.get(SOURCE_KEY))?.id ?? null;
  private keys: Record<HostedProvider, KeyInfo> | null = null;
  private readonly setup: AiSetup;

  constructor(private app: App, private opts: PromptOptions) {
    this.setup = new AiSetup($('#ai-setup'), {
      retry: () => this.refresh(),
      install: () => this.installModel(),
      openManual: () => $<HTMLButtonElement>('.tabs button[data-tab="manual"]').click(),
      useHosted: (provider) => this.pickSource(provider),
    });
    // Ollama installé ou lancé pendant que la page était en arrière-plan : on revérifie au retour.
    window.addEventListener('focus', () => {
      if (!this.available && this.current() === 'ollama' && !(this.install && 'progress' in this.install)) this.refresh();
    });
    this.modelSelect.addEventListener('change', () => storage.set(modelKey(this.current()), this.modelSelect.value.slice(this.modelSelect.value.indexOf(':') + 1)));
    $('#edit').addEventListener('click', () => this.run());
    this.input.addEventListener('keydown', (e) => {
      // Entrée valide le prompt ; Maj+Entrée fait un saut de ligne. Pendant la saisie d'un caractère
      // composé (accent, IME), Entrée ne valide pas.
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !opts.completing()) {
        e.preventDefault();
        this.run();
      }
    });
  }

  /** Un prompt de l'historique revient dans le champ, curseur à la fin. */
  private reuse(prompt: string) {
    this.input.value = prompt;
    this.input.dispatchEvent(new Event('input'));
    this.input.focus();
    this.input.setSelectionRange(prompt.length, prompt.length);
  }

  private pickSource(id: AiSourceId) {
    this.source = id;
    storage.set(SOURCE_KEY, id);
    this.render();
  }

  /**
   * IA imposée par le serveur, sans choix ni clé : la démo (l'IA locale de l'hôte) et le service en
   * ligne (l'IA fournie, seule dans l'état renvoyé).
   */
  private managed() {
    const s = this.opts.session();
    return s.demo || !!s.accounts;
  }

  /** Source affichée : celle que le serveur impose, sinon celle choisie. */
  private current(): AiSourceId {
    const s = this.opts.session();
    if (s.demo) return 'ollama';
    if (s.accounts) return (this.status.providers[0]?.id as AiSourceId | undefined) ?? 'claude';
    return this.source ?? 'ollama';
  }

  /** Onglets, puis selon la source : modèles, encart « sans IA » (locale) ou clé (hébergée). */
  render() {
    const source = this.current();
    const tabs = $('#ai-source-tabs');
    tabs.hidden = this.managed();
    renderSourceTabs(tabs, source, (id) => this.pickSource(id));
    const provider = this.status.providers.find((p) => p.id === source);
    this.available = !!provider?.available;

    this.modelSelect.replaceChildren();
    const saved = storage.get(modelKey(source));
    for (const m of provider?.available ? provider.models : []) {
      this.modelSelect.add(new Option(m, `${source}:${m}`, false, saved ? saved === m : m === provider!.defaultModel));
    }
    $<HTMLButtonElement>('#edit').disabled = !this.available || this.running;
    const service = !!this.opts.session().accounts;
    // Service en ligne : l'IA fournie, éventuellement indisponible un moment (pas d'encart d'installation).
    $('.tab[data-tab="prompt"]').classList.toggle('no-ai', !this.available && !service);
    $('#ai-note').textContent = service
      ? t(this.available ? 'ai.note.service' : 'ai.note.serviceDown')
      : source === 'ollama' ? t('ai.note.local') : t('ai.note.paid', { company: companyOf(source) });

    const keyBox = $('#ai-key');
    keyBox.hidden = source === 'ollama' || this.managed();
    if (source !== 'ollama' && !keyBox.hidden) renderKeyForm(keyBox, source, this.keys?.[source], () => this.refresh());
    this.renderSetup();
  }

  private renderSetup() {
    // L'encart « sans IA » ne concerne que l'IA locale ; une IA hébergée sans clé montre le champ de la clé.
    const show = !this.available && this.current() === 'ollama';
    $('#ai-setup').hidden = !show;
    if (show) this.setup.render(this.status.providers.find((p) => p.id === 'ollama'), this.install, this.opts.session().demo);
  }

  private async installModel() {
    this.install = { progress: 0 };
    this.renderSetup();
    try {
      await api.pull((p) => {
        if (p.total) this.install = { progress: (p.completed ?? 0) / p.total };
        this.renderSetup();
      });
      this.install = null;
      await this.refresh();
      if (this.available) toast(t('ai.installed'));
    } catch (e) {
      this.install = { error: (e as Error).message };
      this.renderSetup();
    }
  }

  /** Relit l'état des IA (et des clés) ; ne fait aucun appel payant. */
  async refresh() {
    try {
      this.status = await api.llmStatus();
    } catch {
      this.status = { providers: [] };
    }
    if (!this.managed()) this.keys = await api.keys().catch(() => null);
    // Premier lancement : l'IA locale si elle marche, sinon une IA hébergée déjà configurée.
    if (!this.source) {
      const ready = this.status.providers.find((p) => p.id === 'ollama' && p.available) ?? this.status.providers.find((p) => p.available);
      this.source = (ready?.id as AiSourceId | undefined) ?? 'ollama';
    }
    if (!this.install || 'error' in this.install) this.render();
  }

  /** Historique des prompts de l'objet affiché, le plus récent en haut. */
  renderHistory() {
    const ol = $('#history');
    ol.replaceChildren();
    const s = this.app.state();
    for (const h of s.history) {
      const li = document.createElement('li');
      li.className = h.error ? 'err' : h.undone ? 'undone' : '';
      // Clic sur le prompt : il revient dans le champ, prêt à être relancé (Entrée) ou retouché (demande d'Hugo :
      // ne plus le copier-coller à la main). Pas d'envoi direct : un clic par mégarde coûterait un appel.
      const again = Object.assign(document.createElement('button'), { type: 'button', className: 'history-prompt', textContent: h.prompt, title: t('panel.reusePrompt') });
      again.addEventListener('click', () => this.reuse(h.prompt));
      // Bouton visible en plus du texte cliquable (Hugo ne voyait pas qu'on pouvait cliquer sur le texte).
      const reuse = Object.assign(document.createElement('button'), { type: 'button', className: 'small history-reuse', textContent: t('panel.reuse'), title: t('panel.reusePrompt') });
      reuse.addEventListener('click', () => this.reuse(h.prompt));
      li.append(again, document.createElement('br'), h.result, reuse);
      if (h.undone) li.append(' ', Object.assign(document.createElement('span'), { className: 'undone-tag', textContent: t('undo.undoneTag') }));
      // Encore défaisable : on peut revenir à l'objet d'avant ce prompt (et ce qui a suivi), puis rétablir.
      else if (!h.error && this.app.undo.has(s, h)) {
        const back = Object.assign(document.createElement('button'), { className: 'small history-back', textContent: t('undo.beforePrompt') });
        back.title = t('undo.beforePromptTitle');
        back.addEventListener('click', () => this.app.undo.undo(this.app.state(), h));
        li.append(back);
      }
      ol.prepend(li);
    }
  }

  private setRunning(on: boolean) {
    this.running = on;
    $<HTMLButtonElement>('#edit').disabled = !this.available || on;
  }

  private async run() {
    const app = this.app;
    const prompt = this.input.value.trim();
    if (!prompt) return toast(t('panel.emptyPrompt'), true);
    // Un seul prompt à la fois : un second (double Entrée) partirait de la même fiche et serait décompté pour rien.
    if (this.running) return toast(t('panel.running'), true);
    const [provider, ...rest] = this.modelSelect.value.split(':');
    const model = rest.join(':');
    const type = app.editor.type;
    const ed = app.editors[type];
    const s = app.state();
    // Les prompts défaits (Ctrl+Z) ne sont plus le contexte de l'objet.
    const history = s.history.filter((h) => !h.error && !h.undone).slice(-HISTORY_LENGTH).map((h) => h.prompt);
    // Pendant l'attente, l'utilisateur peut changer d'onglet ou d'objet (nouveau, chargement, dé, lune
    // ouverte ou refermée). Le tableau `history` est remplacé à chaque changement d'objet : tant que
    // c'est le même, l'objet de l'onglet est bien celui du prompt.
    const entries = s.history;
    const sameObject = () => app.states[type] === s && s.history === entries;
    const t0 = performance.now();
    let ok = false;
    this.setRunning(true);
    try {
      const current = { name: s.name, params: s.params };
      const res = await busy(t('panel.editing', { model }), () =>
        ed.prompt
          ? ed.prompt({ prompt, provider, model, current, history }, (text) => ($('#busy-text').textContent = text))
          : api.generate({
              type,
              prompt,
              provider,
              model,
              current,
              history,
              randomizeSeed: s.id === null && !s.dirty && this.opts.mayRandomizeSeed(),
              nameIsPlaceholder: s.name === ed.texts.newName,
            }),
      );
      const secs = ((performance.now() - t0) / 1000).toFixed(0);
      if (!sameObject()) {
        // L'objet du prompt n'est plus là : l'appliquer écraserait celui qui l'a remplacé.
        toast(t('panel.resultDropped'), true);
      } else {
        // Retouches faites pendant l'attente : une étape à elles, avant celle du prompt (Ctrl+Z).
        app.undo.commit(s);
        const entry = { prompt, result: t('panel.result', { name: res.name, secs }), error: false };
        s.history.push(entry);
        if (type === app.editor.type) {
          app.setObject(s.id, res.name, res.params as Params, true);
        } else {
          // Autre onglet affiché : le résultat va dans l'objet d'origine, montré au retour sur son onglet.
          s.name = res.name;
          s.params = sanitize(ed.spec, res.params);
          s.dirty = true;
          s.rolled = false;
          toast(t('panel.resultElsewhere', { name: res.name }));
        }
        app.undo.commit(s, { prompt: entry });
        ok = true;
      }
      // La zone de texte est commune aux onglets : on ne la vide que si elle contient encore ce prompt.
      if (this.input.value.trim() === prompt) this.input.value = '';
    } catch (e) {
      const message = (e as Error).message;
      if (sameObject()) s.history.push({ prompt, result: message, error: true });
      else toast(message, true);
    } finally {
      this.setRunning(false);
    }
    if (type === app.editor.type) this.renderHistory();
    this.opts.done(type, ok);
  }
}
