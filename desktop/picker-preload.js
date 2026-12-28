const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('capture', {
  list: () => ipcRenderer.invoke('capture:list'),
  select: (id, audio) => ipcRenderer.invoke('capture:select', id, audio),
  cancel: () => ipcRenderer.invoke('capture:cancel')
});
