const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nileframe', {
  list: () => ipcRenderer.invoke('directory:list'),
  signIn: () => ipcRenderer.invoke('directory:signin'),
  signOut: () => ipcRenderer.invoke('directory:signout'),
  open: id => ipcRenderer.invoke('panel:open', id),
  close: () => ipcRenderer.invoke('panel:close'),
  showPanel: visible => ipcRenderer.invoke('panel:visible', visible),
  viewMenu: () => ipcRenderer.invoke('launcher:view-menu'),
  themeMenu: () => ipcRenderer.invoke('launcher:theme-menu'),
  onZoom: callback => ipcRenderer.on('launcher:zoom', (_event, scale) => callback(scale)),
  uploads: () => ipcRenderer.invoke('uploads:list'),
  uploadOptions: () => ipcRenderer.invoke('uploads:options'),
  addUploads: options => ipcRenderer.invoke('uploads:add', options),
  retryUpload: id => ipcRenderer.invoke('uploads:retry', id),
  registerUpload: id => ipcRenderer.invoke('uploads:register', id),
  removeUpload: id => ipcRenderer.invoke('uploads:remove', id),
  setProcessor: enabled => ipcRenderer.invoke('processor:set', enabled),
  onCommand: callback => ipcRenderer.on('launcher:command', (_event, command) => callback(command)),
  onProcessor: callback => ipcRenderer.on('processor:changed', (_event, enabled) => callback(enabled)),
  onDirectory: callback => ipcRenderer.on('directory:changed', (_event, data) => callback(data)),
  onUploads: callback => {
    ipcRenderer.on('uploads:events', (_event, jobs) => callback(jobs));
  },
});
