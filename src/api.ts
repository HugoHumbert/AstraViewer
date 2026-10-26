import type { ComposeRequest, ComposeResponse, GenerateRequest, GenerateResponse, LibraryEntry, LibraryItem, LlmStatus, PullProgress } from '../shared/registry.ts';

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

/** Installation du modèle recommandé ; la progression arrive en NDJSON (une ligne par étape). */
async function pull(onProgress: (p: PullProgress) => void): Promise<void> {
  const res = await fetch('/api/llm/pull', { method: 'POST' });
  if (!res.ok || !res.body) throw new Error(`Erreur ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += value;
    const lines = buffer.split(String.fromCharCode(10));
    buffer = done ? '' : (lines.pop() ?? '');
    for (const line of lines) {
      if (!line.trim()) continue;
      const p = JSON.parse(line) as PullProgress;
      if (p.error) throw new Error(p.error);
      onProgress(p);
    }
    if (done) return;
  }
}

export const api = {
  pull,
  llmStatus: () => call<LlmStatus>('GET', '/api/llm/status'),
  generate: (req: GenerateRequest) => call<GenerateResponse>('POST', '/api/llm/generate', req),
  compose: (req: ComposeRequest) => call<ComposeResponse>('POST', '/api/llm/compose', req),
  list: (type: string) => call<LibraryEntry[]>('GET', `/api/library/${type}`),
  load: (type: string, id: string) => call<LibraryItem>('GET', `/api/library/${type}/${id}`),
  save: (type: string, id: string, item: { name: string; params: unknown; thumbnail?: string }) =>
    call<LibraryItem>('PUT', `/api/library/${type}/${id}`, item),
  remove: (type: string, id: string) => call<{ ok: true }>('DELETE', `/api/library/${type}/${id}`),
};
