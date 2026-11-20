import type { Field, ObjectSpec, Params, Value } from '../../shared/spec.ts';
import { getLocale, specLabel, t, type MessageKey } from '../i18n/index.ts';
import { powerOfTen } from './format.ts';
import { icon } from './icons.ts';

export type ChangeKind = 'input' | 'commit';

/**
 * Section supplémentaire du panneau, pour une donnée hors curseurs (les lunes d'une planète).
 * `change` transmet la fiche modifiée ; `rerender` reconstruit le panneau (ajout, suppression).
 */
export type ExtraSection = (params: Params, change: (params: Params, kind: ChangeKind, rerender?: boolean) => void) => HTMLElement | null;

/**
 * Pinceau sur les curseurs peignables (`Field.paint`, voir `src/app/paint.ts`) : icône à côté du curseur,
 * et ligne « Retouches » (part peinte et gommée, œil, effacer) sous une couche retouchée.
 */
export interface PaintHooks {
  /** Peindre est possible pour cette fiche (planète tellurique, onglet affiché). */
  available(params: Params): boolean;
  /** Couche du mode peinture en cours (null hors du mode). */
  active(): string | null;
  start(layer: string): void;
  info(params: Params, layer: string): { added: number; erased: number; hidden: boolean } | null;
  toggle(layer: string): void;
  clear(layer: string): void;
}

/** Ligne curseur + champ numérique (même aspect que les réglages générés depuis la spécification). */
export function rangeRow(
  label: string,
  doc: string,
  f: { min: number; max: number; step: number },
  value: number,
  onChange: (v: number, kind: ChangeKind) => void,
): HTMLLabelElement {
  const row = document.createElement('label');
  row.className = 'row row-number';
  row.title = doc;
  row.append(Object.assign(document.createElement('span'), { className: 'row-label', textContent: label }));
  const range = Object.assign(document.createElement('input'), { type: 'range', min: String(f.min), max: String(f.max), step: String(f.step), value: String(value) });
  const num = Object.assign(document.createElement('input'), { type: 'number', min: range.min, max: range.max, step: range.step, value: String(value) });
  range.addEventListener('input', () => {
    num.value = range.value;
    onChange(Number(range.value), 'input');
  });
  range.addEventListener('change', () => onChange(Number(range.value), 'commit'));
  num.addEventListener('change', () => {
    const v = Math.min(f.max, Math.max(f.min, Number(num.value)));
    num.value = range.value = String(v);
    onChange(v, 'commit');
  });
  row.append(range, num);
  return row;
}

/**
 * Panneau de réglages construit à partir de la spécification.
 * `input` pendant un glissement de curseur, `commit` quand la valeur est fixée.
 */
export class ControlsPanel {
  readonly el = document.createElement('div');
  private open = new Set<string>(['__root']);
  /** Catégories repliées (dépliées par défaut). */
  private closedCategories = new Set<string>();
  private params!: Params;
  /** Champs conditionnels affichés au dernier rendu (`visibleIf`), pour savoir s'il faut reconstruire. */
  private shown = '';

  constructor(
    private spec: ObjectSpec,
    private onChange: (params: Params, kind: ChangeKind) => void,
    private extra?: ExtraSection,
    private paint?: PaintHooks,
  ) {
    this.el.className = 'controls';
  }

  set(params: Params) {
    this.params = structuredClone(params);
    this.render();
  }

  /** Reconstruit les contrôles (après un changement de langue). */
  refresh() {
    if (this.params) this.render();
  }

  /** Quels champs conditionnels sont visibles pour la fiche actuelle (empreinte). */
  private visibility() {
    return [...this.spec.root, ...this.spec.groups.flatMap((g) => g.fields)]
      .filter((f) => f.visibleIf)
      .map((f) => (f.visibleIf!(this.params) ? '1' : '0'))
      .join('');
  }

  private render() {
    this.shown = this.visibility();
    this.el.replaceChildren();
    // Rubrique « Général » seulement s'il y a des réglages de premier niveau (les vues n'en ont pas).
    if (this.spec.root.length) this.el.append(this.section('__root', t('controls.general'), this.spec.root, null));
    const groups = (category?: string) =>
      this.spec.groups
        .filter((g) => g.category === category && (!g.visibleIf || g.visibleIf(this.params)))
        .map((g) => {
          const alt = g.altLabel?.when(this.params) ? g.altLabel : null;
          const label = alt ? specLabel(`${this.spec.type}.${g.key}.${alt.key}`, alt.label) : specLabel(`${this.spec.type}.${g.key}`, g.label);
          return this.section(g.key, label, g.fields, g.key);
        });
    // La section reçoit la fiche du panneau elle-même (pas une copie) : une copie faite à l'affichage restait
    // figée quand un autre réglage changeait ensuite (anneaux cochés, puis « Ajouter une lune » les décochait).
    const extra = this.extra?.(this.params, (params, kind, rerender) => {
      if (params !== this.params) this.params = structuredClone(params);
      this.onChange(structuredClone(this.params), kind);
      if (rerender) this.render();
    });
    const categories = this.spec.categories ?? [];
    // Groupes sans catégorie d'abord (tous, s'il n'y a pas de catégories).
    this.el.append(...groups());
    for (const c of categories) {
      const items: HTMLElement[] = groups(c.key);
      if (c.extra && extra) items.push(extra);
      if (!items.length) continue;
      // Catégorie repliable : ses rubriques dessous, dans le même bloc.
      const det = document.createElement('details');
      det.className = 'controls-category';
      det.open = !this.closedCategories.has(c.key);
      det.addEventListener('toggle', () => (det.open ? this.closedCategories.delete(c.key) : this.closedCategories.add(c.key)));
      const sum = document.createElement('summary');
      sum.textContent = specLabel(`${this.spec.type}.category.${c.key}`, c.label);
      det.append(sum, ...items);
      this.el.append(det);
    }
    if (extra && !categories.some((c) => c.extra)) this.el.append(extra);
  }

  /** Sections repliées ou dépliées (mémorisées par identifiant), pour les sections supplémentaires. */
  isOpen(id: string) {
    return this.open.has(id);
  }
  setOpen(id: string, open: boolean) {
    if (open) this.open.add(id);
    else this.open.delete(id);
  }

  private section(id: string, label: string, fields: Field[], groupKey: string | null) {
    const det = document.createElement('details');
    det.open = this.open.has(id);
    det.addEventListener('toggle', () => (det.open ? this.open.add(id) : this.open.delete(id)));
    const sum = document.createElement('summary');
    sum.textContent = label;
    det.append(sum);
    for (const f of fields) if (!f.visibleIf || f.visibleIf(this.params)) det.append(this.row(f, groupKey));
    return det;
  }

  /**
   * Curseur peignable : icône pinceau dans la ligne (mode peinture sur cette couche), et ligne des retouches
   * dessous si la couche en a. Renvoie cette ligne, ou null.
   */
  private paintRow(f: Field, row: HTMLElement): HTMLElement | null {
    const hooks = this.paint;
    if (!f.paint || !hooks || !hooks.available(this.params)) return null;
    const layer = f.paint;
    const brush = document.createElement('button');
    brush.type = 'button';
    brush.className = 'paint-start' + (hooks.active() === layer ? ' active' : '');
    brush.title = t(`paint.start.${layer}` as MessageKey);
    brush.setAttribute('aria-label', brush.title);
    brush.append(icon('brush'));
    brush.addEventListener('click', (e) => {
      e.preventDefault();
      hooks.start(layer);
    });
    row.append(brush);
    const info = hooks.info(this.params, layer);
    if (!info) return null;
    const line = document.createElement('div');
    line.className = 'paint-info' + (info.hidden ? ' off' : '');
    const pct = (v: number) => (v * 100).toLocaleString(getLocale(), { maximumFractionDigits: v < 0.1 ? 1 : 0 });
    line.append(Object.assign(document.createElement('span'), { textContent: t('paint.touched', { added: pct(info.added), erased: pct(info.erased) }) }));
    const eye = document.createElement('button');
    eye.type = 'button';
    eye.className = 'paint-btn';
    eye.title = t(info.hidden ? 'paint.show' : 'paint.hide');
    eye.setAttribute('aria-label', eye.title);
    eye.setAttribute('aria-pressed', String(!info.hidden));
    eye.append(icon(info.hidden ? 'eyeOff' : 'eye'));
    eye.addEventListener('click', () => hooks.toggle(layer));
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'paint-btn';
    clear.title = t('paint.clear');
    clear.setAttribute('aria-label', clear.title);
    clear.append(icon('close'));
    clear.addEventListener('click', () => hooks.clear(layer));
    line.append(eye, clear);
    return line;
  }

  private get(f: Field, groupKey: string | null): Value {
    return groupKey ? (this.params[groupKey] as Record<string, Value>)[f.key] : (this.params[f.key] as Value);
  }

  private setValue(f: Field, groupKey: string | null, v: Value, kind: ChangeKind) {
    if (groupKey) (this.params[groupKey] as Record<string, Value>)[f.key] = v;
    else this.params[f.key] = v;
    this.onChange(structuredClone(this.params), kind);
    // Un changement de type peut afficher ou masquer des groupes ; une valeur, des champs conditionnels
    // (angle et distance des perturbations d'un trou noir quand l'étendue passe sous 1).
    if (kind === 'commit' && (f.type === 'enum' || this.visibility() !== this.shown)) this.render();
  }

  private row(f: Field, groupKey: string | null): Node {
    const row = this.control(f, groupKey);
    const touched = this.paintRow(f, row);
    if (!f.note && !f.help && !touched) return row;
    const wrap = document.createDocumentFragment();
    wrap.append(row);
    if (touched) wrap.append(touched);
    if (f.note) wrap.append(Object.assign(document.createElement('p'), { className: 'row-note', textContent: t(f.note as MessageKey) }));
    if (f.help) {
      // « ? » après le libellé : l'aide au survol ; un clic l'affiche sous le contrôle (tactile).
      // Pas un <button> : dans le <label> de la ligne, il prendrait la place du curseur.
      const text = t(f.help as MessageKey);
      const note = Object.assign(document.createElement('p'), { className: 'row-note', textContent: text, hidden: true });
      const mark = Object.assign(document.createElement('span'), { className: 'help-mark', textContent: '?', title: text, tabIndex: 0 });
      mark.setAttribute('role', 'button');
      mark.setAttribute('aria-label', text);
      const toggle = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        note.hidden = !note.hidden;
      };
      mark.addEventListener('click', toggle);
      mark.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && toggle(e));
      // Juste après le nom, avant une éventuelle valeur lisible (qui passe à la ligne).
      const label = row.querySelector('.row-label');
      label?.insertBefore(mark, label.querySelector('.row-readout'));
      label?.insertBefore(document.createTextNode(' '), mark);
      wrap.append(note);
    }
    return wrap;
  }

  private control(f: Field, groupKey: string | null) {
    const row = document.createElement('label');
    row.className = `row row-${f.type}`;
    row.title = f.doc;
    const name = document.createElement('span');
    name.className = 'row-label';
    const path = groupKey ? `${this.spec.type}.${groupKey}.${f.key}` : `${this.spec.type}.${f.key}`;
    name.textContent = specLabel(path, f.label);
    row.append(name);
    const value = this.get(f, groupKey);

    if (f.type === 'number' || f.type === 'int') {
      const step = f.type === 'int' ? 1 : (f.step ?? (f.max - f.min) / 200);
      // Valeur lisible sous le libellé (masse en puissance de dix), suivie pendant le glissement.
      const readout = f.readout && Object.assign(document.createElement('span'), { className: 'row-readout' });
      const show = (v: number) => readout && (readout.textContent = t('controls.solarMasses', { value: powerOfTen(v, getLocale()) }));
      show(Number(value));
      const ranged = rangeRow(name.textContent, f.doc, { min: f.min, max: f.max, step }, Number(value), (v, kind) => {
        show(v);
        this.setValue(f, groupKey, v, kind);
      });
      ranged.className = row.className;
      if (readout) ranged.querySelector('.row-label')?.append(readout);
      if (f.key === 'seed') {
        const dice = document.createElement('button');
        dice.type = 'button';
        dice.className = 'icon';
        dice.title = t('controls.randomSeed');
        dice.textContent = '⚄';
        dice.addEventListener('click', (e) => {
          e.preventDefault();
          const v = Math.floor(Math.random() * (f.max + 1));
          for (const input of ranged.querySelectorAll('input')) input.value = String(v);
          this.setValue(f, groupKey, v, 'commit');
        });
        ranged.append(dice);
      }
      return ranged;
    } else if (f.type === 'color') {
      const input = document.createElement('input');
      input.type = 'color';
      input.value = String(value);
      input.addEventListener('input', () => this.setValue(f, groupKey, input.value, 'input'));
      input.addEventListener('change', () => this.setValue(f, groupKey, input.value, 'commit'));
      row.append(input);
    } else if (f.type === 'bool') {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(value);
      input.addEventListener('change', () => this.setValue(f, groupKey, input.checked, 'commit'));
      row.append(input);
    } else {
      const select = document.createElement('select');
      for (const o of f.options) select.add(new Option(specLabel(`${path}.${o.value}`, o.label), o.value, false, o.value === value));
      select.addEventListener('change', () => this.setValue(f, groupKey, select.value, 'commit'));
      row.append(select);
    }
    return row;
  }
}
