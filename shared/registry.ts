import type { ObjectSpec } from './spec.ts';
import { planetSpec } from './planet.ts';
import { skyboxSpec } from './skybox.ts';
import { starSpec } from './star.ts';
import { blackholeSpec } from './blackhole.ts';
import { asteroidsSpec } from './asteroids.ts';

export const specs: Record<string, ObjectSpec> = {
  planet: planetSpec,
  star: starSpec,
  blackhole: blackholeSpec,
  asteroids: asteroidsSpec,
  skybox: skyboxSpec,
};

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
  providers: { id: string; label: string; available: boolean; models: string[]; defaultModel: string | null; error?: string }[];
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
}

export interface GenerateResponse {
  name: string;
  params: Record<string, unknown>;
}
