'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('launcher', {
  call: async (name, ...args) => { const r = await ipcRenderer.invoke('call', name, args); if (r.error) throw new Error(r.error); return r.ok; },
  pathOf: (file) => webUtils.getPathForFile(file), // where a file dropped on the window really is
  on: (fn) => { ipcRenderer.on('event', (_e, name, data) => fn(name, data)); },
});
