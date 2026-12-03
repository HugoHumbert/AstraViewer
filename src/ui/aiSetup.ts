import type { LlmStatus } from '../../shared/registry.ts';
import type { HostedProvider } from '../api.ts';
import { t } from '../i18n/index.ts';

type Provider = LlmStatus['providers'][number];

export interface AiSetupActions {
  retry(): void;
  install(): void;
  openManual(): void;
  /** Passe à une IA hébergée (son onglet, où l'on saisit la clé). */
  useHosted(provider: HostedProvider): void;
}

/** État de l'installation du modèle : progression de 0 à 1, ou erreur. */
export type InstallState = { progress: number } | { error: string } | null;

const OLLAMA_DOWNLOAD = 'https://ollama.com/download';

/**
 * Encart affiché sous l'onglet « Local » quand l'IA locale ne marche pas : la cause (Ollama
 * absent, Ollama sans modèle, serveur injoignable), la marche à suivre, l'autre possibilité
 * (Claude ou ChatGPT avec une clé) et le rappel que les réglages et le dé fonctionnent sans IA.
 */
export class AiSetup {
  constructor(private el: HTMLElement, private actions: AiSetupActions) {}

  /** `demo` : l'IA est celle de l'hôte de la démo ; l'invité ne peut rien installer. */
  render(ollama: Provider | undefined, install: InstallState, demo = false) {
    this.el.replaceChildren();
    const p = (text: string, className = '') => this.el.appendChild(Object.assign(document.createElement('p'), { textContent: text, className }));
    const row = () => this.el.appendChild(Object.assign(document.createElement('div'), { className: 'ai-actions' }));
    const button = (parent: HTMLElement, label: string, fn: () => void, primary = false) => {
      const b = Object.assign(document.createElement('button'), { textContent: label, className: primary ? 'primary' : '' });
      b.addEventListener('click', fn);
      return parent.appendChild(b);
    };

    const local = !demo && (ollama?.reason === 'noModel' || ollama?.reason === 'offline');
    this.el.append(Object.assign(document.createElement('h3'), { textContent: t(local ? 'ai.titleLocal' : 'ai.title') }));
    if (demo) {
      p(t('ai.demoOffline'));
      button(row(), t('ai.retry'), () => this.actions.retry());
    } else if (ollama?.reason === 'noModel' && ollama.install) {
      const { model, sizeGb } = ollama.install;
      p(t('ai.noModel'));
      if (install && 'progress' in install) {
        const bar = Object.assign(document.createElement('progress'), { max: 1, value: install.progress });
        this.el.append(bar);
        p(t('ai.installing', { model, pct: Math.round(install.progress * 100) }), 'hint');
      } else {
        const actions = row();
        button(actions, t('ai.install', { model, size: sizeGb.toLocaleString() }), () => this.actions.install(), true);
        if (install && 'error' in install) p(t('ai.installFailed', { error: install.error }), 'hint err');
        else p(t('ai.installHint'), 'hint');
      }
    } else if (ollama?.reason === 'offline') {
      // Version statique : la page (un site web) appelle Ollama elle-même, qui doit autoriser son adresse.
      p(__STATIC__ ? t('ai.offlineStatic', { origin: location.origin }) : t('ai.offline'));
      const actions = row();
      const link = Object.assign(document.createElement('a'), {
        href: OLLAMA_DOWNLOAD, target: '_blank', rel: 'noopener', className: 'button primary', textContent: t('ai.download'),
      });
      actions.append(link);
      button(actions, t('ai.retry'), () => this.actions.retry());
    } else {
      p(t('ai.server'));
      button(row(), t('ai.retry'), () => this.actions.retry());
    }
    // Sans IA locale, une clé Claude ou ChatGPT suffit (pas en démo : c'est l'IA de l'hôte ; pas
    // si le serveur ne répond pas : c'est lui qui appelle ces IA).
    if (local) {
      const hosted = row();
      hosted.classList.add('ai-hosted');
      hosted.append(Object.assign(document.createElement('span'), { className: 'hint', textContent: t('ai.hosted') }));
      button(hosted, t('ai.useClaude'), () => this.actions.useHosted('claude'));
      button(hosted, t('ai.useOpenai'), () => this.actions.useHosted('openai'));
    }
    const manual = row();
    manual.classList.add('ai-manual');
    manual.append(Object.assign(document.createElement('span'), { className: 'hint', textContent: t('ai.manual') }));
    button(manual, t('ai.openManual'), () => this.actions.openManual());
  }
}
