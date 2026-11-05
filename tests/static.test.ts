import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { FileStore } from '../server/store.ts';

// Interface compilée servie par le serveur : ce qui se garde en cache et ce qui se redemande.
let dir: string;
let server: Server;
let base: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'astra-static-'));
  const dist = join(dir, 'dist');
  await mkdir(join(dist, 'assets'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>AstraViewer</title>');
  await writeFile(join(dist, 'assets', 'main-AbC123.js'), 'console.log(1)');
  await writeFile(join(dist, 'version.json'), JSON.stringify({ build: '0.1.1-test' }));
  process.env.ASTRA_DIST = dist;
  server = createApp(new FileStore(join(dir, 'library'))).listen(0);
  delete process.env.ASTRA_DIST;
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

describe('interface compilée', () => {
  it('fichiers à empreinte gardés un an, le reste toujours redemandé', async () => {
    const asset = await fetch(base + '/assets/main-AbC123.js');
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    for (const path of ['/', '/index.html', '/version.json', '/une/page']) {
      const res = await fetch(base + path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('cache-control'), path).toBe('no-cache');
    }
    expect(await (await fetch(base + '/version.json')).json()).toEqual({ build: '0.1.1-test' });
  });
});
