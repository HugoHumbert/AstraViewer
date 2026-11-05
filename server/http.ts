/**
 * Erreur d'API : statut HTTP et, si la cause est connue, un `code` que l'interface traduit
 * (`error.<code>`, voir `src/api.ts`). Le gestionnaire d'erreurs de `createApp` la renvoie en JSON.
 */
export const fail = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });

/** Erreur d'API sans cause traduite (le message suffit : 400, 404…). */
export const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });
