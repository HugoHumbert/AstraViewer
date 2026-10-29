import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { specs } from '../shared/registry.ts';
import { defaults, sanitize } from '../shared/spec.ts';
import type { ViewParams } from '../shared/view.ts';
import { lightDirection, placeOnScreen, projectSphere } from '../src/render/view/layout.ts';

describe('cadrage des vues', () => {
  it.each([
    [0, 0, 0.3, 1, 45],
    [0.6, -0.2, 0.8, 1, 45],
    [-0.9, 0.5, 0.05, 2, 30],
    [0.3, 0.3, 1.5, 1, 70],
  ])('x=%s y=%s taille=%s : l’objet tombe là où on l’a demandé', (x, y, size, radius, fov) => {
    const p = placeOnScreen(x, y, size, radius, fov);
    const s = projectSphere(p, radius, fov);
    expect(s.x).toBeCloseTo(x, 3);
    expect(s.y).toBeCloseTo(y, 3);
    expect(s.size).toBeCloseTo(size, 2);
    expect(p.z).toBeLessThan(0);
  });

  it('un objet plus gros à l’écran est plus proche', () => {
    expect(placeOnScreen(0, 0, 0.8, 1, 45).length()).toBeLessThan(placeOnScreen(0, 0, 0.2, 1, 45).length());
  });

  it('direction de la lumière : de face, de droite, de dos', () => {
    expect(lightDirection(0, 0).toArray().map((v) => +v.toFixed(5))).toEqual([0, 0, 1]);
    expect(lightDirection(90, 0).x).toBeCloseTo(1);
    expect(lightDirection(180, 0).z).toBeCloseTo(-1);
    expect(lightDirection(0, 90).y).toBeCloseTo(1);
  });
});

describe('fiche de vue', () => {
  const spec = specs.view;

  it('valeurs par défaut : skybox par défaut, aucun élément', () => {
    const d = defaults(spec) as unknown as ViewParams;
    expect(d.scene.elements).toEqual([]);
    expect(d.scene.skybox.params).toEqual(defaults(specs.skybox));
    expect(d.camera.fov).toBe(45);
  });

  it('valide chaque élément avec la spécification de son type, borne le placement', () => {
    const v = sanitize(spec, {
      scene: {
        elements: [
          { type: 'planet', name: 'Tata', params: { terrain: { size: 99 } }, x: 5, y: 0.2, size: 0.6 },
          { type: 'vaisseau', params: {} },
          { type: 'star', params: {}, x: -0.5, y: 0.5, size: 0.1 },
        ],
        lightFrom: 1,
      },
    }) as unknown as ViewParams;
    expect(v.scene.elements.map((e) => e.type)).toEqual(['planet', 'star']);
    expect((v.scene.elements[0].params.terrain as Record<string, number>).size).toBe(4);
    expect(v.scene.elements[0].x).toBe(1.6);
    expect(v.scene.lightFrom).toBe(1);
  });

  it('la lumière ne peut venir que d’une étoile, et un seul trou noir est gardé', () => {
    const v = sanitize(spec, {
      scene: { elements: [{ type: 'planet' }, { type: 'blackhole' }, { type: 'blackhole' }], lightFrom: 0 },
    }) as unknown as ViewParams;
    expect(v.scene.lightFrom).toBe(-1);
    expect(v.scene.elements.filter((e) => e.type === 'blackhole')).toHaveLength(1);
  });

  it('une vue enregistrée se relit à l’identique', () => {
    const v = sanitize(spec, { scene: { elements: [{ type: 'planet', name: 'A', x: 0.5, y: 0, size: 0.4 }] } });
    expect(sanitize(spec, JSON.parse(JSON.stringify(v)))).toEqual(v);
  });

  it('le placement est sur la droite de l’image pour x > 0', () => {
    const p = placeOnScreen(0.7, 0, 0.5, 1, 45);
    expect(p.x).toBeGreaterThan(0);
    expect(new THREE.Vector3(0, 0, -1).angleTo(p)).toBeGreaterThan(0.2);
  });
});

import { matchCurrent, preferCurrent } from '../server/compose.ts';

describe('modification d’une vue : réutilisation des objets', () => {
  const current = [
    { type: 'planet', name: 'géante gazeuse violette avec des anneaux' },
    { type: 'planet', name: 'petite lune grise' },
    { type: 'star', name: 'étoile orange au loin' },
  ];
  const p = (type: string, label: string, keep = -1, libraryId = '') => ({ type, label, keep, libraryId });

  it('retrouve chaque objet par son type et son nom, même si l’IA ne l’a pas indiqué', () => {
    expect(matchCurrent([p('planet', 'Géante violette'), p('planet', 'Lune grise'), p('star', 'Étoile orange')], current)).toEqual([0, 1, 2]);
  });

  it('respecte les choix explicites et la bibliothèque, crée ce qui est nouveau', () => {
    expect(matchCurrent([p('planet', 'Lune', 1), p('planet', 'Planète océan', -1, 'ocean-1'), p('planet', 'Planète de lave')], current)).toEqual([1, -1, -1]);
  });

  it('un seul objet de ce type de part et d’autre : c’est le même, même renommé', () => {
    expect(matchCurrent([p('star', 'Soleil rouge')], current)).toEqual([2]);
  });

  it('« une planète » demande une nouvelle planète ; « la planète » reprend celle de la vue', () => {
    const one = [{ type: 'planet', name: 'Terre bleue' }];
    expect(matchCurrent([p('planet', 'Planète rouge')], one, 'une planète rouge derrière un trou noir')).toEqual([-1]);
    expect(matchCurrent([p('planet', 'Planète rouge')], one, 'a big red planet')).toEqual([-1]);
    expect(matchCurrent([p('planet', 'Planète rouge')], one, 'la planète doit être derrière le trou noir')).toEqual([0]);
  });

  it('ne réutilise pas deux fois le même objet', () => {
    expect(matchCurrent([p('planet', 'Lune grise'), p('planet', 'Autre lune grise')], current)).toEqual([1, -1]);
  });
});

import { asksNew, defaultLightSide, enforceBehind, namesItem } from '../server/compose.ts';

describe('demandes de nouvel objet et profondeur', () => {
  it('article indéfini ou « nouveau » devant le nom du type', () => {
    expect(asksNew('une grosse planète rouge', 'planet')).toBe(true);
    expect(asksNew('ajoute un trou noir', 'blackhole')).toBe(true);
    expect(asksNew('another small moon', 'planet')).toBe(true);
    expect(asksNew('la planète à gauche', 'planet')).toBe(false);
    expect(asksNew('une planète rouge', 'star')).toBe(false);
    expect(asksNew('sur un fond presque sans étoile', 'skybox')).toBe(true);
    expect(asksNew('garde le fond', 'skybox')).toBe(false);
  });

  it('une demande nomme un objet par ses mots entiers', () => {
    expect(namesItem('la planète "Terre bleue" au centre', 'Terre bleue')).toBe(true);
    expect(namesItem('ajoute des anneaux à A', 'A')).toBe(true);
    expect(namesItem('une planète rouge avec un disque', 'A')).toBe(false);
    expect(namesItem('une planète rouge', 'Terre bleue')).toBe(false);
  });

  it('« A derrière B » : A plus petit que B et en partie caché par lui', () => {
    const els = [{ x: -0.2, y: 0.1, size: 0.4 }, { x: 0.8, y: -0.6, size: 0.5 }];
    enforceBehind(els, [-1, 0]);
    expect(els[1].size).toBeCloseTo(0.24);
    expect(Math.hypot((els[1].x - els[0].x) * 16 / 9, els[1].y - els[0].y)).toBeCloseTo(0.24);
    expect(els[0]).toEqual({ x: -0.2, y: 0.1, size: 0.4 }); // B ne bouge pas
    // Déjà derrière et assez près : seulement la taille si besoin.
    const near = [{ x: 0, y: 0, size: 0.5 }, { x: 0.05, y: 0, size: 0.1 }];
    enforceBehind(near, [-1, 0]);
    expect(near[1]).toEqual({ x: 0.05, y: 0, size: 0.1 });
  });
});

describe('côté de la lumière par défaut', () => {
  it('objet principal à droite : lumière depuis la gauche, et inversement', () => {
    expect(defaultLightSide('une planète à droite', 45, { x: 0.7 })).toBe(-45);
    expect(defaultLightSide('une planète à gauche', -60, { x: -0.6 })).toBe(60);
  });
  it('une demande qui parle de lumière est respectée', () => {
    expect(defaultLightSide('éclairée par la droite', 80, { x: 0.7 })).toBe(80);
    expect(defaultLightSide('backlit planet', 180, { x: 0.7 })).toBe(180);
  });
  it('objet centré : rien n’est changé', () => {
    expect(defaultLightSide('une planète', 50, { x: 0 })).toBe(50);
  });
});

describe('modification d’une vue : remplacement', () => {
  it('une demande de remplacement ne reprend pas d’office l’unique élément du type', () => {
    const current = [{ type: 'planet', name: 'Terra' }];
    const proposed = [{ type: 'planet', label: 'Géante gazeuse', keep: -1, libraryId: '' }];
    expect(matchCurrent(proposed, current, 'remplace la planète par une géante gazeuse')).toEqual([-1]);
    expect(matchCurrent(proposed, current, 'agrandis la planète')).toEqual([0]);
  });

  const p = (type: string, label: string, keep = -1, libraryId = '') => ({ type, label, keep, libraryId });

  it('nom court identique : « A » retrouve la planète A', () => {
    expect(matchCurrent([p('planet', 'A'), p('planet', 'B')], [{ type: 'planet', name: 'B' }, { type: 'planet', name: 'A' }])).toEqual([1, 0]);
  });

  it('un élément désigné par son nom n’est pas remplacé par un objet de la bibliothèque', () => {
    const current = [{ type: 'planet', name: 'A' }];
    const catalog = { planet: [{ id: 'abyssea', name: 'Abyssea Profunda' }] };
    expect(preferCurrent([p('planet', 'A', -1, 'abyssea')], current, catalog)[0].libraryId).toBe('');
    expect(preferCurrent([p('planet', 'A', 0, 'abyssea')], current, catalog)[0].libraryId).toBe('');
    // L'objet de bibliothèque est bien celui demandé : on le garde.
    expect(preferCurrent([p('planet', 'Abyssea Profunda', -1, 'abyssea')], current, catalog)[0].libraryId).toBe('abyssea');
  });
});

import { physicalRadiusKm, rescaledSize } from '../shared/view.ts';

describe('taille à l’écran et rayon réel', () => {
  it('un rayon doublé double la taille à l’écran (distance gardée), dans les bornes', () => {
    expect(rescaledSize('planet', { radiusKm: 6371 }, { radiusKm: 12742 }, 0.4)).toBeCloseTo(0.8);
    expect(rescaledSize('star', { radiusSolar: 1 }, { radiusSolar: 0.5 }, 0.1)).toBeCloseTo(0.05);
    expect(rescaledSize('galaxy', { diameterKly: 100 }, { diameterKly: 200 }, 0.3)).toBeCloseTo(0.6);
    expect(rescaledSize('planet', { radiusKm: 1000 }, { radiusKm: 100000 }, 0.5)).toBe(3); // plafond
  });

  it('trou noir : le disque compte (rayon extérieur × masse) ; astéroïdes et fiches incomplètes : inchangé', () => {
    const bh = (m: number, outer: number) => ({ massLog10: m, disk: { outer } });
    expect(rescaledSize('blackhole', bh(1, 14), bh(2, 14), 0.1)).toBeCloseTo(1);
    expect(rescaledSize('blackhole', bh(1, 14), bh(1, 28), 0.1)).toBeCloseTo(0.2);
    expect(physicalRadiusKm('asteroids', {})).toBeNull();
    expect(rescaledSize('asteroids', {}, {}, 0.3)).toBe(0.3);
    expect(rescaledSize('planet', {}, { radiusKm: 5000 }, 0.3)).toBe(0.3);
  });
});

import { addElement, freePlacement, removeElement, VIEW_LIMITS, type ViewScene } from '../shared/view.ts';
import { NO_LINK } from '../shared/link.ts';

describe('ajout et retrait d’objets à la main', () => {
  const scene = (): ViewScene => ({ skybox: { name: 'Fond', params: {}, ...NO_LINK }, elements: [], lightFrom: -1 });
  const el = (type: 'planet' | 'star' | 'asteroids', name: string) => ({ type, name, params: {}, ...NO_LINK });

  it('place le premier au centre, les suivants sans recouvrement', () => {
    const s = scene();
    addElement(s, el('planet', 'A'));
    expect(s.elements[0]).toMatchObject({ x: 0, y: 0, size: 0.35 });
    addElement(s, el('planet', 'B'));
    addElement(s, el('star', 'C'));
    const [a, b, c] = s.elements;
    for (const [p, q] of [[a, b], [a, c], [b, c]]) expect(Math.hypot((p.x - q.x) * 16 / 9, p.y - q.y)).toBeGreaterThanOrEqual(p.size + q.size - 1e-9);
  });

  it('vue encombrée : la place la moins occupée', () => {
    const p = freePlacement('planet', [{ type: 'planet', x: 0, y: 0, size: 3 }]);
    expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });

  it('un seul champ d’astéroïdes, et pas au-delà du nombre maximal d’objets', () => {
    const s = scene();
    addElement(s, el('asteroids', 'R1'));
    expect(addElement(s, el('asteroids', 'R2'))).toBe(0);
    expect(s.elements.map((e) => e.name)).toEqual(['R2']);
    for (let i = 1; i < VIEW_LIMITS.elements; i++) addElement(s, el('planet', `P${i}`));
    expect(addElement(s, el('planet', 'trop'))).toBe(-1);
  });

  it('retirer un objet garde l’étoile qui éclaire', () => {
    const s = scene();
    addElement(s, el('planet', 'A'));
    addElement(s, el('star', 'Soleil'));
    s.lightFrom = 1;
    removeElement(s, 0);
    expect(s.lightFrom).toBe(0);
    removeElement(s, 0);
    expect(s.lightFrom).toBe(-1);
  });
});
