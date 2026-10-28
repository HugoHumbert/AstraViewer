/** Types partagés entre la page et l'application de bureau (`desktop/preload.ts`). */

export type Theme = 'dark' | 'light' | 'system';

/** État des mises à jour de l'application installée. */
export interface UpdateState {
  status: 'idle' | 'checking' | 'none' | 'downloading' | 'ready' | 'error' | 'unavailable';
  /** Version proposée (téléchargement, prête). */
  version?: string;
  /** Avancement du téléchargement, de 0 à 100. */
  percent?: number;
  error?: string;
}

/** `window.astraDesktop` : présent seulement dans l'application de bureau. */
export interface DesktopBridge {
  version(): Promise<string>;
  setTheme(theme: Theme): Promise<void>;
  updateState(): Promise<UpdateState>;
  checkUpdates(): Promise<UpdateState>;
  installUpdate(): Promise<void>;
  onUpdate(listener: (state: UpdateState) => void): void;
}
