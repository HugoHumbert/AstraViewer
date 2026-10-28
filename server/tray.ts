import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface TrayTexts {
  open: string;
  quit: string;
  /** Bulle affichée au démarrage. */
  running: string;
}

/**
 * Chaîne PowerShell entre apostrophes. PowerShell prend aussi les apostrophes typographiques
 * (‘ ’ ‚ ‛) pour des délimiteurs : chacune est doublée, comme l'apostrophe droite.
 */
export const psQuote = (s: string) => `'${s.replace(/['‘’‚‛]/g, (c) => c + c)}'`;
const quote = psQuote;

/**
 * Script PowerShell de l'icône (zone de notification de Windows) : menu Ouvrir / Quitter, clic
 * sur l'icône = ouvrir. Il écrit `ready`, `open` ou `quit` sur sa sortie, et se ferme si le
 * serveur (`parentPid`) disparaît.
 */
export function trayScript(icon: string, texts: TrayTexts, parentPid: number): string {
  return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
function Send($m) { [Console]::Out.WriteLine($m); [Console]::Out.Flush() }
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = New-Object System.Drawing.Icon(${quote(icon)})
$tray.Text = 'AstraViewer'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$open = New-Object System.Windows.Forms.ToolStripMenuItem(${quote(texts.open)})
$open.Font = New-Object System.Drawing.Font($open.Font, [System.Drawing.FontStyle]::Bold)
$quit = New-Object System.Windows.Forms.ToolStripMenuItem(${quote(texts.quit)})
[void]$menu.Items.Add($open)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
[void]$menu.Items.Add($quit)
$tray.ContextMenuStrip = $menu
$open.add_Click({ Send 'open' })
$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Send 'open' } })
$quit.add_Click({ Send 'quit'; $tray.Visible = $false; [System.Windows.Forms.Application]::Exit() })
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({ if (-not (Get-Process -Id ${parentPid} -ErrorAction SilentlyContinue)) { $tray.Visible = $false; [System.Windows.Forms.Application]::Exit() } })
$timer.Start()
$tray.Visible = $true
$tray.ShowBalloonTip(5000, 'AstraViewer', ${quote(texts.running)}, [System.Windows.Forms.ToolTipIcon]::Info)
Send 'ready'
[System.Windows.Forms.Application]::Run()
$tray.Dispose()
`;
}

/**
 * Icône de la zone de notification (Windows seulement pour l'instant ; ailleurs, null).
 * Passe par PowerShell, présent sur tous les Windows : aucun programme à fournir en plus.
 */
export function startTray(
  icon: string,
  texts: TrayTexts,
  on: { ready?: () => void; open: () => void; quit: () => void },
): ChildProcess | null {
  if (process.platform !== 'win32') return null;
  // Script encodé en UTF-16 : ni guillemets ni accents à échapper sur la ligne de commande.
  const encoded = Buffer.from(trayScript(icon, texts, process.pid), 'utf16le').toString('base64');
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  createInterface({ input: child.stdout! }).on('line', (line) => {
    const msg = line.trim();
    if (msg === 'ready') on.ready?.();
    else if (msg === 'open') on.open();
    else if (msg === 'quit') on.quit();
  });
  // PowerShell écrit aussi sur sa sortie d'erreur des messages de progression (`#< CLIXML`) : on ne garde que les erreurs.
  child.stderr?.on('data', (d) => {
    const text = String(d).trim();
    if (text && (!text.startsWith('#< CLIXML') || text.includes('S="Error"'))) console.error(`Icône de notification : ${text}`);
  });
  child.on('error', (e) => console.error(`Icône de notification indisponible : ${e.message}`));
  return child;
}
