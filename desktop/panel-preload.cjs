const { contextBridge, ipcRenderer } = require('electron');

// Position messages are produced by this isolated preload, not by hosted page
// code. The main process binds each write to its panel, account and origin.
let saveTimer;
let restoring;
let ready = false;
const capture = () => {
  if (!ready || restoring) return;
  void ipcRenderer.invoke('panel-state:save', {
    path: location.pathname + location.search + location.hash,
    x: window.scrollX, y: window.scrollY,
  }).catch(() => undefined);
};
window.addEventListener('scroll', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(capture, 250);
}, { passive: true });
window.addEventListener('pagehide', capture);
window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.desktop = 'true';
}, { once: true });
ipcRenderer.on('panel-state:capture', () => { ready = true; requestAnimationFrame(capture); });
ipcRenderer.on('panel-state:restore', (_event, position) => {
  ready = true;
  clearInterval(restoring);
  const start = Date.now();
  const path = location.pathname + location.search + location.hash;
  const stop = () => {
    clearInterval(restoring); restoring = undefined;
    for (const type of ['wheel','pointerdown','keydown']) window.removeEventListener(type, stop, true);
    capture();
  };
  for (const type of ['wheel','pointerdown','keydown']) window.addEventListener(type, stop, { capture: true, once: true });
  restoring = setInterval(() => {
    if (path !== location.pathname + location.search + location.hash || Date.now() - start > 3000) { stop(); return; }
    window.scrollTo({ left: position.x, top: position.y, behavior: 'instant' });
    if (Date.now() - start > 350 && Math.abs(window.scrollY - position.y) < 2) stop();
  }, 100);
});

contextBridge.exposeInMainWorld('nileframeDesktopSession', {
  subscribe: callback => {
    const listener = () => callback();
    ipcRenderer.on('panel-session:changed', listener);
    return () => ipcRenderer.removeListener('panel-session:changed', listener);
  },
});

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
