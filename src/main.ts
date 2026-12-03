// Point d'entrée de l'interface : rendu, éditeurs (un par type d'objet), objet en cours de chaque
// onglet, et assemblage des modules de `src/app/` (bibliothèque, prompt, vues, lunes, import…).
// Ici ne vit que ce que tous partagent : l'onglet affiché, son objet, et `setObject` / `switchEditor`.

import { defaults, sanitize, type Params } from '../shared/spec.ts';
import { randomize } from '../shared/randomize.ts';
import { moonName, newMoon } from '../shared/moons.ts';
import { newCompanion } from '../shared/companions.ts';
import { starSpec, type StarParams } from '../shared/star.ts';
import { blackholeSpec, type BlackholeParams } from '../shared/blackhole.ts';
import { planetSpec, type PlanetParams } from '../shared/planet.ts';
import type { ViewParams } from '../shared/view.ts';
import { Viewer, readDeviceInfo, sanitizePixels, type LightSettings } from './render/viewer.ts';
import { DISPLAY_PROFILES, QUALITY_LEVELS, exportProfile, gpuLabel, gpuNameRecognized, resolveLevel, type QualityLevel } from './render/quality.ts';
import { benchmarkGpu } from './render/benchmark.ts';
import { ControlsPanel, type ChangeKind, type PaintHooks } from './ui/controls.ts';
import { moonsSection } from './ui/moonsPanel.ts';
import { companionsSection } from './ui/companionsPanel.ts';
import { sceneControlsSection } from './ui/sceneControls.ts';
import { LibraryFolderPanel } from './ui/libraryFolder.ts';
import { PhotoPanel, type ViewPhoto } from './ui/photoPanel.ts';
import { applyTheme, savedTheme, SettingsMenu } from './ui/settings.ts';
import { $, storage, toast } from './ui/dom.ts';
import type { Editor } from './editors/types.ts';
import { PlanetEditor } from './editors/planet.ts';
import { SkyboxEditor } from './editors/skybox.ts';
import { StarEditor } from './editors/star.ts';
import { BlackholeEditor } from './editors/blackhole.ts';
import { GalaxyEditor } from './editors/galaxy.ts';
import { AsteroidsEditor } from './editors/asteroids.ts';
import { ViewEditor } from './editors/view.ts';
import type { App, State } from './app/types.ts';
import { Undo } from './app/undo.ts';
import { applyIcons } from './ui/icons.ts';
import { Children } from './app/children.ts';
import { PaintTool } from './app/paint.ts';
import type { PaintLayer } from '../shared/paint.ts';
import { Library } from './app/library.ts';
import { Background } from './app/background.ts';
import { Scene } from './app/scene.ts';
import { Importer } from './app/importer.ts';
import { Prompt } from './app/prompt.ts';
import { Exports } from './app/exports.ts';
import { DemoSession } from './app/demo.ts';
import { Account, legalLinks } from './app/account.ts';
import { BUILD, watchForUpdates } from './ui/update.ts';
import { detectLocale, getLocale, locales, onLocaleChange, setLocale, t, type Locale, type MessageKey } from './i18n/index.ts';

const mobile = matchMedia('(max-width: 900px), (pointer: coarse)').matches;

// Thème avant tout affichage (pas d'éclair de l'autre thème au chargement).
applyTheme(savedTheme());
setLocale(detectLocale(), false);
$('#loading span').textContent = t('app.loading');

// ---------------------------------------------------------------- rendu et qualité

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

// Panneau « Lumière » (en bas à gauche de la vue), mémorisé.
const LIGHT_KEY = 'astra.light';
const DEFAULT_LIGHT: LightSettings = { azimuth: 80, elevation: 10, exposure: 1, color: '#ffffff' };
const light: LightSettings = { ...DEFAULT_LIGHT };
try {
  Object.assign(light, JSON.parse(storage.get(LIGHT_KEY) ?? '{}'));
} catch { /* réglages par défaut */ }
const lightInputs = { azimuth: '#light-az', elevation: '#light-el', exposure: '#light-exp' } as const;
for (const k of ['azimuth', 'elevation', 'exposure'] as const) {
  const input = $<HTMLInputElement>(lightInputs[k]);
  input.value = String(light[k]);
  input.addEventListener('input', () => {
    light[k] = Number(input.value);
    viewer.setLight(light);
    storage.set(LIGHT_KEY, JSON.stringify(light));
  });
}
// Couleur de la lumière : teinte la surface, les anneaux et l'atmosphère (blanc = lumière neutre).
const lightColor = $<HTMLInputElement>('#light-color');
if (/^#[0-9a-f]{6}$/i.test(light.color ?? '')) lightColor.value = light.color!;
else light.color = '#ffffff';
lightColor.addEventListener('input', () => {
  light.color = lightColor.value;
  viewer.setLight(light);
  storage.set(LIGHT_KEY, JSON.stringify(light));
});
viewer.setLight(light);
// « Réinitialiser » : direction, couleur et exposition par défaut.
$('#light-reset').addEventListener('click', () => {
  Object.assign(light, DEFAULT_LIGHT);
  for (const k of ['azimuth', 'elevation', 'exposure'] as const) $<HTMLInputElement>(lightInputs[k]).value = String(light[k]);
  lightColor.value = light.color!;
  viewer.setLight(light);
  storage.set(LIGHT_KEY, JSON.stringify(light));
});

// Panneau « Photo » (à côté de « Lumière ») : objectif et rendu de l'image, mémorisés.
const photo = new PhotoPanel($<HTMLDetailsElement>('#photo-panel'), viewer, $('#viewport'));
// Réglages photo propres à la vue affichée (`scene.photo`, enregistrés avec elle).
const viewScene = () => (states.view.params as unknown as ViewParams).scene;
const viewPhoto: ViewPhoto = {
  get: () => viewScene().photo,
  set: (s) => {
    if (s) viewScene().photo = s;
    else delete viewScene().photo;
    markDirty();
  },
};
/**
 * Les réglages photo de la vue ne passent ni par ses curseurs ni par l'outil de déplacement, qui renvoient
 * leur propre copie de la fiche : on y remet ceux de la vue.
 */
function keepViewPhoto(params: Params): Params {
  const scene = (params as unknown as ViewParams).scene;
  const own = viewScene().photo;
  if (own) scene.photo = own;
  else delete scene.photo;
  return params;
}

// ---------------------------------------------------------------- éditeurs et objet de chaque onglet

const ctx = { viewer, quality: () => display, exports: () => viewer.exportProfile, exposure: () => light.exposure, background: () => background.params };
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

const states: Record<string, State> = Object.fromEntries(
  Object.values(editors).map((e) => [e.type, { id: null, name: e.texts.newName, params: defaults(e.spec), dirty: false, history: [] }]),
);
let editor: Editor = editors.planet;
/** Pinceau sur les planètes (créé avec les modules, plus bas). */
let paintTool: PaintTool | null = null;
const state = () => states[editor.type];

let bakeQueued: number | null = null;
let pendingDraft = true;
/** Regroupe les recalculs du rendu dans la prochaine image ; une demande en pleine résolution l'emporte. */
function scheduleBake(draft: boolean) {
  pendingDraft &&= draft;
  if (bakeQueued !== null) return;
  bakeQueued = requestAnimationFrame(flushBake);
}

/** Calcul en attente fait tout de suite (avant une capture qui doit montrer l'objet affiché). */
function flushBake() {
  if (bakeQueued === null) return;
  cancelAnimationFrame(bakeQueued);
  bakeQueued = null;
  const d = pendingDraft;
  pendingDraft = true;
  // Comparaison en cours : l'« avant » reste affiché ; l'objet revient à la fin de la comparaison.
  if (comparing) return;
  editor.update(state().params, d);
}

const nameInput = $<HTMLInputElement>('#name');

// ---------------------------------------------------------------- annuler / rétablir, comparer

const undo = new Undo({
  apply: (_s, name, params, dirty) => setObject(state().id, name, params, dirty),
  changed: () => renderUndo(),
});
const undoButton = $<HTMLButtonElement>('#undo');
const redoButton = $<HTMLButtonElement>('#redo');
const compareButton = $<HTMLButtonElement>('#compare');
const compareBadge = $('#compare-badge');
applyIcons($('#undo-tools'));

/** Boutons ↶ ↷ et « Avant / après », historique (prompts annulés, « revenir avant ce prompt »). */
function renderUndo() {
  const s = state();
  undoButton.disabled = !undo.canUndo(s);
  redoButton.disabled = !undo.canRedo(s);
  compareButton.disabled = !undo.canCompare(s);
  prompt.renderHistory();
}

/** Comparaison avant / après : l'objet d'avant le dernier prompt est affiché tant qu'on maintient. */
let comparing = false;
function startCompare() {
  if (comparing) return;
  const ref = undo.reference(state());
  if (!ref) return;
  comparing = true;
  editor.update(sanitize(editor.spec, ref.params), false);
  compareBadge.textContent = ref.prompt ? t('undo.beforeThis', { prompt: ref.prompt }) : t('undo.before');
  compareBadge.hidden = false;
  compareButton.classList.add('active');
}
function endCompare() {
  if (!comparing) return;
  comparing = false;
  compareBadge.hidden = true;
  compareButton.classList.remove('active');
  editor.update(state().params, false);
}

function markDirty(on = true) {
  // Toute retouche met fin à la comparaison (on retouche l'objet, pas son « avant »).
  endCompare();
  state().dirty = on;
  // Toute modification (curseur, prompt, nom, chargement) fait de l'objet tiré un objet à soi.
  state().rolled = false;
  $('#dirty').classList.toggle('on', on);
  undo.touched(state());
}

function setObject(id: string | null, name: string, params: Params, dirty: boolean) {
  const s = state();
  s.id = id;
  s.name = name;
  s.params = sanitize(editor.spec, params);
  nameInput.value = name;
  panels[editor.type].set(s.params);
  if (editor.type === 'view') photo.syncView();
  markDirty(dirty);
  scheduleBake(false);
  library.highlight();
  scene.render();
  renderUndo();
  paintTool?.objectChanged();
}

function confirmDiscard(type = editor.type) {
  // Enfant ouvert dans l'onglet de son parent : le parent, mis de côté, serait perdu lui aussi.
  if ((states[type].dirty || children.parentDirty(type)) && !confirm(t('confirm.discard'))) return false;
  // On quitte l'objet affiché : l'édition de l'enfant en cours est abandonnée.
  children.abandon(type);
  return true;
}

function resetHistory() {
  // Les retouches en attente vont dans la pile de l'objet qu'on quitte (le dé peut y revenir).
  undo.commit(state());
  state().history = [];
  prompt.renderHistory();
}

const modeButtons = document.querySelectorAll<HTMLButtonElement>('.modes button[data-type]');

/** Interface propre à l'onglet affiché. */
function showEditorUi() {
  for (const b of modeButtons) b.classList.toggle('active', b.dataset.type === editor.type);
  const view = editor.type === 'view';
  $('#new').textContent = editor.texts.newButton;
  $<HTMLTextAreaElement>('#prompt').placeholder = editor.texts.placeholder;
  $('#background-row').hidden = !editor.usesBackground;
  $('#prompt-hint').hidden = !view;
  $('#randomize').hidden = view;
  // Gardé avant de remplacer le contenu du mode manuel, qui peut le contenir (il en sort du document).
  const scenePanel = $('#scene-panel');
  scenePanel.hidden = !view;
  scene.autocomplete.close();
  if (view) {
    scene.sync();
    scene.refreshCatalog();
  }
  for (const row of document.querySelectorAll<HTMLElement>('.light-dir')) row.hidden = !editor.usesLightDirection;
  // Sans direction de la lumière, le panneau ne contient que l'exposition : il en prend le nom.
  $('.light summary').textContent = t(editor.usesLightDirection ? 'stage.light' : 'stage.exposure');
  photo.setContext(view ? viewPhoto : null);
  $('.tab[data-tab="manual"]').replaceChildren(panels[editor.type].el);
  placeScenePanel(scenePanel);
  exportMenu.render();
  prompt.renderHistory();
  children.renderBanner();
}

function switchEditor(type: string) {
  // Quitter l'onglet d'un enfant (lune, compagnon) le rend à son parent. Resté en attente, il
  // empêchait d'en ouvrir un autre ailleurs : « Modifier » une lune était sans effet (signalé par Hugo).
  if (children.current && type !== children.current.childType) children.close();
  if (type === editor.type) return;
  endCompare();
  paintTool?.stop();
  editor.deactivate();
  editor = editors[type];
  showEditorUi();
  // Les vues pilotent elles-mêmes la lumière : on rétablit celle du panneau en changeant d'onglet.
  viewer.setLight(light);
  editor.activate();
  const s = state();
  setObject(s.id, s.name, s.params, s.dirty);
  library.refresh();
}

let catalogTimer: number | undefined;
/**
 * Un objet de la bibliothèque vient d'être enregistré (`params`) ou supprimé (`null`) : on le répercute
 * partout où il sert. Le fond des autres onglets est une copie lue au moment du choix ; les vues, elles,
 * reprennent leurs copies à l'affichage (`Scene.sync`).
 */
function libraryChanged(type: string, id: string, params: Params | null) {
  if (type === 'skybox') background.libraryChanged(id, params);
  // Service en ligne : le badge compte aussi les créations enregistrées.
  if (demo.info.quota) demo.refresh();
  // Une seule relecture du catalogue pour une suppression multiple.
  clearTimeout(catalogTimer);
  catalogTimer = window.setTimeout(() => scene.refreshCatalog(), 50);
}

const app: App = {
  viewer,
  editors,
  states,
  get editor() { return editor; },
  state,
  setObject,
  flushBake,
  markDirty,
  confirmDiscard,
  switchEditor,
  load(item) {
    resetHistory();
    setObject(item.id, item.name, item.params as Params, false);
    if (editor.type === 'view') scene.sync();
  },
  resetHistory,
  renderHistory: () => prompt.renderHistory(),
  libraryChanged,
  refreshLibrary: () => library.refresh(),
  save: () => library.save(),
  undo,
};

// ---------------------------------------------------------------- modules

const demo = new DemoSession();
const children = new Children(app, planetEditor, starEditor);
const library = new Library(app, children);
const background = new Background(app, () => display);
const importer = new Importer(app, (type, name, params, link) => scene.put(type, name, params, link));
const scene = new Scene(app, viewEditor, { pickFile: () => importer.pickForView() });
const exportMenu = new Exports(app, mobile);
const prompt = new Prompt(app, {
  session: () => demo.info,
  mayRandomizeSeed: () => !children.current,
  completing: () => scene.autocomplete.open,
  done: (type, ok) => {
    if (ok && type === 'view' && editor.type === 'view') scene.sync();
    if (demo.info.demo || demo.info.quota) demo.refresh();
  },
});

// Réglages : curseurs de la fiche, plus une section propre à certains types (lunes d'une planète,
// compagnons d'une étoile, objets d'une vue ; absente quand on édite un enfant).
const panels: Record<string, ControlsPanel> = {};
// Base du nom d'une nouvelle lune : le nom de la planète (« Lune » tant qu'elle n'a que le nom par défaut).
const planetName = () => (states.planet.name === planetEditor.texts.newName ? t('moon.defaultName') : states.planet.name);
const sections: Record<string, ReturnType<typeof moonsSection>> = {
  planet: moonsSection(() => panels.planet, {
    create: (planet) => newMoon(planet, defaults(planetSpec) as unknown as PlanetParams, moonName(planetName(), planet.moons.map((m) => m.name)), Math.floor(Math.random() * 100000)),
    edit: (i) => children.open('moon', i),
  }),
  star: companionsSection(() => panels.star, {
    create: (star, kind) => {
      const n = star.companions.length + 1;
      const seed = Math.floor(Math.random() * 100000);
      return kind === 'star'
        ? newCompanion(star, 'star', defaults(starSpec) as unknown as StarParams, t('companion.defaultStar', { n }), seed)
        : newCompanion(star, 'blackhole', defaults(blackholeSpec) as unknown as BlackholeParams, t('companion.defaultBlackhole', { n }), seed);
    },
    edit: (i) => children.open('companion', i),
  }),
  view: sceneControlsSection(() => panels.view),
};
// Pinceau sur les planètes telluriques : icône des curseurs peignables, ligne des retouches.
const paintHooks: PaintHooks = {
  available: (params) => (params as unknown as PlanetParams).kind === 'terrestrial',
  active: () => paintTool?.layer ?? null,
  start: (layer) => paintTool?.start(layer as PaintLayer),
  info: (params, layer) => paintTool?.info(params, layer as PaintLayer) ?? null,
  toggle: (layer) => paintTool?.toggle(layer as PaintLayer),
  clear: (layer) => paintTool?.clear(layer as PaintLayer),
};
let draftTimer: number | undefined;
for (const e of Object.values(editors)) {
  const section = sections[e.type];
  const extra = section ? (params: Params, change: (p: Params, k: ChangeKind, r?: boolean) => void) => (children.editing(e.type) ? null : section(params, change)) : undefined;
  panels[e.type] = new ControlsPanel(e.spec, (params, kind: ChangeKind) => {
    states[e.type].params = e.type === 'view' ? keepViewPhoto(params) : params;
    markDirty();
    // Curseur relâché, case cochée, liste choisie : une étape de Ctrl+Z tout de suite.
    if (kind === 'commit') undo.commit(states[e.type]);
    // Pendant un glissement de curseur : rendu allégé, puis complet 300 ms après le dernier mouvement.
    clearTimeout(draftTimer);
    if (kind === 'input') {
      scheduleBake(true);
      draftTimer = window.setTimeout(() => scheduleBake(false), 300);
    } else scheduleBake(false);
  }, extra, e.type === 'planet' ? paintHooks : undefined);
}
paintTool = new PaintTool(app, planetEditor);
paintTool.onChange = () => panels.planet.refresh();
// Objet d'une vue déplacé à la souris : comme un curseur des réglages.
viewEditor.onEdited = (params) => {
  if (comparing) return;
  states.view.params = keepViewPhoto(params);
  markDirty();
  panels.view.set(params);
};

// ---------------------------------------------------------------- interface générale

for (const b of modeButtons) b.addEventListener('click', () => switchEditor(b.dataset.type!));

nameInput.addEventListener('input', () => {
  state().name = nameInput.value;
  markDirty();
  children.renderBanner();
});

/**
 * Panneau « Dans la scène » des vues : il suit l'onglet affiché (en tête du mode manuel, ouvert par défaut ;
 * sous le prompt, avant l'historique), pour qu'on ajoute et règle les objets d'une vue sans passer par le prompt.
 */
function placeScenePanel(panel = $('#scene-panel')) {
  if (!$<HTMLElement>('.tab[data-tab="manual"]').hidden) $('.tab[data-tab="manual"]').prepend(panel);
  else $('#history').before(panel);
}

// Onglets Mode manuel (par défaut) / Prompt.
for (const btn of document.querySelectorAll<HTMLButtonElement>('.tabs button')) {
  btn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('active', b === btn);
    for (const tab of document.querySelectorAll<HTMLElement>('.tab')) tab.hidden = tab.dataset.tab !== btn.dataset.tab;
    placeScenePanel();
  });
}

// Dé : nouvel objet tiré au hasard (valeurs plausibles), non enregistré.
$('#randomize').addEventListener('click', () => {
  // Un objet tout juste tiré et pas retouché peut être remplacé sans confirmation.
  const rolled = !!state().rolled;
  if (children.editing()) {
    if (state().dirty && !rolled && !confirm(t('confirm.discard'))) return;
    // Lune ou compagnon : pas de lunes ni de compagnons à lui.
    setObject(null, state().name, randomize(editor.spec, Math.random, { child: true }), true);
    state().rolled = true;
    return;
  }
  if (editor.type === 'view' || (!rolled && !confirmDiscard())) return;
  // Nouvel objet (non enregistré) : il ne remplace pas l'objet de la bibliothèque d'où l'on vient.
  // Ctrl+Z rend pourtant l'objet d'avant le tirage, tel quel (identifiant, prompts) : la pile le suit.
  undo.replace(state(), () => {
    resetHistory();
    setObject(null, editor.texts.newName, randomize(editor.spec, Math.random, { name: editor.texts.newName }), true);
    state().rolled = true;
  });
});

// Annuler / rétablir : Ctrl+Z, Ctrl+Maj+Z ou Ctrl+Y (lettres selon la disposition du clavier). Dans une
// zone de saisie, le navigateur garde ces raccourcis pour le texte.
const textEntry = (el: EventTarget | null) =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLElement && el.isContentEditable) ||
  (el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'color', 'button', 'submit'].includes(el.type));
const doUndo = () => undo.undo(state());
const doRedo = () => undo.redo(state());
undoButton.addEventListener('click', doUndo);
redoButton.addEventListener('click', doRedo);
window.addEventListener('keydown', (e) => {
  // Boîte de dialogue ouverte (« Enregistrer d'abord ? »…) : l'objet ne change pas pendant qu'on choisit.
  if (textEntry(e.target) || e.altKey || document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z' || key === 'y') {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) doRedo();
      else doUndo();
    }
    return;
  }
  // Maintenir C : l'objet d'avant le dernier prompt.
  if (key === 'c' && !e.shiftKey && !e.repeat && !(e.target instanceof HTMLSelectElement)) startCompare();
});
window.addEventListener('keyup', (e) => e.key.toLowerCase() === 'c' && endCompare());
window.addEventListener('blur', endCompare);
// Bouton « Avant / après » : maintenu (souris, doigt, Espace ou Entrée).
compareButton.addEventListener('pointerdown', (e) => {
  compareButton.setPointerCapture(e.pointerId);
  startCompare();
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) compareButton.addEventListener(ev, endCompare);
compareButton.addEventListener('contextmenu', (e) => e.preventDefault());
compareButton.addEventListener('keydown', (e) => {
  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
    e.preventDefault();
    startCompare();
  }
});
compareButton.addEventListener('keyup', (e) => (e.key === ' ' || e.key === 'Enter') && endCompare());

window.addEventListener('beforeunload', (e) => {
  if (Object.values(states).some((s) => s.dirty) || children.current?.parent.dirty) e.preventDefault();
});

// ---------------------------------------------------------------- langue

function applyStaticTexts() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as MessageKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle as MessageKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria as MessageKey));
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder as MessageKey);
  library.render();
}

const languageSelect = $<HTMLSelectElement>('#language');
for (const [code, def] of Object.entries(locales)) languageSelect.add(new Option(def.name, code, false, code === getLocale()));
languageSelect.addEventListener('change', () => {
  // Les objets encore nommés par défaut prennent le nom par défaut de la nouvelle langue.
  const oldNames = Object.fromEntries(Object.values(editors).map((e) => [e.type, e.texts.newName]));
  setLocale(languageSelect.value as Locale);
  for (const e of Object.values(editors)) {
    const s = states[e.type];
    // Pas une retouche : Ctrl+Z ne remet pas le nom de l'autre langue.
    if (s.name === oldNames[e.type]) undo.untracked(s, () => (s.name = e.texts.newName));
  }
  nameInput.value = state().name;
});

onLocaleChange(() => {
  applyStaticTexts();
  showEditorUi();
  for (const p of Object.values(panels)) p.refresh();
  photo.refresh();
  library.refresh();
  background.refresh();
  prompt.refresh();
});

// ---------------------------------------------------------------- carte graphique et qualité d'affichage

// Le pilote a réinitialisé la carte : on ne relance rien tout seul (risque d'enchaînement jusqu'au
// plantage). L'utilisateur recharge quand il veut, en qualité basse.
viewer.onContextChange((lost) => {
  $('#gpu-lost').hidden = !lost;
  if (lost) storage.set(QUALITY_KEY, 'low');
});
$('#gpu-reload').addEventListener('click', () => location.reload());

const qualitySelect = $<HTMLSelectElement>('#quality');
function fillQualitySelect() {
  // Première ligne (non sélectionnable) : ce sur quoi repose la détection.
  const how = gpuKnown ? t('quality.gpu', { gpu: gpuLabel(device.gpu) }) : t('quality.measured', { ms: benchMs!.toFixed(1) });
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

// ---------------------------------------------------------------- menu Paramètres et dossier de la bibliothèque

const settingsMenu = new SettingsMenu($<HTMLButtonElement>('#settings-btn'), $('#settings-menu'), $('#theme'), $('#updates'));
onLocaleChange(() => settingsMenu.render());
// Version statique (site public sans compte) : mentions légales dans le menu Paramètres.
if (__STATIC__) {
  $('#legal-setting').hidden = false;
  legalLinks();
  onLocaleChange(legalLinks);
}

const folderPanel = new LibraryFolderPanel($('#library-folder'), toast, () => {
  library.refresh();
  scene.refreshCatalog();
  background.refresh();
});
onLocaleChange(() => folderPanel.render());

// ---------------------------------------------------------------- démarrage

fillQualitySelect();
applyStaticTexts();
// Shaders compilés en parallèle, sans figer la page (indicateur de chargement), pendant que la session se
// charge ; sinon chacun se compilait au premier usage, page figée (plusieurs secondes sous Windows).
// Au plus 20 s : si la compilation n'aboutit pas (pilote, contexte perdu), on démarre quand même (les
// shaders restants se compileront au premier usage) plutôt que de rester sur l'indicateur.
const warmedUp = Promise.race([
  Promise.all([viewer.warmUp(), planetEditor.planet.baker.warmUp()]).catch(() => undefined),
  new Promise((resolve) => setTimeout(resolve, 20000)),
]);
await demo.refresh();
// Service en ligne : session du compte (sans elle, écran de connexion et rien d'autre).
const account = new Account();
// Nouvelle version en ligne : bandeau « Recharger » (aussi sur l'écran de connexion).
const checkForUpdate = watchForUpdates($('#update-banner'));
if (demo.info.accounts) {
  await account.start(demo.info.accounts, $('#account-setting'));
  // Relue avec le jeton du compte : ses quotas (prompts du jour, créations), ou son refus (bêta).
  if (!account.locked) await demo.refresh();
  if (demo.info.notInvited) await account.refuse();
}
const locked = demo.locked || account.locked;
if (demo.locked) demo.showGate();
else if (account.locked) account.showGate();
// Le motif du refus d'une invitation (`?invite=expired`) ne sert qu'une fois.
if (location.search.includes('invite=')) history.replaceState(null, '', location.pathname);
if (!locked) {
  await warmedUp;
  showEditorUi();
  editor.activate();
  setObject(null, state().name, state().params, false);
  library.refresh();
  // Dossier des créations : application locale seulement.
  if (!demo.info.demo && !demo.info.accounts) folderPanel.refresh();
  prompt.refresh();
  background.refresh().then(() => background.apply());
}
viewer.start();
// Indicateur de chargement retiré une fois la première image affichée.
requestAnimationFrame(() => requestAnimationFrame(() => {
  const loading = $('#loading');
  loading.classList.add('done');
  setTimeout(() => (loading.hidden = true), 400);
  // Puis, en arrière-plan, les shaders des autres onglets (le trou noir figeait la page 1,5 s).
  // L'onglet affiché aussi : ses options masquées (nuages volumétriques) ne sont pas encore compilées.
  if (!locked) for (const e of Object.values(editors)) e.warmUp?.().catch(() => undefined);
}));

// Accès pour le débogage et les tests depuis la console.
Object.assign(window, {
  astra: {
    checkForUpdate,
    build: BUILD,
    viewer,
    editors,
    get state() { return state(); },
    get planet() { return planetEditor.planet; },
    get moonEdit() { return children.current?.kind === 'moon' ? children.current : null; },
    get childEdit() { return children.current; },
    openMoon: (i: number) => children.open('moon', i),
    closeMoon: () => children.close(),
    openChild: (kind: 'moon' | 'companion', i: number) => children.open(kind, i),
    closeChild: () => children.close(),
    setParams: (p: Params) => setObject(state().id, state().name, p, true),
    undo,
    compare: (on: boolean) => (on ? startCompare() : endCompare()),
    get comparing() { return comparing; },
    switchEditor,
    refreshCatalog: () => scene.refreshCatalog(),
    quality: () => ({ choice: qualityChoice, detected: detectedLevel, gpu: device.gpu, gpuKnown, benchMs, display, exports: viewer.exportProfile, render: viewer.renderInfo }),
    applyQuality,
    benchmark: () => benchmarkGpu(viewer.renderer),
    loseContext: () => viewer.renderer.getContext().getExtension('WEBGL_lose_context')?.loseContext(),
    sanitizePixels: (values: number[]) => Array.from(sanitizePixels(viewer.renderer, new Float32Array(values))),
  },
});
