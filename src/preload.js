const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  sendVerse: (data) => ipcRenderer.send('verse:update', data),
  onVerse: (cb) => ipcRenderer.on('verse:update', (event, data) => cb(data))
})
