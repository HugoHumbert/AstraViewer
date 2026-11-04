import { specs, type ComposeResponse } from '../../shared/registry.ts';
import { sanitize, type Params } from '../../shared/spec.ts';
import type { ViewElement, ViewParams, ViewScene } from '../../shared/view.ts';
import { linkTo, NO_LINK, type SourceLink } from '../../shared/link.ts';
import { api } from '../api.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import type { PromptRequest } from './types.ts';

type Created = { name: string; params: Params };

/**
 * Prompt d'une vue, en deux temps : `/api/llm/compose` choisit pour chaque élément un objet de la
 * bibliothèque (`library`), un élément actuel à garder (`keep`) ou une description, puis chaque objet
 * manquant est créé par le générateur de son type (`/api/llm/generate` en création), et chaque objet
 * repris avec une instruction (`edit`) est retouché (en modification : graine gardée).
 * `progress` reçoit l'étape en cours (indicateur d'attente).
 */
export async function composeView(req: PromptRequest, progress: (text: string) => void, placeholderName: string): Promise<Created> {
  const current = req.current.params as unknown as ViewParams;
  progress(t('view.composing', { model: req.model }));
  const res = await api.compose({
    prompt: req.prompt,
    provider: req.provider,
    model: req.model,
    nameIsPlaceholder: req.current.name === placeholderName,
    history: req.history,
    current: current.scene.elements.length
      ? {
          name: req.current.name,
          skybox: current.scene.skybox.name,
          skyboxSourceId: current.scene.skybox.sourceId,
          elements: current.scene.elements.map((e) => ({ type: e.type, name: e.name, x: e.x, y: e.y, size: e.size, sourceId: e.sourceId })),
          lightFrom: current.scene.lightFrom,
          fov: current.camera.fov,
          light: current.light,
        }
      : undefined,
  });

  const total = res.elements.filter((e) => e.description || e.edit).length + (res.skybox.description || res.skybox.edit ? 1 : 0);
  let step = 0;
  const create = async (type: string, description: string, label: string): Promise<Created> => {
    progress(t('view.creating', { step: ++step, total, name: label }));
    // Vraie création (pas une modification de l'objet par défaut : la « lune » serait une Terre retouchée).
    const g = await api.generate({ type, prompt: description, provider: req.provider, model: req.model, ticket: res.ticket });
    return { name: label, params: g.params as Params };
  };
  // Retouche d'un objet repris : modification par son générateur (la graine est gardée), nom inchangé.
  const edit = async (type: string, source: Created, instruction: string) => {
    progress(t('view.editing', { step: ++step, total, name: source.name }));
    const g = await api.generate({ type, prompt: instruction, provider: req.provider, model: req.model, current: { name: source.name, params: source.params }, ticket: res.ticket });
    return g.params as Params;
  };

  const skybox = await resolveSkybox(res, current, create);
  if (res.skybox.edit && !res.skybox.description) skybox.params = await edit('skybox', skybox, res.skybox.edit);
  const elements: ViewElement[] = [];
  for (const e of res.elements) {
    e.label ||= t(`type.${e.type}` as MessageKey);
    let source: Created & SourceLink;
    if (e.library) {
      const params = e.library.params as Params;
      source = { name: e.library.name, params, ...linkTo(e.library.id, e.library.updatedAt, params) };
    } else if (e.keep >= 0 && current.scene.elements[e.keep]?.type === e.type) {
      source = { ...current.scene.elements[e.keep] };
    } else source = { ...(await create(e.type, e.description ?? e.label, e.label)), ...NO_LINK };
    // Le lien est gardé : la copie retouchée apparaît « modifiée » par rapport à l'original.
    if (e.edit && !e.description) source.params = await edit(e.type, source, e.edit);
    elements.push({ ...source, type: e.type as ViewElement['type'], x: e.x, y: e.y, size: e.size });
  }
  // Une étoile n'éclaire la scène que si l'IA la désigne ; sinon la lumière suit la direction réglée.
  const lightFrom = elements[res.lightFrom]?.type === 'star' ? res.lightFrom : -1;

  // Les réglages photo de la vue ne dépendent pas du prompt : gardés.
  const scene: ViewScene = { skybox, elements, lightFrom, ...(current.scene.photo ? { photo: current.scene.photo } : {}) };
  return { name: res.name || req.current.name, params: sanitize(specs.view, { camera: res.camera, light: res.light, scene }) };
}

/** Fond de la vue : celui de la bibliothèque désigné, l'actuel (gardé ou non décrit), ou un nouveau. */
async function resolveSkybox(res: ComposeResponse, current: ViewParams, create: (type: string, description: string, label: string) => Promise<Created>): Promise<ViewScene['skybox']> {
  const s = res.skybox;
  if (s.library) {
    const params = s.library.params as Params;
    return { name: s.library.name, params, ...linkTo(s.library.id, s.library.updatedAt, params) };
  }
  if (s.keep || !s.description) return { ...current.scene.skybox };
  return { ...(await create('skybox', s.description, t('view.skyName'))), ...NO_LINK };
}
