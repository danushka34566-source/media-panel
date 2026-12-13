const { contextBridge, ipcRenderer } = require('electron');

// Hosted panels receive only their own account's progress and an Uploads shortcut.
// Directory credentials, local paths, settings and other panels' jobs stay in the main process.
contextBridge.exposeInMainWorld('nileframeDesktopUploads', {
  setBrowserUploadActive: active => ipcRenderer.invoke('panel-uploads:browser-state', active === true),
  progress: () => ipcRenderer.invoke('panel-uploads:progress'),
  open: () => ipcRenderer.invoke('panel-uploads:open'),
  subscribe: callback => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('panel-uploads:progress', listener);
    return () => ipcRenderer.removeListener('panel-uploads:progress', listener);
  },
});
