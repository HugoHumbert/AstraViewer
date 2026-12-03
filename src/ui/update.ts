import { t } from '../i18n/index.ts';

/** Identifiant de cette compilation (« dev » si le serveur de développement n'a pas relu `vite.config.ts`). */
export const BUILD = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev';

/** Fréquence de la vérification quand l'onglet reste affiché. */
const CHECK_MS = 10 * 60_000;

/**
 * Nouvelle version en ligne : l'interface compare son identifiant de compilation à celui de
 * `version.json` (jamais gardé en cache), au retour sur l'onglet et toutes les 10 minutes. Si elle a
 * changé, un bandeau propose de recharger ; jamais de rechargement forcé (une création en cours serait
 * perdue, l'avertissement habituel des modifications non enregistrées s'applique). Rien en développement
 * (pas de `version.json`).
 */
export function watchForUpdates(banner: HTMLElement) {
  let shown = false;
  const check = async () => {
    if (shown || document.hidden) return;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
      if (!res.ok) return;
      const { build } = (await res.json()) as { build?: string };
      if (build && build !== BUILD) show(banner, () => (shown = true));
    } catch {
      // Hors ligne, ou pas de version.json : rien à signaler.
    }
  };
  document.addEventListener('visibilitychange', check);
  setInterval(check, CHECK_MS);
  return check;
}

function show(banner: HTMLElement, done: () => void) {
  done();
  const text = Object.assign(document.createElement('span'), { textContent: t('newVersion.available') });
  const reload = Object.assign(document.createElement('button'), { type: 'button', className: 'primary small', textContent: t('newVersion.reload') });
  reload.addEventListener('click', () => location.reload());
  const close = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '×', title: t('newVersion.later') });
  close.setAttribute('aria-label', t('newVersion.later'));
  close.addEventListener('click', () => (banner.hidden = true));
  banner.replaceChildren(text, reload, close);
  banner.hidden = false;
}
