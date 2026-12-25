const { contextBridge, ipcRenderer } = require('electron');

// Expose only fixed local-app operations, never the IPC object or user paths.
contextBridge.exposeInMainWorld('chenxiDesktop', Object.freeze({
  isDesktop: true,
  platform: process.platform,
  getState: () => ipcRenderer.invoke('chenxi:state'),
  openDataFolder: () => ipcRenderer.invoke('chenxi:open-data'),
  hideToTray: () => ipcRenderer.invoke('chenxi:background'),
}));
