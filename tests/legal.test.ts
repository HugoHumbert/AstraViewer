import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// Mentions légales et confidentialité (public/legal/) : les deux langues disent la même chose.
const page = (lang: string) => readFileSync(new URL(`../public/legal/${lang}.html`, import.meta.url), 'utf8');

describe('mentions légales et confidentialité', () => {
  for (const lang of ['fr', 'en']) {
    it(`page ${lang} : éditeur, contact, hébergeur et tous les prestataires`, () => {
      const html = page(lang);
      expect(html).toContain(`<html lang="${lang}">`);
      for (const word of ['Hugo Humbert', 'admin@astraviewer.com', 'Scaleway SAS', 'Supabase', 'Resend', 'Anthropic', 'Cloudflare', 'cnil.fr']) {
        expect(html, word).toContain(word);
      }
      // Pas d'adresse postale de l'éditeur (choix d'Hugo) : la seule adresse est celle de l'hébergeur.
      expect(html.match(/75\d{3}/g)).toHaveLength(1);
    });
  }

  it('mêmes rubriques dans les deux langues', () => {
    const count = (html: string, tag: string) => html.split(`<${tag}`).length - 1;
    for (const tag of ['h2', 'h3', 'li']) expect(count(page('en'), tag), tag).toBe(count(page('fr'), tag));
  });
});
