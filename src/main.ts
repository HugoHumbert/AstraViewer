import { defaults, sanitize, type Params } from '../shared/spec.ts';
import { randomize } from '../shared/randomize.ts';
import { skyboxSpec, type SkyboxParams } from '../shared/skybox.ts';
import { HISTORY_LENGTH, type LibraryEntry, type LlmStatus, type SessionInfo } from '../shared/registry.ts';
import { api } from './api.ts';
import { Viewer, readDeviceInfo, sanitizePixels, type LightSettings } from './render/viewer.ts';
import { DISPLAY_PROFILES, QUALITY_LEVELS, exportProfile, gpuLabel, gpuNameRecognized, resolveLevel, type QualityLevel } from './render/quality.ts';
import { benchmarkGpu } from './render/benchmark.ts';
import { ControlsPanel, type ChangeKind } from './ui/controls.ts';
import { moonsSection } from './ui/moonsPanel.ts';
import { companionsSection } from './ui/companionsPanel.ts';
import { sceneControlsSection } from './ui/sceneControls.ts';
import { askText, choose } from './ui/dialog.ts';
import { LibraryFolderPanel } from './ui/libraryFolder.ts';
import { applyTheme, savedTheme, SettingsMenu } from './ui/settings.ts';
import { newMoon } from '../shared/moons.ts';
import { newCompanion } from '../shared/companions.ts';
import { starSpec, type StarParams } from '../shared/star.ts';
import { blackholeSpec, type BlackholeParams } from '../shared/blackhole.ts';
import { planetSpec, type PlanetParams } from '../shared/planet.ts';
import { download, fileName } from './export/planet.ts';
import type { Editor } from './editors/types.ts';
import { PlanetEditor } from './editors/planet.ts';
import { SkyboxEditor } from './editors/skybox.ts';
import { StarEditor } from './editors/star.ts';
import { BlackholeEditor } from './editors/blackhole.ts';
import { GalaxyEditor } from './editors/galaxy.ts';
import { AsteroidsEditor } from './editors/asteroids.ts';
import { ViewEditor } from './editors/view.ts';
import { Autocomplete, type Suggestion } from './ui/autocomplete.ts';
import { filterByName, toggleSelection } from './ui/librarySearch.ts';
import { AiSetup, type InstallState } from './ui/aiSetup.ts';
import { AI_SOURCES, companyOf, renderKeyForm, renderSourceTabs, type AiSourceId } from './ui/aiSource.ts';
import type { HostedProvider, KeyInfo } from './api.ts';
import { ScenePanel, SAVABLE, type SceneRow } from './ui/scenePanel.ts';
import { AddMenu } from './ui/addMenu.ts';
import { linkStatus, linkTo, NO_LINK, paramsHash, type SourceLink } from '../shared/link.ts';
import { addElement, removeElement, rescaledSize, VIEW_LIMITS, type ViewElement, type ViewParams } from '../shared/view.ts';
import { detectLocale, getLocale, locales, onLocaleChange, setLocale, t, type Locale, type MessageKey } from './i18n/index.ts';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const mobile = matchMedia('(max-width: 900px), (pointer: coarse)').matches;

// Thème avant tout affichage (pas d'éclair de l'autre thème au chargement).
applyTheme(savedTheme());

const storage = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* stockage indisponible */ }
  },
};

setLocale(detectLocale(), false);

// ---------------------------------------------------------------- rendu et éditeurs

const viewer = new Viewer($('#viewport'));

// Qualité : niveau conseillé pour cette machine, sauf choix forcé ; les exports suivent la machine.
const QUALITY_KEY = 'astra.quality';
const device = readDeviceInfo(viewer.renderer, mobile);
// Nom de carte absent ou masqué par le navigateur : on mesure la puissance (~0,1 s).
const gpuKnown = gpuNameRecognized(device.gpu);
const benchMs = gpuKnown ? undefined : benchmarkGpu(viewer.renderer);
const detectedLevel = resolveLevel(device, benchMs);
viewer.exportProfile = exportProfile(device, detectedLevel);
let qualityChoice = (storage.get(QUALITY_KEY) ?? 'auto') as QualityLevel | 'auto';
if (qualityChoice !== 'auto' && !QUALITY_LEVELS.includes(qualityChoice)) qualityChoice = 'auto';
let display = DISPLAY_PROFILES[qualityChoice === 'auto' ? detectedLevel : qualityChoice];
viewer.applyProfile(display);
viewer.sky.setLiveDiffuse(display.skyLive);

const LIGHT_KEY = 'astra.light';
const light: LightSettings = { azimuth: 80, elevation: 10, exposure: 1 };
try {
  Object.assign(light, JSON.parse(storage.get(LIGHT_KEY) ?? '{}'));
} catch { /* réglages par défaut */ }

let backgroundParams = defaults(skyboxSpec) as unknown as SkyboxParams;
const ctx = { viewer, quality: () => display, exports: () => viewer.exportProfile, exposure: () => light.exposure, background: () => backgroundParams };
const planetEditor = new PlanetEditor(ctx);
const starEditor = new StarEditor(ctx);
const viewEditor = new ViewEditor(ctx);
const editors: Record<string, Editor> = {
  planet: planetEditor,
  star: starEditor,
  blackhole: new BlackholeEditor(ctx),
  galaxy: new GalaxyEditor(ctx),
  asteroids: new AsteroidsEditor(ctx),
  skybox: new SkyboxEditor(ctx),
  view: viewEditor,
};
// Objet d'une vue déplacé à la souris : comme un curseur des réglages.
viewEditor.onEdited = (params) => {
  states.view.params = params;
  markDirty();
  panels.view.set(params);
};

// ---------------------------------------------------------------- état (un objet en cours par type)

interface HistoryEntry { prompt: string; result: string; error: boolean }
interface State {
  id: string | null;
  name: string;
  params: Params;
  dirty: boolean;
  /** Tout juste tiré au hasard (dé), sans retouche depuis : un nouveau tirage ne demande pas confirmation. */
  rolled?: boolean;
  history: HistoryEntry[];
}
const states: Record<string, State> = Object.fromEntries(
  Object.values(editors).map((e) => [e.type, { id: null, name: e.texts.newName, params: defaults(e.spec), dirty: false, history: [] }]),
);
let editor: Editor = editors.planet;
const state = () => states[editor.type];

/**
 * Édition d'un astre « enfant » : une lune (affichée comme une planète dans l'onglet Planètes) ou un
 * compagnon d'étoile (onglet Étoiles, ou Trous noirs pour un trou noir). L'objet parent (et sa caméra)
 * attend ici, et reprend l'enfant modifié au retour. Un enfant ouvert dans un autre onglet que son
 * parent y remplace l'objet affiché, qui attend dans `displaced` et revient au retour.
 */
type ChildKind = 'moon' | 'companion';
interface ChildEdit {
  kind: ChildKind;
  parentType: string;
  childType: string;
  index: number;
  parent: { id: string | null; name: string; params: Params; dirty: boolean; history: HistoryEntry[] };
  displaced: State | null;
  camera: [number, number, number];
}
let childEdit: ChildEdit | null = null;
/** Un enfant est ouvert dans l'onglet `type`. */
const editingChild = (type = editor.type) => childEdit?.childType === type;
const PARENT_OF: Record<ChildKind, string> = { moon: 'planet', companion: 'star' };
/** Liste des enfants d'une fiche parente (lunes ou compagnons). */
const childrenOf = (kind: ChildKind, params: Params) =>
  (kind === 'moon' ? (params as unknown as PlanetParams).moons : (params as unknown as StarParams).companions) as { name: string; kind?: string; params: unknown }[];

// ---------------------------------------------------------------- recalcul du rendu

let bakeQueued: number | null = null;
let pendingDraft = true;
/** Regroupe les recalculs dans la prochaine image ; une demande en pleine résolution l'emporte. */
function scheduleBake(draft: boolean) {
  pendingDraft &&= draft;
  if (bakeQueued !== null) return;
  bakeQueued = requestAnimationFrame(() => {
    bakeQueued = null;
    const d = pendingDraft;
    pendingDraft = true;
    editor.update(state().params, d);
  });
}

// ---------------------------------------------------------------- lumière

const lightInputs = { azimuth: $<HTMLInputElement>('#light-az'), elevation: $<HTMLInputElement>('#light-el'), exposure: $<HTMLInputElement>('#light-exp') };
for (const [k, input] of Object.entries(lightInputs) as [keyof LightSettings, HTMLInputElement][]) {
  input.value = String(light[k]);
  input.addEventListener('input', () => {
    light[k] = Number(input.value);
    viewer.setLight(light);
    storage.set(LIGHT_KEY, JSON.stringify(light));
  });
}
viewer.setLight(light);

// ---------------------------------------------------------------- UI générale

const nameInput = $<HTMLInputElement>('#name');
const dirtyMark = $('#dirty');
let draftTimer: number | undefined;

const panels: Record<string, ControlsPanel> = {};
const moonSection = moonsSection(() => panels.planet, {
  create: (planet) => newMoon(planet, defaults(planetSpec) as unknown as PlanetParams, t('moon.defaultName', { n: planet.moons.length + 1 }), Math.floor(Math.random() * 100000)),
  edit: (i) => openChild('moon', i),
});
const companionSection = companionsSection(() => panels.star, {
  create: (star, kind) => {
    const n = star.companions.length + 1;
    const seed = Math.floor(Math.random() * 100000);
    return kind === 'star'
      ? newCompanion(star, 'star', defaults(starSpec) as unknown as StarParams, t('companion.defaultStar', { n }), seed)
      : newCompanion(star, 'blackhole', defaults(blackholeSpec) as unknown as BlackholeParams, t('companion.defaultBlackhole', { n }), seed);
  },
  edit: (i) => openChild('companion', i),
});
// Sections hors curseurs : lunes d'une planète, compagnons d'une étoile (absentes quand on édite un enfant).
const sections: Record<string, typeof moonSection> = { planet: moonSection, star: companionSection, view: sceneControlsSection(() => panels.view) };
for (const e of Object.values(editors)) {
  const section = sections[e.type];
  const extra = section ? (params: Params, change: (p: Params, k: ChangeKind, r?: boolean) => void) => (editingChild(e.type) ? null : section(params, change)) : undefined;
  panels[e.type] = new ControlsPanel(e.spec, (params, kind: ChangeKind) => {
    states[e.type].params = params;
    markDirty();
    clearTimeout(draftTimer);
    if (kind === 'input') {
      scheduleBake(true);
      draftTimer = window.setTimeout(() => scheduleBake(false), 300);
    } else scheduleBake(false);
  }, extra);
}

function markDirty(on = true) {
  state().dirty = on;
  // Toute modification (curseur, prompt, nom, chargement) fait de l'objet tiré un objet à soi.
  state().rolled = false;
  dirtyMark.classList.toggle('on', on);
}

function setObject(id: string | null, name: string, params: Params, dirty: boolean) {
  const s = state();
  s.id = id;
  s.name = name;
  s.params = sanitize(editor.spec, params);
  nameInput.value = name;
  panels[editor.type].set(s.params);
  markDirty(dirty);
  scheduleBake(false);
  highlightLibrary();
  if (editor.type === 'view') renderScene();
}

nameInput.addEventListener('input', () => {
  state().name = nameInput.value;
  markDirty();
  if (childEdit) renderChildBanner();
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

function confirmDiscard(type = editor.type) {
  // Enfant ouvert dans l'onglet de son parent : le parent, mis de côté, serait perdu lui aussi.
  const parentDirty = editingChild(type) && childEdit!.parentType === type && childEdit!.parent.dirty;
  if ((states[type].dirty || parentDirty) && !confirm(t('confirm.discard'))) return false;
  // On quitte l'objet affiché : l'édition de l'enfant en cours est abandonnée.
  if (editingChild(type)) {
    childEdit = null;
    renderChildBanner();
  }
  return true;
}

// ---------------------------------------------------------------- lunes et compagnons

/** Ouvre une lune ou un compagnon de l'objet affiché dans l'éditeur ; propose d'abord d'enregistrer le parent. */
async function openChild(kind: ChildKind, index: number) {
  const parentType = PARENT_OF[kind];
  if (editor.type !== parentType || childEdit) return;
  const s = state();
  const child = childrenOf(kind, s.params)[index];
  if (!child) return;
  if (s.dirty || s.id === null) {
    const choice = await choose(t(kind === 'moon' ? 'moon.saveFirst' : 'companion.saveFirst', { name: s.name }), [
      { value: 'save', label: t(kind === 'moon' ? 'moon.saveAndEdit' : 'companion.saveAndEdit'), primary: true },
      { value: 'edit', label: t('moon.editWithoutSaving') },
      { value: 'cancel', label: t('moon.cancel') },
    ]);
    if (choice === null || choice === 'cancel') return;
    if (choice === 'save' && !(await save())) return;
  }
  // Une lune est une planète ; un compagnon, une étoile ou un trou noir.
  const childType = kind === 'moon' ? 'planet' : child.kind!;
  const cam = viewer.camera.position;
  childEdit = {
    kind,
    parentType,
    childType,
    index,
    parent: { id: s.id, name: s.name, params: structuredClone(s.params), dirty: s.dirty, history: s.history },
    displaced: childType === parentType ? null : states[childType],
    camera: [cam.x, cam.y, cam.z],
  };
  if (childType === parentType) {
    s.history = [];
    setObject(null, child.name, child.params as Params, false);
  } else {
    states[childType] = { id: null, name: child.name, params: child.params as Params, dirty: false, history: [] };
    switchEditor(childType);
  }
  renderHistory();
  // L'enfant est affiché seul : on le regarde de près.
  viewer.camera.position.setLength({ planet: 4.2, star: 5.5, blackhole: 12 }[childType] ?? 5);
  viewer.controls.update();
  renderChildBanner();
}

/** Revient au parent, avec l'enfant tel qu'il a été modifié. */
function closeChild() {
  if (!childEdit) return;
  const { kind, parentType, childType, parent, index, displaced, camera } = childEdit;
  const child = states[childType];
  const params = structuredClone(parent.params);
  const item = childrenOf(kind, params)[index];
  if (item) {
    item.name = child.name.trim() || item.name;
    item.params = structuredClone(child.params);
  }
  const changed = child.dirty;
  childEdit = null;
  // L'objet que l'enfant avait remplacé dans son onglet y revient.
  if (displaced) states[childType] = displaced;
  if (editor.type !== parentType) switchEditor(parentType);
  state().history = parent.history;
  setObject(parent.id, parent.name, params, parent.dirty || changed);
  viewer.camera.position.set(...camera);
  viewer.controls.update();
  renderHistory();
  renderChildBanner();
}

function renderChildBanner() {
  const banner = $('#moon-banner');
  banner.hidden = !(childEdit && editingChild());
  if (banner.hidden || !childEdit) return;
  const name = state().name;
  const parent = childEdit.parent.name;
  banner.replaceChildren(
    Object.assign(document.createElement('span'), {
      textContent: childEdit.kind === 'moon' ? t('moon.banner', { moon: name, planet: parent }) : t('companion.banner', { name, star: parent }),
    }),
  );
  const back = Object.assign(document.createElement('button'), { className: 'primary small', textContent: t('moon.back', { planet: parent }) });
  back.addEventListener('click', closeChild);
  banner.append(back);
}

// Clic sur une lune ou un compagnon dans la vue : il s'ouvre dans l'éditeur (un glissement fait tourner la caméra).
{
  const canvas = viewer.renderer.domElement;
  let down: { x: number; y: number; time: number } | null = null;
  const childUnder = (e: PointerEvent): { kind: ChildKind; index: number } | null => {
    if (childEdit) return null;
    const index =
      editor.type === 'planet' ? planetEditor.moonAt(e.clientX, e.clientY) : editor.type === 'star' ? starEditor.companionAt(e.clientX, e.clientY) : -1;
    return index >= 0 ? { kind: editor.type === 'planet' ? 'moon' : 'companion', index } : null;
  };
  canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, time: performance.now() }));
  canvas.addEventListener('pointerup', (e) => {
    const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5 && performance.now() - down.time < 400;
    down = null;
    if (!click) return;
    const hit = childUnder(e);
    if (hit) openChild(hit.kind, hit.index);
  });
  canvas.addEventListener('pointermove', (e) => {
    // Vues : le curseur est celui de l'outil de déplacement.
    if (e.buttons || editor.type === 'view') return;
    const hit = childUnder(e);
    canvas.style.cursor = hit ? 'pointer' : '';
    canvas.title = hit ? t(hit.kind === 'moon' ? 'moon.clickToEdit' : 'companion.clickToEdit') : '';
  });
}

// ---------------------------------------------------------------- changement de type d'objet

const modeButtons = document.querySelectorAll<HTMLButtonElement>('.modes button[data-type]');

function showEditorUi() {
  for (const b of modeButtons) b.classList.toggle('active', b.dataset.type === editor.type);
  $('#new').textContent = editor.texts.newButton;
  $<HTMLTextAreaElement>('#prompt').placeholder = editor.texts.placeholder;
  $('#background-row').hidden = !editor.usesBackground;
  $('#prompt-hint').hidden = editor.type !== 'view';
  $('#randomize').hidden = editor.type === 'view';
  $('#scene-panel').hidden = editor.type !== 'view';
  if (editor.type === 'view') syncScene();
  autocomplete.close();
  if (editor.type === 'view') refreshCatalog();
  for (const row of document.querySelectorAll<HTMLElement>('.light-dir')) row.hidden = !editor.usesLightDirection;
  // Sans direction de la lumière, le panneau ne contient que l'exposition : il en prend le nom.
  $('.light summary').textContent = t(editor.usesLightDirection ? 'stage.light' : 'stage.exposure');
  $('.tab[data-tab="manual"]').replaceChildren(panels[editor.type].el);
  buildExportMenu();
  renderHistory();
  renderChildBanner();
}

function switchEditor(type: string) {
  // Quitter l'onglet d'un enfant (lune, compagnon) le rend à son parent. Resté en attente, il
  // empêchait d'en ouvrir un autre ailleurs : « Modifier » une lune était sans effet (signalé par Hugo).
  if (childEdit && type !== childEdit.childType) closeChild();
  if (type === editor.type) return;
  editor.deactivate();
  editor = editors[type];
  showEditorUi();
  // Les vues pilotent elles-mêmes la lumière : on rétablit celle du panneau en changeant d'onglet.
  viewer.setLight(light);
  editor.activate();
  const s = state();
  setObject(s.id, s.name, s.params, s.dirty);
  refreshLibrary();
}
for (const b of modeButtons) b.addEventListener('click', () => switchEditor(b.dataset.type!));

// ---------------------------------------------------------------- bibliothèque

/** Objets de l'onglet affiché (dernière lecture), recherche et sélection multiple. */
let libraryEntries: LibraryEntry[] = [];
let libraryType = '';
const librarySearch = $<HTMLInputElement>('#library-search');
let selecting = false;
let selected = new Set<string>();
/** Dernier objet coché : Maj+clic sélectionne la plage jusqu'à lui. */
let selectAnchor: string | null = null;

async function refreshLibrary() {
  const type = editor.type;
  let library: LibraryEntry[] = [];
  try {
    library = await api.list(type);
  } catch (e) {
    toast(t('library.unavailable', { error: (e as Error).message }), true);
  }
  if (type !== editor.type) return; // l'utilisateur a changé d'onglet entre-temps
  // Autre onglet : recherche et sélection repartent de zéro.
  if (type !== libraryType) {
    libraryType = type;
    librarySearch.value = '';
    setSelecting(false);
  }
  libraryEntries = library;
  // Les objets supprimés ailleurs sortent de la sélection.
  selected = new Set([...selected].filter((id) => library.some((e) => e.id === id)));
  renderLibrary();
}

/** Liste affichée : objets dont le nom correspond à la recherche. */
function visibleEntries() {
  return filterByName(libraryEntries, librarySearch.value);
}

function renderLibrary() {
  const type = libraryType;
  if (!type) return;
  const list = $('#library-list');
  list.replaceChildren();
  list.classList.toggle('selecting', selecting);
  const shown = visibleEntries();
  if (!libraryEntries.length) {
    list.append(Object.assign(document.createElement('li'), { className: 'empty', textContent: editor.texts.empty }));
  } else if (!shown.length) {
    list.append(Object.assign(document.createElement('li'), { className: 'empty', textContent: t('library.noMatch') }));
  }
  for (const entry of shown) {
    const li = document.createElement('li');
    li.dataset.id = entry.id;
    li.classList.toggle('selected', selected.has(entry.id));
    const img = entry.thumb ? Object.assign(document.createElement('img'), { src: entry.thumb, alt: '' }) : Object.assign(document.createElement('div'), { className: 'noimg' });
    const name = Object.assign(document.createElement('span'), { className: 'lib-name', textContent: entry.name, title: entry.name });
    if (selecting) {
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'lib-check', checked: selected.has(entry.id), tabIndex: -1 });
      box.setAttribute('aria-label', entry.name);
      li.append(box, img, name);
    } else {
      const del = Object.assign(document.createElement('button'), { className: 'del', textContent: '×', title: t('library.delete') });
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(t('library.confirmDelete', { name: entry.name }))) return;
        await removeEntries(type, [entry.id]);
      });
      li.append(img, name, del);
    }
    li.addEventListener('click', async (e) => {
      if (selecting) {
        selected = toggleSelection(selected, shown.map((x) => x.id), entry.id, selectAnchor, e.shiftKey);
        selectAnchor = entry.id;
        renderLibrary();
        return;
      }
      if (entry.id === state().id || !confirmDiscard()) return;
      try {
        const item = await api.load(type, entry.id);
        state().history = [];
        renderHistory();
        setObject(item.id, item.name, item.params as Params, false);
        if (type === 'view') syncScene();
      } catch (err) {
        toast((err as Error).message, true);
      }
    });
    list.append(li);
  }
  renderSelectionBar();
  highlightLibrary();
}

function setSelecting(on: boolean) {
  selecting = on;
  selected = new Set();
  selectAnchor = null;
  $('#library-select').classList.toggle('active', on);
  $('#library-select').textContent = t(on ? 'library.selectDone' : 'library.select');
}

function renderSelectionBar() {
  $('#library-selection').hidden = !selecting;
  $('#library-select').textContent = t(selecting ? 'library.selectDone' : 'library.select');
  $('#library-count').textContent = t('library.selectedCount', { n: selected.size });
  const shown = visibleEntries();
  const all = shown.length > 0 && shown.every((e) => selected.has(e.id));
  $('#library-all').textContent = t(all ? 'library.selectNone' : 'library.selectAll');
  $<HTMLButtonElement>('#library-all').disabled = !shown.length;
  $<HTMLButtonElement>('#library-delete').disabled = !selected.size;
}

/** Supprime des objets de la bibliothèque et répercute la suppression partout (fond, vues, catalogue). */
async function removeEntries(type: string, ids: string[]) {
  let failed = 0;
  for (const id of ids) {
    try {
      await api.remove(type, id);
      if (states[type].id === id) states[type].id = null;
      libraryChanged(type, id, null);
    } catch {
      failed++;
    }
  }
  if (failed) toast(t('library.deleteFailed', { n: failed }), true);
  else if (ids.length > 1) toast(t('library.deletedMany', { n: ids.length }));
  await refreshLibrary();
  refreshCatalog();
}

librarySearch.addEventListener('input', () => renderLibrary());
librarySearch.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    librarySearch.value = '';
    renderLibrary();
  }
});
$('#library-select').addEventListener('click', () => {
  setSelecting(!selecting);
  renderLibrary();
});
$('#library-all').addEventListener('click', () => {
  const shown = visibleEntries();
  const all = shown.every((e) => selected.has(e.id));
  // Seulement les objets affichés : la recherche restreint la sélection.
  for (const e of shown) {
    if (all) selected.delete(e.id);
    else selected.add(e.id);
  }
  renderLibrary();
});
$('#library-delete').addEventListener('click', async () => {
  const ids = [...selected];
  if (!ids.length || !confirm(t('library.confirmDeleteMany', { n: ids.length }))) return;
  await removeEntries(libraryType, ids);
  setSelecting(false);
  renderLibrary();
});

function highlightLibrary() {
  for (const li of document.querySelectorAll<HTMLElement>('#library-list li')) li.classList.toggle('current', li.dataset.id === state().id);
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

/** Enregistre l'objet affiché ; renvoie vrai si c'est fait. */
async function save(): Promise<boolean> {
  if (editingChild()) closeChild();
  const s = state();
  const type = editor.type;
  const name = s.name.trim() || t('library.untitled');
  const id = s.id ?? `${slug(name)}-${Math.random().toString(36).slice(2, 6)}`;
  try {
    const thumbnail = await blobToDataUrl(await viewer.capture(256, 256));
    await api.save(type, id, { name, params: s.params, thumbnail });
    s.id = id;
    markDirty(false);
    toast(t('library.saved', { name }));
    refreshLibrary();
    refreshCatalog();
    libraryChanged(type, id, s.params);
    return true;
  } catch (e) {
    toast(t('library.saveFailed', { error: (e as Error).message }), true);
    return false;
  }
}

/**
 * Enregistre une copie de l'objet affiché sous un autre nom : la copie (nouvel identifiant) devient
 * l'objet affiché, l'original reste tel qu'il est dans la bibliothèque. Les retouches non
 * enregistrées vont dans la copie. Pendant l'édition d'une lune ou d'un compagnon, c'est le parent
 * qui est copié (avec elle).
 */
async function saveCopy(): Promise<boolean> {
  if (editingChild()) closeChild();
  const s = state();
  const base = s.name.trim() || t('library.untitled');
  const name = await askText(t('library.copyPrompt'), t('library.copyName', { name: base }), { ok: t('library.copySave'), cancel: t('moon.cancel') });
  if (name === null) return false;
  s.id = null;
  s.name = name;
  nameInput.value = name;
  return save();
}

$('#save').addEventListener('click', save);
const saveMenu = $('#save-menu');
$('#save-more').addEventListener('click', (e) => {
  e.stopPropagation();
  saveMenu.hidden = !saveMenu.hidden;
});
document.addEventListener('click', () => (saveMenu.hidden = true));
$('#save-copy').addEventListener('click', () => {
  saveMenu.hidden = true;
  saveCopy();
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (e.shiftKey) saveCopy();
    else save();
  }
});
window.addEventListener('beforeunload', (e) => {
  if (Object.values(states).some((s) => s.dirty) || childEdit?.parent.dirty) e.preventDefault();
});

$('#new').addEventListener('click', () => {
  if (!confirmDiscard()) return;
  state().history = [];
  renderHistory();
  setObject(null, editor.texts.newName, defaults(editor.spec), false);
});

// ---------------------------------------------------------------- fond des planètes

const BACKGROUND_KEY = 'astra.background';
const backgroundSelect = $<HTMLSelectElement>('#background');

async function refreshBackgrounds() {
  let skies: LibraryEntry[] = [];
  try {
    skies = await api.list('skybox');
  } catch { /* fond par défaut seulement */ }
  const current = storage.get(BACKGROUND_KEY) ?? '';
  backgroundSelect.replaceChildren(new Option(t('stage.defaultSky'), ''));
  for (const s of skies) backgroundSelect.add(new Option(s.name, s.id, false, s.id === current));
  if (current && !skies.some((s) => s.id === current)) storage.set(BACKGROUND_KEY, '');
}

async function applyBackground(id: string) {
  let params: Params = defaults(skyboxSpec);
  if (id) {
    try {
      params = (await api.load('skybox', id)).params as Params;
    } catch {
      id = '';
    }
  }
  storage.set(BACKGROUND_KEY, id);
  backgroundParams = params as unknown as SkyboxParams;
  if (editor.usesBackground) {
    viewer.sky.update(backgroundParams, display.skyPanorama);
    editor.backgroundChanged?.();
  }
}
backgroundSelect.addEventListener('change', () => applyBackground(backgroundSelect.value));

/**
 * Un objet de la bibliothèque vient d'être enregistré (`params`) ou supprimé (`null`) : on le répercute
 * partout où il sert. Le fond des autres onglets est une copie lue au moment du choix : sans cela, il restait
 * l'ancienne version de la skybox. Les vues, elles, reprennent leurs copies à l'affichage (`syncScene`).
 */
function libraryChanged(type: string, id: string, params: Params | null) {
  if (type !== 'skybox') return;
  refreshBackgrounds();
  if (id !== (storage.get(BACKGROUND_KEY) ?? '')) return;
  if (!params) {
    applyBackground('');
    return;
  }
  backgroundParams = structuredClone(params) as unknown as SkyboxParams;
  if (editor.usesBackground) {
    viewer.sky.update(backgroundParams, display.skyPanorama);
    editor.backgroundChanged?.();
  }
}

// ---------------------------------------------------------------- export

const exportMenu = $('#export-menu');
$('#export-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  exportMenu.hidden = !exportMenu.hidden;
});
document.addEventListener('click', () => (exportMenu.hidden = true));

function buildExportMenu() {
  exportMenu.replaceChildren();
  for (const o of [...editor.exports, { id: 'json', label: t('export.json'), desktopOnly: false }]) {
    if (o.desktopOnly && mobile) continue;
    const btn = Object.assign(document.createElement('button'), { textContent: o.label });
    btn.dataset.export = o.id;
    btn.addEventListener('click', () => runExport(o.id, o.label));
    exportMenu.append(btn);
  }
}

async function runExport(id: string, label: string) {
  exportMenu.hidden = true;
  const s = state();
  try {
    if (id === 'json') {
      const json = JSON.stringify({ type: editor.type, name: s.name, version: editor.spec.version, params: s.params }, null, 2);
      return download(new Blob([json], { type: 'application/json' }), `${fileName(s.name)}.json`);
    }
    const { blob, filename } = await busy(`${label}…`, () => editor.export(id, s.name, s.params));
    download(blob, filename);
  } catch (e) {
    toast(t('export.failed', { error: (e as Error).message }), true);
  }
}

// ---------------------------------------------------------------- prompt

const modelSelect = $<HTMLSelectElement>('#model');
const SOURCE_KEY = 'astra.aiSource';
/** Modèle choisi, mémorisé par source (`astra.model.claude`…). */
const modelKey = (source: AiSourceId) => `astra.model.${source}`;
let llmAvailable = true;
let installState: InstallState = null;
let lastLlm: LlmStatus = { providers: [] };
/** Source de l'IA : une seule à la fois (Local, Claude ou ChatGPT), choisie par onglets. */
let aiSource = AI_SOURCES.find((s) => s.id === storage.get(SOURCE_KEY))?.id ?? null;
let keys: Record<HostedProvider, KeyInfo> | null = null;
const aiSetup = new AiSetup($('#ai-setup'), {
  retry: () => refreshLlm(),
  install: () => installModel(),
  openManual: () => $<HTMLButtonElement>('.tabs button[data-tab="manual"]').click(),
  useHosted: (provider) => pickSource(provider),
});

function pickSource(id: AiSourceId) {
  aiSource = id;
  storage.set(SOURCE_KEY, id);
  renderAi();
}

/** Source affichée : toujours l'IA locale en démo (celle de l'hôte). */
const currentSource = (): AiSourceId => (session.demo ? 'ollama' : (aiSource ?? 'ollama'));

/** Onglets, puis selon la source : modèles, encart « sans IA » (locale) ou clé (hébergée). */
function renderAi() {
  const source = currentSource();
  const tabs = $('#ai-source-tabs');
  tabs.hidden = session.demo;
  renderSourceTabs(tabs, source, pickSource);
  const provider = lastLlm.providers.find((p) => p.id === source);
  llmAvailable = !!provider?.available;

  modelSelect.replaceChildren();
  const saved = storage.get(modelKey(source));
  for (const m of provider?.available ? provider.models : []) {
    modelSelect.add(new Option(m, `${source}:${m}`, false, saved ? saved === m : m === provider!.defaultModel));
  }
  $<HTMLButtonElement>('#edit').disabled = !llmAvailable;
  $('.tab[data-tab="prompt"]').classList.toggle('no-ai', !llmAvailable);
  $('#ai-note').textContent = source === 'ollama' ? t('ai.note.local') : t('ai.note.paid', { company: companyOf(source) });

  const keyBox = $('#ai-key');
  keyBox.hidden = source === 'ollama';
  if (source !== 'ollama') {
    renderKeyForm(keyBox, source, keys?.[source], refreshLlm);
  }
  renderAiSetup();
}

function renderAiSetup() {
  // L'encart « sans IA » ne concerne que l'IA locale ; une IA hébergée sans clé montre le champ de la clé.
  const show = !llmAvailable && currentSource() === 'ollama';
  $('#ai-setup').hidden = !show;
  if (show) aiSetup.render(lastLlm.providers.find((p) => p.id === 'ollama'), installState, session.demo);
}

async function installModel() {
  installState = { progress: 0 };
  renderAiSetup();
  try {
    await api.pull((p) => {
      if (p.total) installState = { progress: (p.completed ?? 0) / p.total };
      renderAiSetup();
    });
    installState = null;
    await refreshLlm();
    if (llmAvailable) toast(t('ai.installed'));
  } catch (e) {
    installState = { error: (e as Error).message };
    renderAiSetup();
  }
}

async function refreshLlm() {
  try {
    lastLlm = await api.llmStatus();
  } catch {
    lastLlm = { providers: [] };
  }
  if (!session.demo) keys = await api.keys().catch(() => null);
  // Premier lancement : l'IA locale si elle marche, sinon une IA hébergée déjà configurée.
  if (!aiSource) {
    const ready = lastLlm.providers.find((p) => p.id === 'ollama' && p.available) ?? lastLlm.providers.find((p) => p.available);
    aiSource = (ready?.id as AiSourceId | undefined) ?? 'ollama';
  }
  if (!installState || 'error' in installState) renderAi();
}
// Ollama installé ou lancé pendant que la page était en arrière-plan : on revérifie au retour.
window.addEventListener('focus', () => {
  if (!llmAvailable && currentSource() === 'ollama' && !(installState && 'progress' in installState)) refreshLlm();
});
modelSelect.addEventListener('change', () => storage.set(modelKey(currentSource()), modelSelect.value.slice(modelSelect.value.indexOf(':') + 1)));

function renderHistory() {
  const ol = $('#history');
  ol.replaceChildren();
  for (const h of state().history) {
    const li = document.createElement('li');
    li.className = h.error ? 'err' : '';
    li.append(Object.assign(document.createElement('b'), { textContent: h.prompt }), document.createElement('br'), h.result);
    ol.prepend(li);
  }
}

async function runPrompt() {
  const prompt = $<HTMLTextAreaElement>('#prompt').value.trim();
  if (!prompt) return toast(t('panel.emptyPrompt'), true);
  const [provider, ...rest] = modelSelect.value.split(':');
  const model = rest.join(':');
  const type = editor.type;
  const s = state();
  const history = s.history.filter((h) => !h.error).slice(-HISTORY_LENGTH).map((h) => h.prompt);
  const t0 = performance.now();
  try {
    const ed = editors[type];
    const res = await busy(t('panel.editing', { model }), () =>
      ed.prompt
        ? ed.prompt({ prompt, provider, model, current: { name: s.name, params: s.params }, history }, (text) => ($('#busy-text').textContent = text))
        : api.generate({
            type,
            prompt,
            provider,
            model,
            current: { name: s.name, params: s.params },
            history,
            randomizeSeed: s.id === null && !s.dirty && !childEdit,
            nameIsPlaceholder: s.name === ed.texts.newName,
          }),
    );
    const secs = ((performance.now() - t0) / 1000).toFixed(0);
    s.history.push({ prompt, result: t('panel.result', { name: res.name, secs }), error: false });
    if (type === editor.type) {
      setObject(s.id, res.name, res.params as Params, true);
      if (type === 'view') syncScene();
      renderHistory();
    }
    $<HTMLTextAreaElement>('#prompt').value = '';
  } catch (e) {
    s.history.push({ prompt, result: (e as Error).message, error: true });
    if (type === editor.type) renderHistory();
  }
  if (session.demo) refreshSession();
}

$('#edit').addEventListener('click', runPrompt);

// Dé : nouvel objet tiré au hasard (valeurs plausibles), non enregistré.
$('#randomize').addEventListener('click', () => {
  // Un objet tout juste tiré et pas retouché peut être remplacé sans confirmation.
  const rolled = !!state().rolled;
  if (editingChild()) {
    if (state().dirty && !rolled && !confirm(t('confirm.discard'))) return;
    setObject(null, state().name, randomize(editor.spec, Math.random), true);
    state().rolled = true;
    return;
  }
  if (editor.type === 'view' || (!rolled && !confirmDiscard())) return;
  // Nouvel objet (non enregistré) : il ne remplace pas l'objet de la bibliothèque d'où l'on vient.
  state().history = [];
  renderHistory();
  setObject(null, editor.texts.newName, randomize(editor.spec, Math.random), true);
  state().rolled = true;
});

// ---------------------------------------------------------------- scène d'une vue

/**
 * Originaux des objets d'une vue (clé « type/id ») : null = supprimé de la bibliothèque.
 * Les objets d'une vue sont des copies ; ce panneau montre leur écart avec les originaux.
 */
const originals = new Map<string, { params: unknown; updatedAt: string } | null>();
type SceneItem = { type: string; name: string; params: Params } & SourceLink;

/** Le fond (index -1) et les éléments de la vue affichée, dans une copie modifiable de sa fiche. */
function sceneItems(p: ViewParams): SceneItem[] {
  return [{ ...p.scene.skybox, type: 'skybox' }, ...p.scene.elements];
}
function sceneTarget(p: ViewParams, index: number): SceneItem {
  return index < 0 ? (p.scene.skybox as SceneItem & { type?: string }) : (p.scene.elements[index] as SceneItem);
}
const typeOf = (index: number, p: ViewParams) => (index < 0 ? 'skybox' : p.scene.elements[index].type);
const statusOf = (item: SceneItem) => linkStatus(item, item.sourceId ? originals.get(`${item.type}/${item.sourceId}`) : null);

const scenePanel = new ScenePanel($('#scene-panel'), {
  save: (i) => saveSceneItems([i]),
  revert: (i) => revertSceneItem(i),
  open: (i) => openSceneItem(i),
  add: async (anchor) => {
    if (addMenu.isOpen) return addMenu.close();
    await refreshCatalog();
    addMenu.open(anchor, catalog);
  },
  remove: (i) => {
    const next = structuredClone(states.view.params) as unknown as ViewParams;
    removeElement(next.scene, i);
    setObject(states.view.id, states.view.name, next as unknown as Params, true);
  },
  saveAll: () => {
    const p = state().params as unknown as ViewParams;
    saveSceneItems(sceneItems(p).map((it, k) => (SAVABLE.includes(statusOf(it)) ? k - 1 : null)).filter((k): k is number => k !== null));
  },
});

function renderScene() {
  if (editor.type !== 'view') return;
  const p = states.view.params as unknown as ViewParams;
  const rows: SceneRow[] = sceneItems(p).map((item, k) => ({
    index: k - 1,
    type: item.type,
    name: item.name,
    status: statusOf(item),
    thumb: item.sourceId && originals.get(`${item.type}/${item.sourceId}`) ? `/api/library/${item.type}/${item.sourceId}/thumb.png` : null,
  }));
  scenePanel.render(rows);
}

/**
 * Relit les originaux des objets de la vue, puis reprend automatiquement ceux qui ont changé
 * dans la bibliothèque sans avoir été retouchés dans la vue.
 */
async function syncScene() {
  const p = states.view.params as unknown as ViewParams;
  await Promise.all(
    sceneItems(p)
      .filter((it) => it.sourceId)
      .map(async (it) => {
        const key = `${it.type}/${it.sourceId}`;
        try {
          const item = await api.load(it.type, it.sourceId!);
          originals.set(key, { params: item.params, updatedAt: item.updatedAt });
        } catch (e) {
          if ((e as { status?: number }).status === 404) originals.set(key, null);
        }
      }),
  );
  if (editor.type !== 'view') return;
  const next = structuredClone(states.view.params) as unknown as ViewParams;
  const updated: string[] = [];
  sceneItems(next).forEach((it, k) => {
    if (statusOf(it) !== 'outdated') return;
    const o = originals.get(`${it.type}/${it.sourceId}`)!;
    const target = sceneTarget(next, k - 1);
    // Rayon changé dans l'original : l'objet garde sa distance, sa taille à l'écran suit.
    if (k > 0) next.scene.elements[k - 1].size = rescaledSize(it.type, target.params, o.params as Params, next.scene.elements[k - 1].size);
    Object.assign(target, { params: o.params, ...linkTo(it.sourceId!, o.updatedAt, o.params) });
    updated.push(it.name);
  });
  if (updated.length) {
    // Reprise automatique, pas une retouche : la vue garde son état « enregistrée » (rechargée, elle
    // reprendrait de même les originaux).
    setObject(states.view.id, states.view.name, next as unknown as Params, states.view.dirty);
    toast(t('scene.updated', { names: updated.join(', ') }));
  } else renderScene();
}

// Ajout à la main d'un objet de la bibliothèque ou d'une fiche exportée (sans passer par le prompt).
let importIntoView = false;
const addMenu = new AddMenu(
  async (entry) => {
    try {
      const item = await api.load(entry.type, entry.id);
      originals.set(`${item.type}/${item.id}`, { params: item.params, updatedAt: item.updatedAt });
      // Fiche validée comme dans la vue : la copie est identique à l'original (« bibliothèque »).
      const params = sanitize(editors[item.type].spec, item.params as Params);
      putInView(item.type, item.name, params, linkTo(item.id, item.updatedAt, params));
    } catch (e) {
      toast(t('scene.addFailed', { error: (e as Error).message }), true);
    }
  },
  () => {
    importIntoView = true;
    importInput.click();
  },
);

/** Met un objet dans la vue affichée : une skybox remplace le fond, un objet prend une place libre. */
function putInView(type: string, name: string, params: Params, link: SourceLink) {
  const next = structuredClone(states.view.params) as unknown as ViewParams;
  if (type === 'skybox') next.scene.skybox = { name, params, ...link };
  else {
    const i = addElement(next.scene, { type: type as ViewElement['type'], name, params, ...link });
    if (i < 0) return toast(t('scene.full', { max: VIEW_LIMITS.elements }), true);
    viewEditor.selectSoon(i);
  }
  setObject(states.view.id, states.view.name, next as unknown as Params, true);
  toast(t(type === 'skybox' ? 'scene.skyboxChanged' : 'scene.added', { name }));
}

/** Enregistre des objets de la vue dans la bibliothèque (met à jour l'original, ou crée l'objet). */
async function saveSceneItems(indices: number[]) {
  const next = structuredClone(states.view.params) as unknown as ViewParams;
  try {
    for (const i of indices) {
      const item = sceneTarget(next, i);
      const type = typeOf(i, next);
      const id = item.sourceId ?? `${slug(item.name)}-${Math.random().toString(36).slice(2, 6)}`;
      const saved = await api.save(type, id, { name: item.name, params: item.params });
      Object.assign(item, linkTo(saved.id, saved.updatedAt, saved.params));
      originals.set(`${type}/${saved.id}`, { params: saved.params, updatedAt: saved.updatedAt });
      libraryChanged(type, saved.id, saved.params as Params);
    }
    setObject(states.view.id, states.view.name, next as unknown as Params, true);
    toast(t('scene.saved', { n: indices.length }));
    refreshCatalog();
  } catch (e) {
    toast(t('library.saveFailed', { error: (e as Error).message }), true);
  }
}

/** Reprend la version de la bibliothèque pour un objet retouché dans la vue. */
function revertSceneItem(i: number) {
  const next = structuredClone(states.view.params) as unknown as ViewParams;
  const item = sceneTarget(next, i);
  const o = item.sourceId ? originals.get(`${typeOf(i, next)}/${item.sourceId}`) : null;
  if (!o) return;
  if (i >= 0) next.scene.elements[i].size = rescaledSize(typeOf(i, next), item.params, o.params as Params, next.scene.elements[i].size);
  Object.assign(item, { params: o.params, ...linkTo(item.sourceId!, o.updatedAt, o.params) });
  setObject(states.view.id, states.view.name, next as unknown as Params, true);
}

/**
 * Ouvre l'objet dans son onglet, tel qu'il est dans la vue, rattaché à son original : l'enregistrer
 * là-bas met à jour la bibliothèque, et la vue le reprend en y revenant.
 */
function openSceneItem(i: number) {
  const view = structuredClone(states.view.params) as unknown as ViewParams;
  const item = sceneTarget(view, i);
  const type = typeOf(i, view);
  if (!item.sourceId || !originals.get(`${type}/${item.sourceId}`)) return;
  if (!confirmDiscard(type)) return;
  // La copie est confiée à l'onglet : elle sera reprise automatiquement si l'original y est enregistré.
  item.sourceHash = paramsHash(item.params);
  states.view.params = view as unknown as Params;
  const differs = statusOf({ ...item, type } as SceneItem) !== 'linked';
  states[type].history = [];
  switchEditor(type);
  setObject(item.sourceId, item.name, item.params, differs);
}

// ---------------------------------------------------------------- autocomplétion (vues)

/** Objets citables dans le prompt d'une vue : toute la bibliothèque, sauf les vues elles-mêmes. */
const CITABLE_TYPES = ['planet', 'star', 'blackhole', 'galaxy', 'asteroids', 'skybox'];
let catalog: Suggestion[] = [];

async function refreshCatalog() {
  const lists = await Promise.all(CITABLE_TYPES.map((type) => api.list(type).catch(() => [] as LibraryEntry[])));
  catalog = lists.flat().map((e) => ({ id: e.id, type: e.type, name: e.name, thumb: e.thumb }));
}

const autocomplete = new Autocomplete(
  $<HTMLTextAreaElement>('#prompt'),
  () => catalog,
  () => editor.type === 'view',
  (type) => t(`type.${type}` as MessageKey),
  () => [t('autocomplete.open'), t('autocomplete.close')],
);
$<HTMLTextAreaElement>('#prompt').addEventListener('keydown', (e) => {
  // Entrée valide le prompt ; Maj+Entrée fait un saut de ligne. Pendant la saisie d'un caractère
  // composé (accent, IME), Entrée ne valide pas.
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !autocomplete.open) {
    e.preventDefault();
    runPrompt();
  }
});

// ---------------------------------------------------------------- import d'une fiche JSON

const importInput = $<HTMLInputElement>('#import-file');
$('#import-btn').addEventListener('click', () => importInput.click());
importInput.addEventListener('change', () => {
  const file = importInput.files?.[0];
  importInput.value = '';
  const into = importIntoView;
  importIntoView = false;
  if (file) importFile(file, into);
});
// Fenêtre de fichier fermée sans choix : le prochain import est un import ordinaire.
importInput.addEventListener('cancel', () => (importIntoView = false));

/** Charge une fiche exportée ({ type, name, version, params }) comme nouvel objet non enregistré. */
async function importFile(file: File, intoView = false) {
  try {
    let data: { type?: unknown; name?: unknown; version?: unknown; params?: unknown };
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error(t('import.notJson'));
    }
    const type = typeof data.type === 'string' ? data.type : editor.type;
    if (!editors[type]) throw new Error(t('import.unknownType', { type: String(data.type) }));
    if (!data.params || typeof data.params !== 'object') throw new Error(t('import.noParams'));
    const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 80) : file.name.replace(/\.json$/i, '');
    // Dans une vue, un objet importé peut y être ajouté plutôt qu'ouvert dans son onglet.
    if (editor.type === 'view' && type !== 'view') {
      const choice = intoView ? 'view' : await choose(t('import.whereTo', { name }), [
        { value: 'view', label: t('import.toView') },
        { value: 'tab', label: t('import.toTab', { type: t(`type.${type}` as MessageKey) }) },
        { value: 'cancel', label: t('moon.cancel') },
      ]);
      if (choice === 'view') {
        putInView(type, name, sanitize(editors[type].spec, data.params as Params), NO_LINK);
        return;
      }
      if (choice !== 'tab') return;
    }
    if (type !== editor.type) switchEditor(type);
    if (!confirmDiscard()) return;
    state().history = [];
    renderHistory();
    setObject(null, name, data.params as Params, true);
    toast(t('import.done', { name }));
    if (typeof data.version === 'number' && data.version > editor.spec.version) toast(t('import.newer'), true);
  } catch (e) {
    toast(t('import.failed', { error: (e as Error).message }), true);
  }
}

// Glisser-déposer une fiche sur la vue.
const stage = $('.stage');
const dropHint = $('#drop-hint');
const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
stage.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dropHint.hidden = false;
});
stage.addEventListener('dragleave', (e) => {
  if (!stage.contains(e.relatedTarget as Node)) dropHint.hidden = true;
});
stage.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dropHint.hidden = true;
  const file = e.dataTransfer!.files[0];
  if (file) importFile(file);
});

// ---------------------------------------------------------------- langue

function applyStaticTexts() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as MessageKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle as MessageKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria as MessageKey));
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder as MessageKey);
  renderLibrary();
}

const languageSelect = $<HTMLSelectElement>('#language');
for (const [code, def] of Object.entries(locales)) languageSelect.add(new Option(def.name, code, false, code === getLocale()));
languageSelect.addEventListener('change', () => {
  // Les objets encore nommés par défaut prennent le nom par défaut de la nouvelle langue.
  const oldNames = Object.fromEntries(Object.values(editors).map((e) => [e.type, e.texts.newName]));
  setLocale(languageSelect.value as Locale);
  for (const e of Object.values(editors)) {
    const s = states[e.type];
    if (s.name === oldNames[e.type]) s.name = e.texts.newName;
  }
  nameInput.value = state().name;
});

onLocaleChange(() => {
  applyStaticTexts();
  showEditorUi();
  for (const p of Object.values(panels)) p.refresh();
  refreshLibrary();
  refreshBackgrounds();
  refreshLlm();
});

// ---------------------------------------------------------------- perte de la carte graphique

// Le pilote a réinitialisé la carte : on ne relance rien tout seul (risque d'enchaînement jusqu'au
// plantage). L'utilisateur recharge quand il veut, en qualité basse.
viewer.onContextChange((lost) => {
  $('#gpu-lost').hidden = !lost;
  if (lost) storage.set(QUALITY_KEY, 'low');
});
$('#gpu-reload').addEventListener('click', () => location.reload());

// ---------------------------------------------------------------- qualité d'affichage

const qualitySelect = $<HTMLSelectElement>('#quality');
function fillQualitySelect() {
  // Première ligne (non sélectionnable) : ce sur quoi repose la détection.
  const how = gpuKnown
    ? t('quality.gpu', { gpu: gpuLabel(device.gpu) })
    : t('quality.measured', { ms: benchMs!.toFixed(1) });
  const info = new Option(how, '', false, false);
  info.disabled = true;
  qualitySelect.replaceChildren(info, new Option(t('quality.auto', { level: t(`quality.${detectedLevel}`) }), 'auto', false, qualityChoice === 'auto'));
  for (const level of QUALITY_LEVELS) qualitySelect.add(new Option(t(`quality.${level}`), level, false, qualityChoice === level));
  qualitySelect.title = `${t('quality.title')}\n${how}${device.gpu ? `\n${device.gpu}` : ''}`;
}

function applyQuality(choice: QualityLevel | 'auto') {
  qualityChoice = choice;
  storage.set(QUALITY_KEY, choice);
  display = DISPLAY_PROFILES[choice === 'auto' ? detectedLevel : choice];
  viewer.applyProfile(display);
  viewer.sky.setLiveDiffuse(display.skyLive);
  for (const e of Object.values(editors)) e.qualityChanged?.();
  // Réactive l'éditeur courant : fond, cubemap du trou noir et textures aux nouvelles tailles.
  editor.activate();
  scheduleBake(false);
}
qualitySelect.addEventListener('change', () => applyQuality(qualitySelect.value as QualityLevel | 'auto'));
onLocaleChange(fillQualitySelect);

// ---------------------------------------------------------------- démo sur invitation

let session: SessionInfo = { demo: false };

async function refreshSession() {
  try {
    session = await api.session();
  } catch {
    // Serveur injoignable : l'encart de l'IA le signale déjà.
  }
  renderDemoBadge();
}

/** Badge de l'invité : prompts restants aujourd'hui (détail et date d'expiration au survol). */
function renderDemoBadge() {
  const badge = $('#demo-badge');
  const g = session.guest;
  badge.hidden = !g;
  if (!g) return;
  const left = Math.max(0, g.prompts.limit - g.prompts.used);
  badge.textContent = t('demo.badge', { left });
  badge.title = t('demo.badgeTitle', {
    name: g.name,
    left,
    limit: g.prompts.limit,
    date: new Date(g.expiresAt).toLocaleString(getLocale(), { dateStyle: 'long', timeStyle: 'short' }),
  });
  badge.classList.toggle('empty', left === 0);
}
onLocaleChange(renderDemoBadge);

/** Démo sans invitation valide : écran d'accueil à la place de l'application. */
function showDemoGate() {
  const reason = new URLSearchParams(location.search).get('invite');
  const key = reason === 'expired' || reason === 'revoked' || reason === 'unknown' ? reason : 'none';
  $('#demo-gate-text').textContent = t(`demo.gate.${key}`);
  $('#demo-gate').hidden = false;
}

// ---------------------------------------------------------------- paramètres

const settingsMenu = new SettingsMenu($<HTMLButtonElement>('#settings-btn'), $('#settings-menu'), $('#theme'), $('#updates'));
onLocaleChange(() => settingsMenu.render());

// ---------------------------------------------------------------- dossier de la bibliothèque

const folderPanel = new LibraryFolderPanel($('#library-folder'), toast, () => {
  refreshLibrary();
  refreshCatalog();
  refreshBackgrounds();
});
onLocaleChange(() => folderPanel.render());

// ---------------------------------------------------------------- démarrage

fillQualitySelect();

applyStaticTexts();
await refreshSession();
if (session.demo && !session.guest) showDemoGate();
// Le motif du refus d'une invitation (`?invite=expired`) ne sert qu'une fois.
if (location.search.includes('invite=')) history.replaceState(null, '', location.pathname);
if (!session.demo || session.guest) {
  showEditorUi();
  editor.activate();
  setObject(null, state().name, state().params, false);
  refreshLibrary();
  if (!session.demo) folderPanel.refresh();
  refreshLlm();
  refreshBackgrounds().then(() => applyBackground(storage.get(BACKGROUND_KEY) ?? ''));
}

// Accès pour le débogage et les tests depuis la console.
Object.assign(window, {
  astra: {
    viewer,
    editors,
    get state() { return state(); },
    get planet() { return planetEditor.planet; },
    get moonEdit() { return childEdit?.kind === 'moon' ? childEdit : null; },
    get childEdit() { return childEdit; },
    openMoon: (i: number) => openChild('moon', i),
    closeMoon: closeChild,
    openChild,
    closeChild,
    setParams: (p: Params) => setObject(state().id, state().name, p, true),
    switchEditor,
    refreshCatalog,
    quality: () => ({ choice: qualityChoice, detected: detectedLevel, gpu: device.gpu, gpuKnown, benchMs, display, exports: viewer.exportProfile, render: viewer.renderInfo }),
    applyQuality,
    benchmark: () => benchmarkGpu(viewer.renderer),
    loseContext: () => viewer.renderer.getContext().getExtension('WEBGL_lose_context')?.loseContext(),
    sanitizePixels: (values: number[]) => Array.from(sanitizePixels(viewer.renderer, new Float32Array(values))),
  },
});
