const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('jianxin', {
  openLocal: () => ipcRenderer.invoke('open-local'),
})
