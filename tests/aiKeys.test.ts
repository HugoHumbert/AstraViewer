import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forgetKeys, getKey, keyInfo, setKey, setKeyProtector, type KeyProtector } from '../server/aiKeys.ts';

// Chiffrement factice (réversible, reconnaissable) à la place de safeStorage d'Electron.
const fake = (name = 'safeStorage'): KeyProtector => ({
  name,
  encrypt: (s) => Buffer.from(`chiffré:${s}`).toString('base64'),
  decrypt: (c) => {
    const s = Buffer.from(c, 'base64').toString();
    if (!s.startsWith('chiffré:')) throw new Error('illisible');
    return s.slice('chiffré:'.length);
  },
});

describe('clés des IA hébergées sur le disque', () => {
  let dir: string;
  const path = () => join(dir, 'keys.json');
  const raw = () => readFileSync(path(), 'utf8');
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'astra-keys-'));
    process.env.ASTRA_KEYS_FILE = path();
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
  });
  afterEach(() => {
    setKeyProtector(null);
    forgetKeys();
    delete process.env.ASTRA_KEYS_FILE;
    rmSync(dir, { recursive: true, force: true });
  });

  it('application de bureau : la clé est chiffrée sur le disque, jamais en clair', () => {
    setKeyProtector(fake());
    setKey('claude', 'sk-ant-secret-1234');
    expect(raw()).not.toContain('sk-ant-secret-1234');
    expect(JSON.parse(raw())).toMatchObject({ protected: 'safeStorage' });
    forgetKeys();
    expect(getKey('claude')).toBe('sk-ant-secret-1234');
    expect(keyInfo('claude')).toEqual({ source: 'app', hint: '…1234' });
    setKey('claude', null);
    forgetKeys();
    expect(getKey('claude')).toBeNull();
  });

  it('un ancien fichier en clair est chiffré au premier chargement', () => {
    writeFileSync(path(), JSON.stringify({ claude: 'sk-ant-ancienne', openai: 'sk-proj-ancienne' }));
    setKeyProtector(fake());
    expect(getKey('openai')).toBe('sk-proj-ancienne');
    expect(raw()).not.toContain('ancienne');
    forgetKeys();
    expect(getKey('claude')).toBe('sk-ant-ancienne');
  });

  it('illisible (autre compte, autre machine, pas de protecteur) : pas de clé, jamais le texte chiffré', () => {
    setKeyProtector(fake());
    setKey('claude', 'sk-ant-secret');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    setKeyProtector({ ...fake(), decrypt: () => { throw new Error('autre compte'); } });
    expect(getKey('claude')).toBeNull();
    setKeyProtector(null);
    expect(getKey('claude')).toBeNull();
    error.mockRestore();
  });

  it('sans protecteur (npm run dev) : fichier en clair, comme avant', () => {
    setKey('openai', 'sk-proj-dev');
    expect(JSON.parse(raw())).toEqual({ openai: 'sk-proj-dev' });
    forgetKeys();
    expect(getKey('openai')).toBe('sk-proj-dev');
  });
});
