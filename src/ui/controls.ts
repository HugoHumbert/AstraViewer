import type { Field, ObjectSpec, Params, Value } from '../../shared/spec.ts';
import { specLabel, t, type MessageKey } from '../i18n/index.ts';

export type ChangeKind = 'input' | 'commit';

/**
 * Panneau de réglages construit à partir de la spécification.
 * `input` pendant un glissement de curseur, `commit` quand la valeur est fixée.
 */
export class ControlsPanel {
  readonly el = document.createElement('div');
  private open = new Set<string>(['__root']);
  private params!: Params;

  constructor(
    private spec: ObjectSpec,
    private onChange: (params: Params, kind: ChangeKind) => void,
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

  private render() {
    this.el.replaceChildren();
    this.el.append(this.section('__root', t('controls.general'), this.spec.root, null));
    for (const g of this.spec.groups) {
      if (g.visibleIf && !g.visibleIf(this.params)) continue;
      this.el.append(this.section(g.key, specLabel(`${this.spec.type}.${g.key}`, g.label), g.fields, g.key));
    }
  }

  private section(id: string, label: string, fields: Field[], groupKey: string | null) {
    const det = document.createElement('details');
    det.open = this.open.has(id);
    det.addEventListener('toggle', () => (det.open ? this.open.add(id) : this.open.delete(id)));
    const sum = document.createElement('summary');
    sum.textContent = label;
    det.append(sum);
    for (const f of fields) det.append(this.row(f, groupKey));
    return det;
  }

  private get(f: Field, groupKey: string | null): Value {
    return groupKey ? (this.params[groupKey] as Record<string, Value>)[f.key] : (this.params[f.key] as Value);
  }

  private setValue(f: Field, groupKey: string | null, v: Value, kind: ChangeKind) {
    if (groupKey) (this.params[groupKey] as Record<string, Value>)[f.key] = v;
    else this.params[f.key] = v;
    this.onChange(structuredClone(this.params), kind);
    // Un changement de type peut afficher ou masquer des groupes.
    if (f.type === 'enum' && kind === 'commit') this.render();
  }

  private row(f: Field, groupKey: string | null): Node {
    const row = this.control(f, groupKey);
    if (!f.note) return row;
    const wrap = document.createDocumentFragment();
    const note = Object.assign(document.createElement('p'), { className: 'row-note', textContent: t(f.note as MessageKey) });
    wrap.append(row, note);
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
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(f.min);
      range.max = String(f.max);
      range.step = f.type === 'int' ? '1' : String(f.step ?? (f.max - f.min) / 200);
      range.value = String(value);
      const num = document.createElement('input');
      num.type = 'number';
      num.min = range.min;
      num.max = range.max;
      num.step = range.step;
      num.value = String(value);
      range.addEventListener('input', () => {
        num.value = range.value;
        this.setValue(f, groupKey, Number(range.value), 'input');
      });
      range.addEventListener('change', () => this.setValue(f, groupKey, Number(range.value), 'commit'));
      num.addEventListener('change', () => {
        const v = Math.min(f.max, Math.max(f.min, Number(num.value)));
        num.value = range.value = String(v);
        this.setValue(f, groupKey, v, 'commit');
      });
      if (f.key === 'seed') {
        const dice = document.createElement('button');
        dice.type = 'button';
        dice.className = 'icon';
        dice.title = t('controls.randomSeed');
        dice.textContent = '⚄';
        dice.addEventListener('click', (e) => {
          e.preventDefault();
          const v = Math.floor(Math.random() * (f.max + 1));
          num.value = range.value = String(v);
          this.setValue(f, groupKey, v, 'commit');
        });
        row.append(range, num, dice);
      } else row.append(range, num);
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
