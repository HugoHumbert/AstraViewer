import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// Mentions légales et confidentialité (public/legal/) du site statique (GitHub Pages, sans serveur ni
// compte) : les deux langues disent la même chose. Celles du service en ligne (Scaleway, Supabase,
// Resend) sont dans l'historique, à reprendre si le service revient (voir docs/notes/service.md).
const page = (lang: string) => readFileSync(new URL(`../public/legal/${lang}.html`, import.meta.url), 'utf8');

describe('mentions légales et confidentialité', () => {
  for (const lang of ['fr', 'en']) {
    it(`page ${lang} : éditeur, contact, hébergeur et tiers à qui partent des données`, () => {
      const html = page(lang);
      expect(html).toContain(`<html lang="${lang}">`);
      for (const word of ['Hugo Humbert', 'admin@astraviewer.com', 'GitHub, Inc.', 'Anthropic', 'OpenAI', 'Ollama', 'Cloudflare', 'cnil.fr']) {
        expect(html, word).toContain(word);
      }
      // Pas d'adresse postale de l'éditeur (choix d'Hugo) : la seule adresse est celle de l'hébergeur.
      expect(html.match(/\d{5}/g)).toEqual(['94107']);
      // Adresses relatives : le site peut être servi dans un sous-dossier (GitHub Pages).
      expect(html).not.toMatch(/(href|src)="\//);
    });
  }

  it('mêmes rubriques dans les deux langues', () => {
    const count = (html: string, tag: string) => html.split(`<${tag}`).length - 1;
    for (const tag of ['h2', 'h3', 'li']) expect(count(page('en'), tag), tag).toBe(count(page('fr'), tag));
  });
});
