/**
 * Pont entre la page et l'application de bureau (Electron, page isolée et en bac à sable) :
 * `window.astraDesktop`, absent dans un navigateur. Seulement des actions précises, jamais
 * d'accès général à Node ou au disque.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge, Theme, UpdateState } from '../shared/desktop.ts';

const bridge: DesktopBridge = {
  version: () => ipcRenderer.invoke('app:version'),
  setTheme: (theme: Theme) => ipcRenderer.invoke('app:theme', theme),
  updateState: () => ipcRenderer.invoke('update:state'),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (listener: (state: UpdateState) => void) => {
    ipcRenderer.on('update:state', (_e, state: UpdateState) => listener(state));
  },
};
contextBridge.exposeInMainWorld('astraDesktop', bridge);
