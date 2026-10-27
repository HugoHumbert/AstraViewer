import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';

/**
 * Adresse publique d'un tunnel rapide Cloudflare (change à chaque lancement). `api.trycloudflare.com`
 * est le service qui les distribue : il apparaît dans les messages d'erreur, ce n'est pas un tunnel.
 */
export const QUICK_URL = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;

/**
 * Programme `cloudflared` : `CLOUDFLARED` s'il est donné, sinon l'emplacement d'installation de winget
 * (un terminal ouvert avant l'installation ne voit pas encore le nouveau PATH), sinon le PATH.
 */
function cloudflaredPath(): string {
  if (process.env.CLOUDFLARED) return process.env.CLOUDFLARED;
  if (process.platform === 'win32') {
    // Git Bash ne transmet pas `ProgramFiles(x86)` (parenthèses) : chemins standard en secours.
    for (const base of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, 'C:\\Program Files (x86)', 'C:\\Program Files']) {
      const exe = base && `${base}\\cloudflared\\cloudflared.exe`;
      if (exe && existsSync(exe)) return exe;
    }
  }
  return 'cloudflared';
}

/**
 * Ouvre un tunnel rapide Cloudflare vers le serveur local (aucun compte, aucune redirection de
 * port sur la box) : `cloudflared` affiche l'adresse publique, qu'on renvoie à `onUrl`.
 * `onMissing` est appelé si `cloudflared` n'est pas installé.
 */
export function startTunnel(port: number, onUrl: (url: string) => void, onMissing: () => void): ChildProcess {
  const child = spawn(cloudflaredPath(), ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  let found = false;
  // Derniers messages de cloudflared, montrés s'il s'arrête sans avoir ouvert de tunnel.
  const recent: string[] = [];
  const scan = (chunk: Buffer) => {
    const text = chunk.toString();
    recent.push(...text.split(/\r?\n/).filter((l) => l.trim()));
    recent.splice(0, Math.max(0, recent.length - 8));
    const m = !found && QUICK_URL.exec(text);
    if (m) {
      found = true;
      onUrl(m[0]);
    }
  };
  child.stdout?.on('data', scan);
  child.stderr?.on('data', scan);
  child.on('exit', (code) => {
    if (code === null) return; // arrêté par nous
    if (found) console.error(`\nLe tunnel s'est fermé (cloudflared, code ${code}) : la démo n'est plus joignable de l'extérieur.`);
    else {
      console.error(`\nLe tunnel n'a pas pu s'ouvrir (cloudflared, code ${code}). Derniers messages :\n  ${recent.join('\n  ')}\n`);
      console.error('Souvent passager (limite de Cloudflare sur les tunnels rapides) : relancer npm run demo dans quelques minutes.');
    }
  });
  child.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') onMissing();
    else console.error(`cloudflared : ${e.message}`);
  });
  const stop = () => child.kill();
  process.on('exit', stop);
  process.on('SIGINT', () => process.exit());
  return child;
}
