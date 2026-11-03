import type { Viewer } from '../render/viewer.ts';
import { BLADES, DEFAULT_PHOTO, F_STOPS, FOCAL_RANGE, FOCUS_RANGE, photoSettings, type PhotoSettings } from '../../shared/photo.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { applyIcons } from './icons.ts';
import { storage } from './dom.ts';

const KEY = 'astra.photo';

/** Accès aux réglages photo de la vue affichée (absents : elle suit les réglages communs). */
export interface ViewPhoto {
  get(): PhotoSettings | undefined;
  set(s: PhotoSettings | undefined): void;
}

/** Curseur sur une échelle logarithmique (focale, distance) : position 0 à 1000. */
const toLog = (v: number, r: { min: number; max: number }) => Math.round((1000 * Math.log(v / r.min)) / Math.log(r.max / r.min));
const fromLog = (x: number, r: { min: number; max: number }) => r.min * (r.max / r.min) ** (x / 1000);

const format = (v: number, digits = 1) => v.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: digits });

/**
 * Panneau « Photo » (en bas à gauche de la vue, à côté de « Lumière ») : objectif (focale, profondeur de
 * champ, mise au point, diaphragme) et rendu (balance des blancs, vignetage, aberration, grain, halo).
 * Réglages mémorisés, communs à tous les onglets, ou propres à une vue (case « Propres à cette vue »,
 * enregistrés avec elle dans `scene.photo`) ; la focale n'est pas proposée dans une vue (son cadrage a son
 * propre champ de vision). Mise au point automatique : point visé choisi d'un clic dans l'image, ou en faisant
 * glisser son repère.
 */
export class PhotoPanel {
  /** Réglages communs (mémorisés dans le navigateur). */
  private shared: PhotoSettings;
  /** Réglages propres à la vue affichée, sinon null. */
  private own: PhotoSettings | null = null;
  private hooks: ViewPhoto | null = null;
  private picking = false;
  private view = false;
  private body = document.createElement('div');
  private summary = document.createElement('summary');
  private mark = document.createElement('div');
  private hint = document.createElement('div');

  constructor(
    readonly el: HTMLDetailsElement,
    private viewer: Viewer,
    private viewport: HTMLElement,
  ) {
    let saved: unknown = null;
    try {
      saved = JSON.parse(storage.get(KEY) ?? 'null');
    } catch { /* réglages par défaut */ }
    this.shared = photoSettings(saved);
    viewer.setPhoto(structuredClone(this.settings));
    el.append(this.summary, this.body);
    el.addEventListener('toggle', () => this.updateMark());
    this.mark.className = 'focus-mark';
    this.mark.hidden = true;
    this.hint.className = 'focus-hint';
    this.hint.hidden = true;
    viewport.parentElement!.append(this.mark, this.hint);
    viewer.onLensChange(() => {
      this.settings.focal = viewer.photo.focal;
      this.render();
    });
    this.listenPick();
    this.listenDrag();
    this.render();
  }

  /** Réglages en cours : ceux de la vue s'ils lui sont propres, sinon les communs. */
  private get settings(): PhotoSettings {
    return this.own ?? this.shared;
  }

  private set settings(s: PhotoSettings) {
    if (this.own) this.own = s;
    else this.shared = s;
  }

  /**
   * Onglet affiché : `view` = accès aux réglages de la vue (onglet Vues), null ailleurs. La focale n'est pas
   * proposée dans une vue.
   */
  setContext(view: ViewPhoto | null) {
    this.view = !!view;
    this.hooks = view;
    this.syncView();
  }

  /** Relit les réglages de la vue (une autre vue a été ouverte, ou la même rechargée). */
  syncView() {
    const own = this.hooks?.get();
    this.own = own ? structuredClone(own) : null;
    this.setPicking(false);
    this.viewer.setPhoto(structuredClone(this.settings));
    this.render();
  }

  /** Après un changement de langue. */
  refresh() {
    this.render();
  }

  private commit(rerender = false) {
    if (this.own && this.hooks) this.hooks.set(structuredClone(this.own));
    else storage.set(KEY, JSON.stringify(this.shared));
    this.viewer.setPhoto(structuredClone(this.settings));
    if (rerender) this.render();
    else this.updateValues();
    this.updateMark();
  }

  private values = new Map<string, () => string>();

  private updateValues() {
    for (const [id, fn] of this.values) {
      const span = this.body.querySelector<HTMLElement>(`[data-value="${id}"]`);
      if (span) span.textContent = fn();
    }
  }

  private row(label: MessageKey, id: string, input: HTMLElement, value?: () => string, title?: MessageKey) {
    // <label> seulement autour d'un champ : autour de boutons, un clic sur son texte activerait le premier.
    const row = document.createElement(input instanceof HTMLInputElement || input instanceof HTMLSelectElement ? 'label' : 'div');
    row.className = 'photo-row';
    row.dataset.row = id;
    if (title) row.title = t(title);
    row.append(Object.assign(document.createElement('span'), { textContent: t(label) }), input);
    const out = Object.assign(document.createElement('span'), { className: 'photo-value' });
    out.dataset.value = id;
    row.append(out);
    if (value) {
      this.values.set(id, value);
      out.textContent = value();
    }
    this.body.append(row);
    return row;
  }

  private range(min: number, max: number, step: number, value: number, onInput: (v: number) => void) {
    const input = Object.assign(document.createElement('input'), { type: 'range', min: String(min), max: String(max), step: String(step) });
    input.value = String(value);
    input.addEventListener('input', () => onInput(Number(input.value)));
    return input;
  }

  private render() {
    const s = this.settings;
    this.summary.textContent = t('photo.title');
    this.body.replaceChildren();
    this.values.clear();
    this.body.className = 'photo-body';

    // Vue : réglages propres (enregistrés avec elle) ou communs.
    if (this.view && this.hooks) {
      const hooks = this.hooks;
      const own = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!this.own });
      own.addEventListener('change', () => {
        // Partis des réglages communs ; décochée, la vue les reprend.
        this.own = own.checked ? structuredClone(this.shared) : null;
        hooks.set(this.own ? structuredClone(this.own) : undefined);
        this.commit(true);
      });
      this.row('photo.ownView', 'own', own, undefined, 'photo.ownViewTitle');
    }

    // Focale : imposée, ou celle de l'onglet (« Auto »).
    if (!this.view) {
      const wrap = document.createElement('span');
      wrap.className = 'photo-pair';
      const focal = this.range(0, 1000, 1, toLog(s.focal ?? this.viewer.focal, FOCAL_RANGE), (x) => {
        s.focal = Math.round(fromLog(x, FOCAL_RANGE));
        this.commit();
      });
      const auto = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: t('photo.auto'), title: t('photo.focalAutoTitle') });
      auto.disabled = s.focal === null;
      auto.addEventListener('click', (e) => {
        e.preventDefault();
        s.focal = null;
        this.commit(true);
      });
      wrap.append(focal, auto);
      this.row('photo.focal', 'focal', wrap, () => `${Math.round(s.focal ?? this.viewer.focal)} mm`, 'photo.focalTitle');
    }

    // Profondeur de champ.
    const dof = Object.assign(document.createElement('input'), { type: 'checkbox', checked: s.dof });
    dof.addEventListener('change', () => {
      s.dof = dof.checked;
      this.commit(true);
    });
    this.row('photo.dof', 'dof', dof, undefined, 'photo.dofTitle');
    if (s.dof) {
      this.row('photo.aperture', 'aperture', this.range(0, F_STOPS.length - 1, 1, F_STOPS.indexOf(s.aperture), (i) => {
        s.aperture = F_STOPS[i];
        this.commit();
      }), () => `f/${format(s.aperture)}`, 'photo.apertureTitle');

      const modes = document.createElement('span');
      modes.className = 'photo-modes';
      for (const mode of ['auto', 'manual'] as const) {
        const b = Object.assign(document.createElement('button'), { type: 'button', textContent: t(mode === 'auto' ? 'photo.auto' : 'photo.manual') });
        b.classList.toggle('active', s.focus === mode);
        b.dataset.focus = mode;
        b.addEventListener('click', (e) => {
          e.preventDefault();
          s.focus = mode;
          this.commit(true);
        });
        modes.append(b);
      }
      this.row('photo.focus', 'focus', modes);
      if (s.focus === 'auto') {
        const pick = Object.assign(document.createElement('button'), { type: 'button', className: 'small photo-pick', title: t('photo.pickTitle') });
        pick.dataset.icon = 'focus';
        pick.append(Object.assign(document.createElement('span'), { textContent: t('photo.pick') }));
        pick.classList.toggle('active', this.picking);
        pick.addEventListener('click', (e) => {
          e.preventDefault();
          this.setPicking(!this.picking);
        });
        this.row('photo.point', 'pick', pick);
      } else {
        this.row('photo.distance', 'distance', this.range(0, 1000, 1, toLog(s.focusDistance, FOCUS_RANGE), (x) => {
          s.focusDistance = +fromLog(x, FOCUS_RANGE).toPrecision(3);
          this.commit();
        }), () => `${format(s.focusDistance, s.focusDistance < 10 ? 2 : 0)} m`, 'photo.distanceTitle');
      }
      const blades = document.createElement('select');
      for (const n of BLADES) blades.append(new Option(n ? t('photo.bladesN', { n }) : t('photo.round'), String(n), false, n === s.blades));
      blades.addEventListener('change', () => {
        s.blades = Number(blades.value);
        this.commit();
      });
      this.row('photo.blades', 'blades', blades, undefined, 'photo.bladesTitle');
    }

    // Rendu de l'image.
    this.row('photo.temperature', 'temperature', this.range(2500, 12000, 100, s.temperature, (v) => {
      s.temperature = v;
      this.commit();
    }), () => `${s.temperature} K`, 'photo.temperatureTitle');
    const percent = (v: number) => `${Math.round(v * 100)} %`;
    for (const k of ['vignette', 'aberration', 'grain'] as const) {
      this.row(`photo.${k}`, k, this.range(0, 1, 0.01, s[k], (v) => {
        s[k] = v;
        this.commit();
      }), () => percent(s[k]));
    }
    this.row('photo.bloom', 'bloom', this.range(0, 2, 0.01, s.bloom, (v) => {
      s.bloom = v;
      this.commit();
    }), () => format(s.bloom, 2), 'photo.bloomTitle');

    const reset = Object.assign(document.createElement('button'), { type: 'button', className: 'small photo-reset', textContent: t('photo.reset') });
    reset.addEventListener('click', (e) => {
      e.preventDefault();
      this.settings = structuredClone(DEFAULT_PHOTO);
      this.setPicking(false);
      this.commit(true);
    });
    this.body.append(reset);
    applyIcons(this.body);
    this.hint.textContent = t('photo.pickHint');
    this.mark.title = t('photo.markTitle');
    this.updateMark();
  }

  /** Le repère du point de netteté se fait glisser : la netteté suit. */
  private listenDrag() {
    let dragging = false;
    const move = (e: PointerEvent) => {
      const r = this.viewport.getBoundingClientRect();
      this.settings.focusPoint = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
      this.viewer.setPhoto(structuredClone(this.settings));
      this.updateMark();
    };
    this.mark.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      this.mark.setPointerCapture(e.pointerId);
      this.mark.classList.add('dragging');
    });
    this.mark.addEventListener('pointermove', (e) => {
      if (dragging) move(e);
    });
    const end = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      this.mark.classList.remove('dragging');
      move(e);
      this.commit();
    };
    this.mark.addEventListener('pointerup', end);
    this.mark.addEventListener('pointercancel', end);
  }

  /** Repère du point de netteté, visible quand le panneau est ouvert (jamais dans les images exportées). */
  private updateMark() {
    const s = this.settings;
    const show = s.dof && s.focus === 'auto' && (this.el.open || this.picking) && !this.el.closest('[hidden]');
    this.mark.hidden = !show;
    if (!show) return;
    this.mark.style.left = `${s.focusPoint[0] * 100}%`;
    this.mark.style.top = `${(1 - s.focusPoint[1]) * 100}%`;
  }

  private setPicking(on: boolean) {
    this.picking = on;
    this.viewport.classList.toggle('picking-focus', on);
    this.hint.hidden = !on;
    this.body.querySelector('.photo-pick')?.classList.toggle('active', on);
    this.updateMark();
  }

  /**
   * Mode « Choisir le point » : un clic dans l'image fixe le point de netteté. Le geste est pris avant tout
   * le reste (fenêtre, phase de capture) : ni la caméra, ni l'ouverture d'une lune, ni l'outil de
   * déplacement d'une vue ne le voient.
   */
  private listenPick() {
    const inside = (e: Event) => e.target instanceof Node && this.viewport.contains(e.target);
    window.addEventListener('pointerdown', (e) => {
      if (!this.picking || !inside(e)) return;
      e.stopPropagation();
      e.preventDefault();
      const r = this.viewport.getBoundingClientRect();
      this.settings.focusPoint = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
      this.setPicking(false);
      this.commit();
    }, true);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.picking) this.setPicking(false);
    });
  }
}
