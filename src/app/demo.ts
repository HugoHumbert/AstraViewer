import type { SessionInfo } from '../../shared/registry.ts';
import { api } from '../api.ts';
import { getLocale, onLocaleChange, t } from '../i18n/index.ts';
import { $ } from '../ui/dom.ts';

/**
 * Session : démo sur invitation (`npm run demo`, invité, écran d'accueil) et badge des prompts restants
 * (invité de la démo, ou compte du service en ligne avec ses quotas).
 */
export class DemoSession {
  info: SessionInfo = { demo: false };

  constructor() {
    onLocaleChange(() => this.renderBadge());
  }

  async refresh() {
    try {
      this.info = await api.session();
    } catch {
      // Serveur injoignable : l'encart de l'IA le signale déjà.
    }
    this.renderBadge();
  }

  /** Démo sans invitation valide : rien d'autre ne doit être chargé. */
  get locked() {
    return this.info.demo && !this.info.guest;
  }

  /** Badge de l'invité ou du compte : prompts restants aujourd'hui (détail au survol). */
  private renderBadge() {
    const badge = $('#demo-badge');
    const q = this.info.quota;
    if (q) {
      const left = Math.max(0, q.prompts.limit - q.prompts.used);
      badge.hidden = false;
      badge.textContent = t('quota.badge', { left });
      badge.title = t('quota.badgeTitle', { left, limit: q.prompts.limit, items: q.items.used, maxItems: q.items.limit });
      badge.classList.toggle('empty', left === 0);
      return;
    }
    const g = this.info.guest;
    badge.hidden = !g;
    if (!g) return;
    const left = Math.max(0, g.prompts.limit - g.prompts.used);
    badge.textContent = t('demo.badge', { left });
    badge.title = t('demo.badgeTitle', {
      name: g.name,
      left,
      limit: g.prompts.limit,
      date: new Date(g.expiresAt).toLocaleString(getLocale(), { dateStyle: 'long', timeStyle: 'short' }),
    });
    badge.classList.toggle('empty', left === 0);
  }

  /** Écran d'accueil à la place de l'application, avec le motif du refus (`?invite=expired`…). */
  showGate() {
    const reason = new URLSearchParams(location.search).get('invite');
    const key = reason === 'expired' || reason === 'revoked' || reason === 'unknown' ? reason : 'none';
    $('#demo-gate-text').textContent = t(`demo.gate.${key}`);
    $('#demo-gate').hidden = false;
  }
}
