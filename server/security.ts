import type express from 'express';

export interface SecurityOptions {
  /**
   * Origines externes que la page a le droit de joindre (requêtes et images). Service en ligne : le
   * projet Supabase (connexion par le client du navigateur, vignettes en liens signés). Aucune ailleurs.
   */
  origins?: string[];
  /** Service en ligne (toujours en HTTPS derrière l'hébergeur) : le navigateur n'essaie plus HTTP. */
  hsts?: boolean;
}

/**
 * Politique de contenu de l'interface : tout vient du serveur lui-même. Pas de script ni de feuille de
 * style en ligne (l'interface compilée n'en a pas), aucune page ne peut nous mettre dans un cadre.
 * - `style-src-attr 'unsafe-inline'` : quelques attributs `style` posés dans le HTML ; ils ne permettent
 *   pas d'exécuter du code.
 * - `img-src data: blob:` : vignettes capturées dans la page, aperçus d'export.
 * - `connect-src` reste à `'self'` (plus Supabase) : une faille d'injection ne pourrait rien envoyer ailleurs.
 */
export function contentSecurityPolicy(origins: string[] = []): string {
  const extra = origins.length ? ` ${origins.join(' ')}` : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' data: blob:${extra}`,
    `connect-src 'self'${extra}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** Origine d'une adresse (`https://xyz.supabase.co/…` → `https://xyz.supabase.co`), rien si elle est invalide. */
export function originOf(url: string): string[] {
  try {
    return [new URL(url).origin];
  } catch {
    return [];
  }
}

/**
 * En-têtes de sécurité de toutes les réponses (pages, fichiers, API), dans tous les modes. À installer
 * avant tout le reste : une réponse d'erreur (corps trop gros, 401) les porte aussi.
 *
 * En développement, la page vient de Vite et pas d'ici : la politique de contenu ne s'y applique pas ;
 * elle se vérifie sur l'interface compilée (`npm run test:app`, et à la main : voir docs/notes/service.md).
 */
export function installSecurity(app: express.Express, options: SecurityOptions = {}) {
  const csp = contentSecurityPolicy(options.origins);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'content-security-policy': csp,
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'same-origin',
      'cross-origin-opener-policy': 'same-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    });
    if (options.hsts) res.set('strict-transport-security', 'max-age=31536000');
    next();
  });
}
