import { planetSpec, type PlanetParams } from '../shared/planet.ts';
import { defaults, sanitize, type Params } from '../shared/spec.ts';
import type { LibraryEntry, LlmStatus } from '../shared/registry.ts';
import { api } from './api.ts';
import { Viewer, type LightSettings } from './render/viewer.ts';
import { PlanetObject } from './render/planet/PlanetObject.ts';
import { ControlsPanel, type ChangeKind } from './ui/controls.ts';
import { download, exportPlanetGlb, fileName } from './export/planet.ts';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const TYPE = 'planet';
const spec = planetSpec;

const mobile = matchMedia('(max-width: 900px), (pointer: coarse)').matches;
const PREVIEW_WIDTH = mobile ? 1024 : 4096;
const DRAFT_WIDTH = mobile ? 512 : 1024;
/** Textures utilisées le temps d'un export d'image. */
const EXPORT_WIDTH = mobile ? 2048 : 8192;

// ---------------------------------------------------------------- état

interface State {
  id: string | null;
  name: string;
  params: Params;
  dirty: boolean;
}
const state: State = { id: null, name: 'Nouvelle planète', params: defaults(spec), dirty: false };

// ---------------------------------------------------------------- rendu

const viewer = new Viewer($('#viewport'));
const planet = new PlanetObject(viewer.renderer);
viewer.scene.add(planet);
viewer.onTick((dt) => planet.tick(dt, viewer.sunDir));

let bakeQueued: number | null = null;
let pendingWidth = 0;
/** Regroupe les recalculs dans la prochaine image ; la résolution la plus haute demandée l'emporte. */
function scheduleBake(width: number) {
  pendingWidth = Math.max(pendingWidth, width);
  if (bakeQueued !== null) return;
  bakeQueued = requestAnimationFrame(() => {
    bakeQueued = null;
    const w = pendingWidth;
    pendingWidth = 0;
    planet.update(state.params as unknown as PlanetParams, w);
    viewer.setShadowExtent(planet.extent);
  });
}

// ---------------------------------------------------------------- lumière

const LIGHT_KEY = 'astra.light';
const light: LightSettings = { azimuth: 80, elevation: 10, exposure: 1 };
try {
  Object.assign(light, JSON.parse(localStorage.getItem(LIGHT_KEY) ?? '{}'));
} catch { /* réglages par défaut */ }
const lightInputs = { azimuth: $<HTMLInputElement>('#light-az'), elevation: $<HTMLInputElement>('#light-el'), exposure: $<HTMLInputElement>('#light-exp') };
for (const [k, input] of Object.entries(lightInputs) as [keyof LightSettings, HTMLInputElement][]) {
  input.value = String(light[k]);
  input.addEventListener('input', () => {
    light[k] = Number(input.value);
    viewer.setLight(light);
    try { localStorage.setItem(LIGHT_KEY, JSON.stringify(light)); } catch { /* stockage indisponible */ }
  });
}
viewer.setLight(light);

// ---------------------------------------------------------------- UI générale

const nameInput = $<HTMLInputElement>('#name');
const dirtyMark = $('#dirty');
let draftTimer: number | undefined;

const controls = new ControlsPanel(spec, (params, kind: ChangeKind) => {
  state.params = params;
  markDirty();
  clearTimeout(draftTimer);
  if (kind === 'input') {
    scheduleBake(DRAFT_WIDTH);
    draftTimer = window.setTimeout(() => scheduleBake(PREVIEW_WIDTH), 300);
  } else scheduleBake(PREVIEW_WIDTH);
});
$('.tab[data-tab="manual"]').append(controls.el);

function markDirty(on = true) {
  state.dirty = on;
  dirtyMark.classList.toggle('on', on);
}

function setObject(id: string | null, name: string, params: Params, dirty: boolean) {
  state.id = id;
  state.name = name;
  state.params = sanitize(spec, params);
  nameInput.value = name;
  controls.set(state.params);
  markDirty(dirty);
  scheduleBake(PREVIEW_WIDTH);
  highlightLibrary();
}

nameInput.addEventListener('input', () => {
  state.name = nameInput.value;
  markDirty();
});

for (const btn of document.querySelectorAll<HTMLButtonElement>('.tabs button')) {
  btn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('active', b === btn);
    for (const t of document.querySelectorAll<HTMLElement>('.tab')) t.hidden = t.dataset.tab !== btn.dataset.tab;
  });
}

let toastTimer: number | undefined;
function toast(msg: string, error = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', error);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), error ? 6000 : 2500);
}

async function busy<T>(text: string, fn: () => Promise<T>): Promise<T> {
  $('#busy-text').textContent = text;
  $('#busy').hidden = false;
  // Laisse le navigateur afficher l'indicateur avant un calcul bloquant.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  try {
    return await fn();
  } finally {
    $('#busy').hidden = true;
  }
}

const confirmDiscard = () => !state.dirty || confirm('Les modifications non enregistrées seront perdues. Continuer ?');

// ---------------------------------------------------------------- bibliothèque

let library: LibraryEntry[] = [];

async function refreshLibrary() {
  try {
    library = await api.list(TYPE);
  } catch (e) {
    toast(`Bibliothèque indisponible : ${(e as Error).message}`, true);
    library = [];
  }
  const list = $('#library-list');
  list.replaceChildren();
  if (!library.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Aucune planète enregistrée.';
    list.append(li);
  }
  for (const entry of library) {
    const li = document.createElement('li');
    li.dataset.id = entry.id;
    const img = entry.thumb ? Object.assign(document.createElement('img'), { src: entry.thumb, alt: '' }) : Object.assign(document.createElement('div'), { className: 'noimg' });
    const name = Object.assign(document.createElement('span'), { className: 'lib-name', textContent: entry.name, title: entry.name });
    const del = Object.assign(document.createElement('button'), { className: 'del', textContent: '×', title: 'Supprimer' });
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm(`Supprimer « ${entry.name} » ?`)) return;
      await api.remove(TYPE, entry.id);
      if (state.id === entry.id) state.id = null;
      refreshLibrary();
    });
    li.append(img, name, del);
    li.addEventListener('click', async () => {
      if (entry.id === state.id || !confirmDiscard()) return;
      try {
        const item = await api.load(TYPE, entry.id);
        setObject(item.id, item.name, item.params as Params, false);
        $('#history').replaceChildren();
      } catch (err) {
        toast((err as Error).message, true);
      }
    });
    list.append(li);
  }
  highlightLibrary();
}

function highlightLibrary() {
  for (const li of document.querySelectorAll<HTMLElement>('#library-list li')) li.classList.toggle('current', li.dataset.id === state.id);
}

const slug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'objet';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.readAsDataURL(blob);
  });
}

async function save() {
  const name = state.name.trim() || 'Sans nom';
  const id = state.id ?? `${slug(name)}-${Math.random().toString(36).slice(2, 6)}`;
  try {
    const thumbnail = await blobToDataUrl(await viewer.capture(256, 256));
    await api.save(TYPE, id, { name, params: state.params, thumbnail });
    state.id = id;
    markDirty(false);
    toast(`« ${name} » enregistrée`);
    refreshLibrary();
  } catch (e) {
    toast(`Échec de l'enregistrement : ${(e as Error).message}`, true);
  }
}

$('#save').addEventListener('click', save);
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    save();
  }
});
window.addEventListener('beforeunload', (e) => {
  if (state.dirty) e.preventDefault();
});

$('#new').addEventListener('click', () => {
  if (!confirmDiscard()) return;
  setObject(null, 'Nouvelle planète', defaults(spec), false);
  $('#history').replaceChildren();
});

// ---------------------------------------------------------------- export

/** Image d'export : textures recalculées en haute résolution, puis rendu suréchantillonné. */
async function captureHd(width: number, height: number): Promise<Blob> {
  const params = state.params as unknown as PlanetParams;
  planet.update(params, EXPORT_WIDTH);
  try {
    return await viewer.capture(width, height, mobile ? 1 : 2);
  } finally {
    planet.update(params, PREVIEW_WIDTH);
  }
}

const exportMenu = $('#export-menu');
$('#export-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  exportMenu.hidden = !exportMenu.hidden;
});
document.addEventListener('click', () => (exportMenu.hidden = true));

for (const btn of exportMenu.querySelectorAll<HTMLButtonElement>('button')) {
  btn.addEventListener('click', async () => {
    exportMenu.hidden = true;
    const base = fileName(state.name);
    try {
      switch (btn.dataset.export) {
        case 'png-1080':
          download(await busy('Rendu de l’image…', () => captureHd(1920, 1080)), `${base}.png`);
          break;
        case 'png-4k':
          download(await busy('Rendu de l’image 4K…', () => captureHd(3840, 2160)), `${base}_4k.png`);
          break;
        case 'glb-4k':
        case 'glb-8k': {
          const w = btn.dataset.export === 'glb-8k' ? 8192 : 4096;
          const blob = await busy(`Calcul des textures ${w / 1024}K et export…`, () => exportPlanetGlb(planet, state.name, w, PREVIEW_WIDTH));
          download(blob, `${base}.glb`);
          break;
        }
        case 'json':
          download(
            new Blob([JSON.stringify({ type: TYPE, name: state.name, version: spec.version, params: state.params }, null, 2)], { type: 'application/json' }),
            `${base}.json`,
          );
          break;
      }
    } catch (e) {
      toast(`Échec de l'export : ${(e as Error).message}`, true);
    }
  });
}

// ---------------------------------------------------------------- prompt

const modelSelect = $<HTMLSelectElement>('#model');
const MODEL_KEY = 'astra.model';
let llm: LlmStatus | null = null;

async function refreshLlm() {
  try {
    llm = await api.llmStatus();
  } catch {
    llm = { providers: [] };
  }
  modelSelect.replaceChildren();
  const saved = localStorage.getItem(MODEL_KEY);
  for (const p of llm.providers) {
    if (!p.available) continue;
    const group = document.createElement('optgroup');
    group.label = p.label;
    for (const m of p.models) {
      const value = `${p.id}:${m}`;
      group.append(new Option(m, value, false, saved ? saved === value : m === p.defaultModel));
    }
    modelSelect.append(group);
  }
  const available = llm.providers.some((p) => p.available);
  $('#llm-status').textContent = available
    ? ''
    : `Aucun modèle disponible. ${llm.providers.map((p) => `${p.label} : ${p.error ?? 'aucun modèle'}`).join(' · ')}`;
  $<HTMLButtonElement>('#edit').disabled = !available;
}
modelSelect.addEventListener('change', () => localStorage.setItem(MODEL_KEY, modelSelect.value));

function addHistory(prompt: string, result: string, error = false) {
  const li = document.createElement('li');
  li.className = error ? 'err' : '';
  li.append(Object.assign(document.createElement('b'), { textContent: prompt }), document.createElement('br'), result);
  $('#history').prepend(li);
}

async function runPrompt() {
  const prompt = $<HTMLTextAreaElement>('#prompt').value.trim();
  if (!prompt) return toast('Décris ce que tu veux dans le champ de texte.', true);
  const [provider, ...rest] = modelSelect.value.split(':');
  const model = rest.join(':');
  const t0 = performance.now();
  try {
    const res = await busy(`Modification avec ${model}…`, () =>
      api.generate({
        type: TYPE,
        prompt,
        provider,
        model,
        current: { name: state.name, params: state.params },
        randomizeSeed: state.id === null && !state.dirty,
      }),
    );
    const secs = ((performance.now() - t0) / 1000).toFixed(0);
    setObject(state.id, res.name, res.params as Params, true);
    addHistory(prompt, `→ ${res.name} (${secs} s)`);
    $<HTMLTextAreaElement>('#prompt').value = '';
  } catch (e) {
    addHistory(prompt, (e as Error).message, true);
  }
}

$('#edit').addEventListener('click', runPrompt);
$<HTMLTextAreaElement>('#prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) runPrompt();
});

// ---------------------------------------------------------------- démarrage

setObject(null, state.name, state.params, false);
refreshLibrary();
refreshLlm();

// Accès pour le débogage depuis la console.
Object.assign(window, { astra: { viewer, planet, state, setParams: (p: Params) => setObject(state.id, state.name, p, true) } });
