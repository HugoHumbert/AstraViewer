/**
 * Erreur d'une IA hébergée, avec un `code` que l'interface traduit. Jamais de clé dans le message :
 * seulement le nom du fournisseur et sa propre explication.
 */
export type ProviderErrorCode = 'providerAuth' | 'providerRateLimit' | 'providerFailed' | 'refused';

const STATUS: Record<ProviderErrorCode, number> = { providerAuth: 502, providerRateLimit: 429, providerFailed: 502, refused: 422 };

export function providerError(code: ProviderErrorCode, provider: string, cause?: unknown) {
  const detail = cause instanceof Error ? ` : ${cause.message}` : '';
  return Object.assign(new Error(`${provider}${detail}`), { status: STATUS[code], code, provider });
}
