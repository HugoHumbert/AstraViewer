import { describe, expect, it } from 'vitest';
import { specs } from '../shared/registry.ts';
import { sanitize } from '../shared/spec.ts';
import type { ViewParams } from '../shared/view.ts';
import { DEFAULT_PHOTO, F_STOPS, MAX_COC, cocPixels, focalFromFov, fovFromFocal, photoSettings, whiteBalance } from '../shared/photo.ts';

describe('réglages photo', () => {
  it('focale et champ de vision vertical se correspondent (plein format)', () => {
    // 35° de champ vertical ≈ 38 mm ; 50 mm ≈ 27°.
    expect(focalFromFov(35)).toBeCloseTo(38.06, 1);
    expect(fovFromFocal(50)).toBeCloseTo(26.99, 1);
    for (const mm of [12, 24, 85, 400]) expect(focalFromFov(fovFromFocal(mm))).toBeCloseTo(mm, 6);
  });

  it('valide ce qui a été mémorisé : valeurs par défaut, bornes, ouverture et lamelles usuelles', () => {
    expect(photoSettings(null)).toEqual(DEFAULT_PHOTO);
    expect(photoSettings('n’importe quoi')).toEqual(DEFAULT_PHOTO);
    const s = photoSettings({ focal: 5000, dof: true, aperture: 2.7, focus: 'manual', focusPoint: [2, -1], focusDistance: 0, blades: 6.4, temperature: 99999, vignette: -1, grain: 0.5, bloom: 'x' });
    expect(s).toMatchObject({ focal: 400, dof: true, aperture: 2.8, focus: 'manual', focusPoint: [1, 0], focusDistance: 0.05, blades: 6, temperature: 12000, vignette: 0, grain: 0.5, bloom: DEFAULT_PHOTO.bloom });
    expect(photoSettings({ focal: null }).focal).toBeNull();
    expect(photoSettings({ focus: 'autre' }).focus).toBe('auto');
    expect(F_STOPS).toContain(DEFAULT_PHOTO.aperture);
  });

  it('balance des blancs : neutre à 6500 K, bleutée en dessous, chaude au-dessus, luminance gardée', () => {
    for (const c of whiteBalance(6500)) expect(c).toBeCloseTo(1, 6);
    const cold = whiteBalance(3200);
    expect(cold[2]).toBeGreaterThan(cold[0]);
    const warm = whiteBalance(10000);
    expect(warm[0]).toBeGreaterThan(warm[2]);
    for (const m of [cold, warm]) expect(0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]).toBeCloseTo(1, 6);
  });

  it('cercle de flou : nul au plan de netteté, signé, croissant avec l’ouverture, borné', () => {
    const h = 1000;
    expect(cocPixels(3, 3, 50, 2.8, h)).toBeCloseTo(0, 9);
    // Derrière le plan de netteté : positif ; devant : négatif.
    expect(cocPixels(10, 3, 50, 2.8, h)).toBeGreaterThan(0);
    expect(cocPixels(1.5, 3, 50, 2.8, h)).toBeLessThan(0);
    // Le fond (à l'infini) : flou fini, plus fort à grande ouverture et avec une longue focale.
    const inf = cocPixels(Infinity, 3, 50, 2.8, h);
    expect(inf).toBeGreaterThan(cocPixels(100, 3, 50, 2.8, h));
    expect(cocPixels(Infinity, 3, 50, 1.4, h)).toBeCloseTo(Math.min(2 * inf, MAX_COC * h), 6);
    expect(cocPixels(Infinity, 3, 24, 2.8, h)).toBeLessThan(inf);
    // Mise au point à l'infini : le fond est net.
    expect(cocPixels(Infinity, Infinity, 50, 2.8, h)).toBe(0);
    // Borné à MAX_COC de la hauteur de l'image.
    expect(cocPixels(Infinity, 0.2, 200, 1, h)).toBe(MAX_COC * h);
    expect(cocPixels(0.06, 50, 200, 1, h)).toBe(-MAX_COC * h);
  });

  it('planète par défaut (rayon 1 = 1 m, caméra à 4,2) à f/2,8 : fond flou de quelques pixels', () => {
    // Mise au point sur la face avant (3,2 m), objectif de 38 mm, image de 1000 pixels de haut.
    const px = cocPixels(Infinity, 3.2, focalFromFov(35), 2.8, 1000);
    expect(px).toBeGreaterThan(4);
    expect(px).toBeLessThan(12);
  });
});

describe('réglages photo d’une vue', () => {
  it('absents par défaut, validés par le serveur quand la vue en a', () => {
    const plain = sanitize(specs.view, {}) as unknown as ViewParams;
    expect(plain.scene.photo).toBeUndefined();
    const own = sanitize(specs.view, { scene: { photo: { dof: true, aperture: 0.3, focusPoint: [0.2, 0.7] } } }) as unknown as ViewParams;
    expect(own.scene.photo).toMatchObject({ dof: true, aperture: 1, focusPoint: [0.2, 0.7], temperature: DEFAULT_PHOTO.temperature });
  });
});
