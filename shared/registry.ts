import type { ObjectSpec } from './spec.ts';
import { planetSpec } from './planet.ts';
import { skyboxSpec } from './skybox.ts';
import { starSpec } from './star.ts';
import { blackholeSpec } from './blackhole.ts';
import { asteroidsSpec } from './asteroids.ts';
import { galaxySpec } from './galaxy.ts';
import { makeViewSpec } from './view.ts';

export const specs: Record<string, ObjectSpec> = {
  planet: planetSpec,
  star: starSpec,
  blackhole: blackholeSpec,
  galaxy: galaxySpec,
  asteroids: asteroidsSpec,
  skybox: skyboxSpec,
};
// La vue contient des objets des autres types : sa validation s'appuie sur leurs spécifications.
specs.view = makeViewSpec(specs);

/** Objet enregistré dans la bibliothèque. */
export interface LibraryItem {
  id: string;
  type: string;
  name: string;
  version: number;
  params: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryEntry {
  id: string;
  type: string;
  name: string;
  updatedAt: string;
  thumb: string | null;
}

export interface LlmStatus {
  providers: {
    id: string;
    label: string;
    available: boolean;
    models: string[];
    defaultModel: string | null;
    error?: string;
    /** Cause de l'indisponibilité : injoignable, joignable mais sans modèle, ou pas de clé d'API (IA hébergée). */
    reason?: 'offline' | 'noModel' | 'noKey';
    /** Modèle que l'application propose d'installer (Ollama sans modèle). */
    install?: { model: string; sizeGb: number };
  }[];
}

/** Session : mode démo (invités) ou utilisation locale. */
export interface SessionInfo {
  demo: boolean;
  /** Version statique (site sans serveur) : bibliothèque dans le navigateur, IA avec la clé du visiteur ou Ollama. */
  static?: boolean;
  /** Invité connecté (mode démo seulement). */
  guest?: { name: string; expiresAt: string; prompts: { used: number; limit: number } };
  /** Service en ligne : de quoi se connecter (adresse et clé publique du fournisseur de comptes). */
  accounts?: { url: string; publishableKey: string };
  /** Compte connecté (service en ligne, si la requête portait une session valide). */
  user?: { email: string | null };
  /** Service en ligne, bêta sur invitation : compte connecté dont l'adresse n'est pas sur la liste. */
  notInvited?: boolean;
  /** Service en ligne : prompts du jour (UTC) et créations enregistrées, avec leurs limites. */
  quota?: { prompts: { used: number; limit: number }; items: { used: number; limit: number } };
}

/** Dossier de la bibliothèque (application locale seulement). */
export interface LibraryFolderInfo {
  path: string;
  /** Dossier par défaut (aucun choix enregistré). */
  isDefault: boolean;
  /** Nombre de créations dans ce dossier. */
  objects: number;
  /** Une boîte de dialogue « Choisir un dossier » peut s'ouvrir sur l'ordinateur du serveur. */
  canPick: boolean;
}

/** Progression de l'installation d'un modèle (une ligne JSON par étape). */
export interface PullProgress {
  status: string;
  completed?: number;
  total?: number;
  error?: string;
}

export interface GenerateRequest {
  type: string;
  prompt: string;
  /** Fiche actuelle, pour une modification. Absente pour une création. */
  current?: { name: string; params: Record<string, unknown> };
  provider: string;
  model: string;
  /** Tirer une nouvelle graine (premier prompt sur une planète vierge). */
  randomizeSeed?: boolean;
  /** Le nom actuel est le nom par défaut : l'IA doit en inventer un. */
  nameIsPlaceholder?: boolean;
  /** Derniers prompts sur cet objet, du plus ancien au plus récent (contexte : « encore plus », « non, l'inverse »). */
  history?: string[];
  /** Service en ligne : objet d'une vue, payé par le prompt de la vue (ticket de `ComposeResponse`). */
  ticket?: string;
}

/** Nombre de prompts précédents envoyés à l'IA avec une demande. */
export const HISTORY_LENGTH = 4;

/** Longueur maximale d'un prompt (au-delà, ce n'est plus une demande mais un document). */
export const MAX_PROMPT = 2000;

export interface GenerateResponse {
  name: string;
  params: Record<string, unknown>;
}

/** Demande de composition d'une vue. `current` : la vue affichée, pour une modification. */
export interface ComposeRequest {
  prompt: string;
  /** Le nom actuel de la vue est le nom par défaut : l'IA doit lui donner un titre. */
  nameIsPlaceholder?: boolean;
  /** Derniers prompts sur cette vue, du plus ancien au plus récent. */
  history?: string[];
  provider: string;
  model: string;
  current?: {
    name: string;
    skybox: string;
    /** Original (bibliothèque) du fond et des éléments copiés : le modèle peut les désigner par leur id. */
    skyboxSourceId?: string | null;
    elements: { type: string; name: string; x: number; y: number; size: number; sourceId?: string | null }[];
    lightFrom: number;
    fov: number;
    light?: { azimuth: number; elevation: number; color?: string };
  };
}

/** Un élément composé : repris de la vue actuelle (`keep`), de la bibliothèque, ou à créer (`description`). */
export interface ComposedElement {
  type: string;
  label: string;
  x: number;
  y: number;
  size: number;
  keep: number;
  library: { id: string; name: string; params: Record<string, unknown>; updatedAt: string } | null;
  description: string | null;
  /** Retouche à appliquer à l'objet repris (instruction pour son générateur). */
  edit: string | null;
}

export interface ComposeResponse {
  name: string;
  skybox: {
    keep: boolean;
    library: { id: string; name: string; params: Record<string, unknown>; updatedAt: string } | null;
    description: string | null;
    edit: string | null;
  };
  elements: ComposedElement[];
  lightFrom: number;
  camera: { fov: number };
  light: { azimuth: number; elevation: number; color: string };
  /** Service en ligne : paie les créations et retouches qui suivent (`GenerateRequest.ticket`). */
  ticket?: string;
}
