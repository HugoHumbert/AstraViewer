import { api, type HostedProvider, type KeyInfo } from '../api.ts';
import { t, type MessageKey } from '../i18n/index.ts';

/** Source de l'IA : locale (Ollama) ou hébergée (Claude, ChatGPT), une seule à la fois. */
export type AiSourceId = 'ollama' | HostedProvider;

export const AI_SOURCES: { id: AiSourceId; label: MessageKey }[] = [
  { id: 'ollama', label: 'ai.source.local' },
  { id: 'claude', label: 'ai.source.claude' },
  { id: 'openai', label: 'ai.source.openai' },
];

const HOSTED: Record<HostedProvider, { company: string; console: string; placeholder: string }> = {
  claude: { company: 'Anthropic', console: 'https://console.anthropic.com/settings/keys', placeholder: 'sk-ant-…' },
  openai: { company: 'OpenAI', console: 'https://platform.openai.com/api-keys', placeholder: 'sk-…' },
};

export const companyOf = (p: HostedProvider) => HOSTED[p].company;

/** Onglets Local / Claude / ChatGPT. */
export function renderSourceTabs(el: HTMLElement, current: AiSourceId, pick: (id: AiSourceId) => void) {
  el.replaceChildren();
  for (const s of AI_SOURCES) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: t(s.label) });
    b.dataset.source = s.id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(s.id === current));
    b.classList.toggle('active', s.id === current);
    b.addEventListener('click', () => s.id !== current && pick(s.id));
    el.append(b);
  }
}

/**
 * Clé d'une IA hébergée : son état (« enregistrée …WXYZ », fixée dans .env) avec « Changer »,
 * ou le champ de saisie. La clé part une fois vers le serveur, qui la vérifie et la garde ;
 * on n'en revoit que la fin (version statique : gardée dans le navigateur). `saved` est appelé après un enregistrement ou un retrait.
 */
export function renderKeyForm(el: HTMLElement, provider: HostedProvider, info: KeyInfo | undefined, saved: () => Promise<void>, editing = false) {
  el.replaceChildren();
  el.dataset.provider = provider;
  const { company, console: link, placeholder } = HOSTED[provider];
  const rerender = (edit: boolean) => renderKeyForm(el, provider, info, saved, edit);

  const head = Object.assign(document.createElement('div'), { className: 'key-head' });
  head.append(Object.assign(document.createElement('span'), { textContent: t('keys.label') }));
  el.append(head);

  if (info?.source && !editing) {
    const state = Object.assign(document.createElement('span'), {
      className: 'key-state on',
      textContent: t(info.source === 'env' ? 'keys.fromEnv' : 'keys.saved', { hint: info.hint ?? '' }),
    });
    head.append(state);
    if (info.source === 'app') {
      const change = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: t('keys.change') });
      change.addEventListener('click', () => rerender(true));
      head.append(change);
    }
    return;
  }

  const row = Object.assign(document.createElement('div'), { className: 'key-row' });
  const input = Object.assign(document.createElement('input'), { type: 'password', placeholder, autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', t('keys.inputLabel', { provider: company }));
  const save = Object.assign(document.createElement('button'), { type: 'button', className: 'primary', textContent: t('keys.save') });
  const message = Object.assign(document.createElement('p'), { className: 'hint key-message' });
  const submit = async () => {
    if (!input.value.trim()) return;
    save.disabled = true;
    message.className = 'hint key-message';
    message.textContent = t('keys.checking');
    try {
      await api.saveKey(provider, input.value.trim());
      await saved();
    } catch (e) {
      message.className = 'hint key-message err';
      message.textContent = (e as Error).message;
      save.disabled = false;
    }
  };
  save.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
  row.append(input, save);
  if (info?.source === 'app') {
    const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: t('keys.remove') });
    remove.addEventListener('click', async () => {
      await api.removeKey(provider);
      await saved();
    });
    const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: t('keys.cancel') });
    cancel.addEventListener('click', () => rerender(false));
    row.append(remove, cancel);
  }
  el.append(row, message);
  el.append(
    Object.assign(document.createElement('p'), { className: 'hint', textContent: t(__STATIC__ ? 'keys.introStatic' : 'keys.intro', { company }) }),
    Object.assign(document.createElement('a'), { href: link, target: '_blank', rel: 'noopener', className: 'key-link', textContent: t('keys.create', { company }) }),
  );
  if (editing) input.focus();
}
