import type { DesktopBridge, Theme, UpdateState } from '../../shared/desktop.ts';
import { t } from '../i18n/index.ts';
import { applyIcons, icon } from './icons.ts';

// ---------------------------------------------------------------- thème

const THEME_KEY = 'astra.theme';
export const THEMES: Theme[] = ['dark', 'light', 'system'];
const systemDark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

/** Pont avec l'application de bureau (Electron) ; absent dans un navigateur. */
export const desktop = (globalThis as { astraDesktop?: DesktopBridge }).astraDesktop ?? null;

export function savedTheme(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY) as Theme | null;
    if (v && THEMES.includes(v)) return v;
  } catch { /* stockage indisponible */ }
  return 'dark';
}

/** Thème effectif (`system` suit le réglage du système, et ses changements). */
export const resolveTheme = (theme: Theme, prefersDark: boolean): 'dark' | 'light' => (theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme);

export function applyTheme(theme: Theme) {
  const resolved = resolveTheme(theme, systemDark?.matches ?? true);
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#05070d' : '#eef1f6');
  // Application de bureau : cadre de la fenêtre et boîtes de dialogue assortis.
  desktop?.setTheme(theme).catch(() => {});
}

export function setTheme(theme: Theme) {
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* stockage indisponible */ }
  applyTheme(theme);
}

systemDark?.addEventListener('change', () => savedTheme() === 'system' && applyTheme('system'));

// ---------------------------------------------------------------- menu « Paramètres »

/**
 * Menu « Paramètres » (roue dentée de l'en-tête) : langue et qualité (leurs listes sont dans le
 * HTML), thème, et dans l'application de bureau la version et les mises à jour.
 */
export class SettingsMenu {
  private update: UpdateState = { status: 'unavailable' };
  private version = '';

  constructor(
    private button: HTMLButtonElement,
    private menu: HTMLElement,
    private themeEl: HTMLElement,
    private updatesEl: HTMLElement,
  ) {
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle(menu.hidden === true);
    });
    // Un clic dans le menu (liste, bouton) ne le ferme pas ; ailleurs, si.
    menu.addEventListener('click', (e) => e.stopPropagation());
    applyIcons(menu);
    document.addEventListener('click', () => this.toggle(false));
    document.addEventListener('keydown', (e) => e.key === 'Escape' && !menu.hidden && (this.toggle(false), button.focus()));
    if (desktop) {
      desktop.onUpdate((s) => {
        this.update = s;
        this.renderUpdates();
      });
      Promise.all([desktop.version(), desktop.updateState()]).then(([v, s]) => {
        this.version = v;
        this.update = s;
        this.renderUpdates();
      });
    }
    this.render();
  }

  toggle(open: boolean) {
    this.menu.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
  }

  render() {
    this.renderTheme();
    this.renderUpdates();
  }

  private renderTheme() {
    const current = savedTheme();
    this.themeEl.replaceChildren();
    for (const theme of THEMES) {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: t(`theme.${theme}`) });
      b.dataset.theme = theme;
      b.classList.toggle('active', theme === current);
      b.setAttribute('aria-pressed', String(theme === current));
      b.addEventListener('click', () => {
        setTheme(theme);
        this.renderTheme();
      });
      this.themeEl.append(b);
    }
  }

  /** Mises à jour : seulement dans l'application installée. */
  private renderUpdates() {
    const s = this.update;
    this.updatesEl.hidden = !desktop;
    if (!desktop) return;
    this.updatesEl.replaceChildren();
    const head = Object.assign(document.createElement('div'), { className: 'setting-label', textContent: t('updates.title') });
    head.prepend(icon('update'));
    const version = Object.assign(document.createElement('div'), { className: 'setting-note', textContent: this.version ? t('updates.version', { version: this.version }) : '' });
    const status = Object.assign(document.createElement('p'), { className: 'update-status' });
    status.setAttribute('role', 'status');
    const v = s.version ?? '';
    status.textContent =
      s.status === 'checking' ? t('updates.checking')
      : s.status === 'none' ? t('updates.none')
      : s.status === 'downloading' ? t('updates.downloading', { version: v, percent: String(s.percent ?? 0) })
      : s.status === 'ready' ? t('updates.ready', { version: v })
      : s.status === 'error' ? t('updates.error', { detail: s.error ?? '' })
      : s.status === 'unavailable' ? t('updates.unavailable')
      : '';
    status.classList.toggle('error', s.status === 'error');
    const action =
      s.status === 'ready'
        ? Object.assign(document.createElement('button'), { type: 'button', className: 'primary', textContent: t('updates.install') })
        : Object.assign(document.createElement('button'), {
            type: 'button',
            textContent: t('updates.check'),
            disabled: s.status === 'checking' || s.status === 'downloading' || s.status === 'unavailable',
          });
    action.id = 'update-btn';
    action.addEventListener('click', async () => {
      if (s.status === 'ready') return desktop!.installUpdate();
      this.update = { status: 'checking' };
      this.renderUpdates();
      this.update = await desktop!.checkUpdates();
      this.renderUpdates();
    });
    this.updatesEl.append(head, version, action, status);
  }
}
