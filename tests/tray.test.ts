import { describe, expect, it } from 'vitest';
import { psQuote, trayScript } from '../server/tray.ts';
import { fr } from '../src/i18n/fr.ts';
import { en } from '../src/i18n/en.ts';

describe('icône de notification', () => {
  it('échappe les apostrophes droites et typographiques pour PowerShell', () => {
    expect(psQuote("l'icône")).toBe("'l''icône'");
    // « l’icône » : PowerShell prend ’ pour une fin de chaîne (bogue vu au premier essai).
    expect(psQuote('l’icône')).toBe("'l’’icône'");
    expect(psQuote('‘a’')).toBe("'‘‘a’’'");
  });

  it('script avec les textes de chaque langue, sans chaîne ouverte', () => {
    const texts = Object.fromEntries(Object.entries({ fr, en }).map(([l, t]) => [l, { open: t['tray.open'], quit: t['tray.quit'], running: t['tray.running'] }]));
    const script = trayScript('C:\\x\\icon.ico', texts, 1234);
    for (const t of [fr, en]) expect(script).toContain(t['tray.running'].replace(/’/g, '’’'));
    // Langue d'affichage de Windows, anglais à défaut.
    expect(script).toContain('CurrentUICulture.TwoLetterISOLanguageName');
    expect(script).toContain("$texts['en']");
    expect(script).toContain('Get-Process -Id 1234');
    // Chaque ligne a un nombre pair de délimiteurs d'apostrophe.
    for (const line of script.split('\n')) expect((line.match(/['\u2018\u2019\u201a\u201b]/g) ?? []).length % 2).toBe(0);
  });
});
