import type express from 'express';
import { specs, type LlmStatus, type SessionInfo } from '../shared/registry.ts';
import { llmStatus } from './llm.ts';
import type { LibraryStore } from './store.ts';
import type { HostedProvider } from './aiKeys.ts';
import type { DemoInvites, Invite } from './demo.ts';
import type { AccountUser } from './accounts.ts';
import { usageDay, type PromptUsage } from './usage.ts';
import { fail } from './http.ts';
import type { ViewCredits } from './viewCredits.ts';
import type { BetaInvites } from './beta.ts';

/** Objets enregistrés par un invité de la démo, tous types confondus. */
const DEMO_MAX_OBJECTS = 200;

/**
 * Ce qui change d'un mode à l'autre (application locale, démo sur invitation, service en ligne) pour
 * l'IA et les limites : les routes de `createApp` n'appellent que cette interface.
 */
export interface Policy {
  /** Fournisseur et modèle imposés, quel que soit le choix envoyé par le navigateur. */
  force(body: { provider: string; model: string }): Promise<void>;
  /** État des IA tel que le navigateur le voit (ce qu'il peut choisir). */
  status(status: LlmStatus): LlmStatus;
  /**
   * Prend un prompt sur le quota du jour (erreur 429 `code` s'il n'en reste plus) ; renvoie de quoi le
   * rendre si l'appel échoue. `paid` : déjà payé (objet d'un prompt de vue, voir `ViewCredits`).
   */
  take(req: express.Request, code?: string, paid?: boolean): Promise<(() => Promise<void>) | undefined>;
  /** Nombre de créations enregistrées au plus, tous types confondus (aucune limite si absent). */
  maxItems?: number;
  /** Quotas affichés au navigateur (service en ligne seulement). */
  quota?(req: express.Request): Promise<SessionInfo['quota']>;
}

/** Application sur la machine de son utilisateur : aucun choix imposé, aucune limite. */
export const localPolicy: Policy = {
  async force() {},
  status: (s) => s,
  async take() {
    return undefined;
  },
};

/**
 * Démo : un seul modèle, l'Ollama de l'hôte avec son modèle par défaut (les invités ne lancent pas les
 * plus lents, et ne dépensent pas les crédits Claude ou OpenAI de l'hôte) ; quota d'appels par invité.
 */
export function demoPolicy(demo: DemoInvites, guestOf: (req: express.Request) => Invite | undefined): Policy {
  return {
    async force(body) {
      const ollama = (await llmStatus()).providers.find((p) => p.id === 'ollama');
      if (!ollama?.defaultModel) throw fail(503, 'aiOffline', "L'IA de la démo est indisponible");
      Object.assign(body, { provider: 'ollama', model: ollama.defaultModel });
    },
    status(status) {
      status.providers = status.providers.filter((p) => p.id === 'ollama');
      for (const p of status.providers) {
        if (p.defaultModel) p.models = [p.defaultModel];
        // Pas d'installation de modèle par un invité.
        delete p.install;
        delete p.error;
      }
      return status;
    },
    async take(req, code = 'quota') {
      const invite = guestOf(req)!;
      if (!demo.consume(invite)) throw fail(429, code, "Quota d'appels à l'IA atteint pour aujourd'hui");
      return async () => demo.refund(invite);
    },
    maxItems: DEMO_MAX_OBJECTS,
  };
}

/** Service en ligne : IA fournie (fournisseur et modèle imposés, clé du serveur) et quotas par compte. */
export interface ServiceOptions {
  provider: HostedProvider;
  model: string;
  usage: PromptUsage;
  promptsPerDay: number;
  maxItems: number;
  /** Tickets des prompts de vue, partagés par toutes les machines (en mémoire par défaut : tests). */
  credits?: ViewCredits;
  /** Bêta sur invitation : seuls les comptes dont l'adresse est sur la liste se servent du service. */
  invites?: BetaInvites;
}

export function servicePolicy(service: ServiceOptions, memberOf: (req: express.Request) => AccountUser | undefined, store: LibraryStore): Policy {
  return {
    async force(body) {
      Object.assign(body, { provider: service.provider, model: service.model });
    },
    status(status) {
      // L'IA fournie, seule, avec son seul modèle ; rien sur les clés (celle du serveur ne regarde personne).
      status.providers = status.providers.filter((p) => p.id === service.provider);
      for (const p of status.providers) {
        p.models = p.available ? [service.model] : [];
        p.defaultModel = p.available ? service.model : null;
        delete p.reason;
        delete p.install;
        delete p.error;
      }
      return status;
    },
    async take(req, code = 'quota', paid = false) {
      const member = memberOf(req)!;
      if (paid) return undefined;
      // Jour pris au début : un appel à cheval sur minuit rend son prompt au bon jour.
      const day = usageDay();
      if (!(await service.usage.consume(member.id, day, service.promptsPerDay))) throw fail(429, code, "Quota de prompts atteint pour aujourd'hui");
      return () => service.usage.refund(member.id, day).catch(() => {});
    },
    maxItems: service.maxItems,
    async quota(req) {
      const member = memberOf(req);
      if (!member) return undefined;
      return {
        prompts: { used: await service.usage.used(member.id, usageDay()), limit: service.promptsPerDay },
        items: { used: await store.count(member.id, Object.keys(specs)), limit: service.maxItems },
      };
    },
  };
}
