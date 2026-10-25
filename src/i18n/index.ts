// Traduction de l'interface. Le français est la langue source ; pour ajouter une langue,
// créer `xx.ts` (textes, toutes les clés de fr.ts) et `spec.xx.ts` (libellés des paramètres),
// puis l'inscrire dans `locales`. Les tests vérifient qu'il ne manque rien.
import { fr, type MessageKey } from './fr.ts';
import { en } from './en.ts';
import { specEn } from './spec.en.ts';

export interface LocaleDef {
  /** Nom de la langue dans cette langue (pour le sélecteur). */
  name: string;
  messages: Record<MessageKey, string>;
  /** Libellés des paramètres ; absent pour la langue source (les specs sont en français). */
  spec: Record<string, string> | null;
}

export const locales = {
  fr: { name: 'Français', messages: fr, spec: null },
  en: { name: 'English', messages: en, spec: specEn },
} satisfies Record<string, LocaleDef>;

export type Locale = keyof typeof locales;
export type { MessageKey };

const STORAGE_KEY = 'astra.locale';
const listeners: (() => void)[] = [];
let current: Locale = 'fr';

const isLocale = (l: string | null | undefined): l is Locale => !!l && l in locales;

/** Langue choisie auparavant, sinon celle du système, sinon l'anglais. */
export function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch { /* stockage indisponible */ }
  const system = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  for (const tag of system) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'en';
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale, persist = true) {
  current = locale;
  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, locale); } catch { /* stockage indisponible */ }
  }
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  for (const fn of listeners) fn();
}

export function onLocaleChange(fn: () => void) {
  listeners.push(fn);
}

/** Texte traduit ; `{nom}` est remplacé par `vars.nom`. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  let s = locales[current].messages[key] ?? fr[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Libellé d'un paramètre, d'un groupe ou d'un choix ; `fallback` est le libellé français de la spec. */
export function specLabel(path: string, fallback: string): string {
  return locales[current].spec?.[path] ?? fallback;
}
