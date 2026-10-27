import { api, type KeyInfo, type HostedProvider } from '../api.ts';
import { t, type MessageKey } from '../i18n/index.ts';

const PROVIDERS: { id: HostedProvider; label: string; console: string; placeholder: string }[] = [
  { id: 'claude', label: 'Claude (Anthropic)', console: 'https://console.anthropic.com/settings/keys', placeholder: 'sk-ant-…' },
  { id: 'openai', label: 'ChatGPT (OpenAI)', console: 'https://platform.openai.com/api-keys', placeholder: 'sk-…' },
];

/**
 * Boîte « Clés d'IA » : saisie des clés Claude et ChatGPT. La clé part une fois vers le serveur,
 * qui la vérifie et la garde ; on n'en revoit que la fin. `changed` est appelé après chaque
 * enregistrement ou retrait (pour mettre à jour la liste des modèles).
 */
export async function openKeysDialog(changed: () => void) {
  const dialog = document.createElement('dialog');
  dialog.className = 'choose keys';
  dialog.append(
    Object.assign(document.createElement('h3'), { textContent: t('keys.title') }),
    Object.assign(document.createElement('p'), { className: 'hint', textContent: t('keys.intro') }),
  );
  const body = document.createElement('div');
  dialog.append(body);
  const close = Object.assign(document.createElement('button'), { textContent: t('keys.close') });
  close.addEventListener('click', () => dialog.close());
  const actions = Object.assign(document.createElement('div'), { className: 'choose-actions' });
  actions.append(close);
  dialog.append(actions);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();

  const render = (keys: Record<HostedProvider, KeyInfo>) => {
    body.replaceChildren();
    for (const p of PROVIDERS) {
      const info = keys[p.id];
      const card = Object.assign(document.createElement('section'), { className: 'key-card' });
      card.dataset.provider = p.id;
      const head = Object.assign(document.createElement('div'), { className: 'key-head' });
      const state: MessageKey = info.source === 'env' ? 'keys.fromEnv' : info.source === 'app' ? 'keys.saved' : 'keys.none';
      head.append(
        Object.assign(document.createElement('b'), { textContent: p.label }),
        Object.assign(document.createElement('span'), { className: `key-state ${info.source ? 'on' : ''}`, textContent: t(state, { hint: info.hint ?? '' }) }),
      );
      card.append(head);
      const message = Object.assign(document.createElement('p'), { className: 'hint key-message' });
      if (info.source !== 'env') {
        const row = Object.assign(document.createElement('div'), { className: 'key-row' });
        const input = Object.assign(document.createElement('input'), {
          type: 'password',
          placeholder: p.placeholder,
          autocomplete: 'off',
          spellcheck: false,
        });
        input.setAttribute('aria-label', t('keys.inputLabel', { provider: p.label }));
        const save = Object.assign(document.createElement('button'), { className: 'primary', textContent: t('keys.save') });
        const submit = async () => {
          if (!input.value.trim()) return;
          save.disabled = true;
          message.className = 'hint key-message';
          message.textContent = t('keys.checking');
          try {
            await api.saveKey(p.id, input.value.trim());
            changed();
            render(await api.keys());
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
        if (info.source === 'app') {
          const remove = Object.assign(document.createElement('button'), { textContent: t('keys.remove') });
          remove.addEventListener('click', async () => {
            await api.removeKey(p.id);
            changed();
            render(await api.keys());
          });
          row.append(remove);
        }
        card.append(row);
      }
      const link = Object.assign(document.createElement('a'), { href: p.console, target: '_blank', rel: 'noopener', textContent: t('keys.create') });
      card.append(message, link);
      body.append(card);
    }
  };

  try {
    render(await api.keys());
  } catch (e) {
    body.append(Object.assign(document.createElement('p'), { className: 'hint err', textContent: (e as Error).message }));
  }
}
