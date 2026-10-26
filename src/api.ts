import type { ComposeRequest, ComposeResponse, GenerateRequest, GenerateResponse, LibraryEntry, LibraryItem, LlmStatus } from '../shared/registry.ts';

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error ?? `Erreur ${res.status}`), { status: res.status });
  return data as T;
}

export const api = {
  llmStatus: () => call<LlmStatus>('GET', '/api/llm/status'),
  generate: (req: GenerateRequest) => call<GenerateResponse>('POST', '/api/llm/generate', req),
  compose: (req: ComposeRequest) => call<ComposeResponse>('POST', '/api/llm/compose', req),
  list: (type: string) => call<LibraryEntry[]>('GET', `/api/library/${type}`),
  load: (type: string, id: string) => call<LibraryItem>('GET', `/api/library/${type}/${id}`),
  save: (type: string, id: string, item: { name: string; params: unknown; thumbnail?: string }) =>
    call<LibraryItem>('PUT', `/api/library/${type}/${id}`, item),
  remove: (type: string, id: string) => call<{ ok: true }>('DELETE', `/api/library/${type}/${id}`),
};
