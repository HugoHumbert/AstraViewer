import { spawn, type ChildProcess } from 'node:child_process';

/** Adresse publique d'un tunnel rapide Cloudflare (change à chaque lancement). */
const QUICK_URL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;

/**
 * Ouvre un tunnel rapide Cloudflare vers le serveur local (aucun compte, aucune redirection de
 * port sur la box) : `cloudflared` affiche l'adresse publique, qu'on renvoie à `onUrl`.
 * `onMissing` est appelé si `cloudflared` n'est pas installé.
 */
export function startTunnel(port: number, onUrl: (url: string) => void, onMissing: () => void): ChildProcess {
  const child = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  let found = false;
  const scan = (chunk: Buffer) => {
    const m = !found && QUICK_URL.exec(chunk.toString());
    if (m) {
      found = true;
      onUrl(m[0]);
    }
  };
  child.stdout?.on('data', scan);
  child.stderr?.on('data', scan);
  child.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') onMissing();
    else console.error(`cloudflared : ${e.message}`);
  });
  const stop = () => child.kill();
  process.on('exit', stop);
  process.on('SIGINT', () => process.exit());
  return child;
}
