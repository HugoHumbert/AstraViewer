import type { SupabaseClient } from '@supabase/supabase-js';
import type { SessionInfo } from '../../shared/registry.ts';
import { api, useAccount } from '../api.ts';
import { getLocale, onLocaleChange, t } from '../i18n/index.ts';
import { icon } from '../ui/icons.ts';
import { $, toast } from '../ui/dom.ts';
import { choose } from '../ui/dialog.ts';

/** Délai imposé par Supabase entre deux envois de code à la même adresse. */
const RESEND_SECONDS = 60;

/**
 * Compte du service en ligne. Connexion par un code à 6 chiffres reçu par e-mail (pas de lien : sur
 * Android, un lien s'ouvre souvent dans un autre navigateur que celui où l'on se connecte). Compte
 * obligatoire avant tout (choix d'Hugo : on ne fait pas créer quelque chose pour réclamer un compte
 * ensuite). La session est gardée par la bibliothèque de Supabase, son jeton accompagne chaque requête.
 */
/**
 * Mentions légales et confidentialité (`public/legal/`), dans la langue de l'interface (anglais sinon).
 * Adresse relative : la version statique peut être servie dans un sous-dossier (GitHub Pages).
 */
const legalUrl = () => `legal/${getLocale() === 'fr' ? 'fr' : 'en'}.html`;
export function legalLinks() {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a.legal-link')) a.href = legalUrl();
}

export class Account {
  private client: SupabaseClient | null = null;
  private email: string | null = null;
  private signedIn = false;
  private pending = '';
  private resendTimer = 0;

  /** Rien à faire hors du service en ligne : la bibliothèque de Supabase n'est même pas chargée. */
  /** Message affiché sur l'écran de connexion à son ouverture (adresse retirée de la bêta). */
  private notice = '';

  async start(config: NonNullable<SessionInfo['accounts']>, setting: HTMLElement) {
    const { createClient } = await import('@supabase/supabase-js');
    this.client = createClient(config.url, config.publishableKey, {
      auth: { storageKey: 'astra.auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    const { data } = await this.client.auth.getSession();
    this.signedIn = !!data.session;
    this.email = data.session?.user.email ?? null;
    this.locale = data.session?.user.user_metadata?.locale;
    // Session perdue (déconnexion, ailleurs aussi, ou jeton refusé par le serveur) : retour à l'écran de connexion.
    // Jeton refusé : on l'oublie avant de recharger, sinon la page le renvoyait et se rechargeait sans fin.
    let leaving = false;
    useAccount(
      async () => (await this.client!.auth.getSession()).data.session?.access_token ?? null,
      async (reason) => {
        if (leaving) return;
        // Retiré de la liste de la bêta en cours de session : la session, relue, dira pourquoi.
        if (reason === 'notInvited') return location.reload();
        leaving = true;
        await this.client!.auth.signOut({ scope: 'local' }).catch(() => undefined);
        location.reload();
      },
    );
    this.client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && this.signedIn) location.reload();
    });
    this.renderSetting(setting);
    this.syncLocale();
    legalLinks();
    onLocaleChange(() => {
      this.renderSetting(setting);
      this.syncLocale();
      legalLinks();
    });
  }

  private locale: unknown;

  /**
   * Bêta sur invitation : le compte connecté n'a pas (ou plus) accès. Session oubliée sur cet appareil,
   * écran de connexion avec le motif.
   */
  async refuse() {
    if (!this.signedIn) return;
    // Avant l'oubli de la session : sinon `SIGNED_OUT` rechargeait la page, et le motif était perdu.
    this.signedIn = false;
    this.email = null;
    await this.client!.auth.signOut({ scope: 'local' }).catch(() => undefined);
    this.notice = t('account.error.notInvited');
  }

  /**
   * Langue de l'interface gardée dans le compte (`user_metadata.locale`) : les e-mails du code sont
   * écrits dans la dernière langue utilisée. Sans elle (compte créé ailleurs), ils partent en anglais.
   */
  private async syncLocale() {
    const locale = getLocale();
    if (!this.signedIn || this.locale === locale) return;
    const { error } = await this.client!.auth.updateUser({ data: { locale } });
    if (!error) this.locale = locale;
  }

  /** Service en ligne sans session : rien d'autre ne doit être chargé. */
  get locked() {
    return !!this.client && !this.signedIn;
  }

  /** Compte dans le menu Paramètres : adresse, déconnexion et suppression du compte. */
  private renderSetting(el: HTMLElement) {
    el.hidden = !this.signedIn;
    if (!this.signedIn) return;
    const head = Object.assign(document.createElement('div'), { className: 'setting-label', textContent: t('account.setting') });
    head.prepend(icon('account'));
    const email = Object.assign(document.createElement('div'), { className: 'account-email', textContent: this.email ?? '' });
    const out = Object.assign(document.createElement('button'), { type: 'button', id: 'sign-out', textContent: t('account.signOut') });
    out.addEventListener('click', async () => {
      out.disabled = true;
      await this.client!.auth.signOut();
      location.reload();
    });
    const del = Object.assign(document.createElement('button'), { type: 'button', id: 'delete-account', className: 'small danger', textContent: t('account.delete') });
    del.addEventListener('click', () => this.deleteAccount(del));
    const legal = Object.assign(document.createElement('a'), { className: 'legal-link', target: '_blank', rel: 'noopener', textContent: t('account.legal') });
    el.replaceChildren(head, email, out, del, legal);
  }

  /** Suppression du compte (RGPD), après confirmation : créations, vignettes et compte, puis retour à la connexion. */
  private async deleteAccount(button: HTMLButtonElement) {
    const ok = await choose(t('account.deleteConfirm'), [
      { value: 'delete', label: t('account.deleteOk') },
      { value: 'cancel', label: t('account.deleteCancel'), primary: true },
    ]);
    if (ok !== 'delete') return;
    button.disabled = true;
    try {
      await api.deleteAccount();
    } catch (e) {
      button.disabled = false;
      toast(t('account.deleteFailed', { detail: (e as Error).message }), true);
      return;
    }
    await this.client!.auth.signOut({ scope: 'local' }).catch(() => undefined);
    location.reload();
  }

  /** Écran de connexion à la place de l'application : adresse, puis code. */
  showGate() {
    const gate = $('#sign-in');
    const emailForm = $<HTMLFormElement>('#sign-in-email');
    const codeForm = $<HTMLFormElement>('#sign-in-code');
    const address = $<HTMLInputElement>('#sign-in-address');
    const code = $<HTMLInputElement>('#sign-in-token');
    const resend = $<HTMLButtonElement>('#sign-in-resend');
    const error = $('#sign-in-error');
    const fail = (text: string) => {
      error.textContent = text;
      error.hidden = !text;
    };
    const step = (which: 'email' | 'code') => {
      emailForm.hidden = which !== 'email';
      codeForm.hidden = which !== 'code';
      (which === 'email' ? address : code).focus();
    };

    const send = async (button: HTMLButtonElement) => {
      fail('');
      button.disabled = true;
      // Langue de l'interface gardée avec un nouveau compte : l'e-mail du code est écrit dans cette langue
      // (`.Data.locale` dans les modèles de Supabase, `supabase/templates/code.html`), sinon en anglais.
      const { error: e } = await this.client!.auth.signInWithOtp({ email: this.pending, options: { shouldCreateUser: true, data: { locale: getLocale() } } });
      button.disabled = false;
      if (e) {
        // Adresse hors de la liste de la bêta : refusée par Supabase avant tout envoi (`hook_beta_invite`),
        // qui note la demande (table `beta_requests`).
        const text = e.message.includes('notInvited') ? t('account.error.requested') : e.status === 429 ? t('account.error.tooMany') : t('account.error.send', { detail: e.message });
        return fail(text), false;
      }
      $('#sign-in-sent').textContent = t('account.sent', { email: this.pending });
      this.cooldown(resend);
      return true;
    };

    emailForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      this.pending = address.value.trim();
      if (await send(emailForm.querySelector('button')!)) {
        code.value = '';
        step('code');
      }
    });
    codeForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      fail('');
      const button = codeForm.querySelector<HTMLButtonElement>('button.primary')!;
      button.disabled = true;
      const { error: e } = await this.client!.auth.verifyOtp({ email: this.pending, token: code.value.replace(/\s/g, ''), type: 'email' });
      if (e) {
        button.disabled = false;
        return fail(e.status === 429 ? t('account.error.tooMany') : t('account.error.code'));
      }
      location.reload();
    });
    resend.addEventListener('click', () => send(resend));
    $('#sign-in-change').addEventListener('click', () => {
      fail('');
      step('email');
    });
    gate.hidden = false;
    step('email');
    fail(this.notice);
  }

  /** « Renvoyer le code » attend le délai de Supabase, compte à rebours affiché. */
  private cooldown(button: HTMLButtonElement) {
    clearInterval(this.resendTimer);
    let left = RESEND_SECONDS;
    const render = () => {
      button.disabled = left > 0;
      button.textContent = left > 0 ? t('account.resendIn', { seconds: left }) : t('account.resend');
    };
    render();
    this.resendTimer = window.setInterval(() => {
      left--;
      render();
      if (left <= 0) clearInterval(this.resendTimer);
    }, 1000);
  }
}
