const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  loadSettings: () => ipcRenderer.sendSync('settings:load'),
  saveSettings: controls => ipcRenderer.sendSync('settings:save', controls),
  backupSettings: () => ipcRenderer.invoke('settings:backup'),
  restoreSettings: () => ipcRenderer.invoke('settings:restore'),
  setLanguage: language => ipcRenderer.invoke('app:set-language', language),
  checkForAppUpdate: () => ipcRenderer.invoke('app:check-for-update'),
  downloadAppUpdate: () => ipcRenderer.invoke('app:download-update'),
  openGitHubProject: () => ipcRenderer.invoke('app:open-github-project'),
  getProjectorMonitors: () => ipcRenderer.invoke('projector:monitors'),
  selectProjectorMonitor: (id) => ipcRenderer.invoke('projector:select-monitor', id),
  onProjectorMonitors: (cb) => ipcRenderer.on('projector:monitors', (event, state) => cb(state)),
  getProjectorSize: () => ipcRenderer.invoke('projector:size'),
  setProjectorAspectRatio: aspectRatio => ipcRenderer.invoke('projector:set-aspect-ratio', aspectRatio),
  onProjectorSize: (cb) => ipcRenderer.on('projector:size', (event, size) => cb(size)),
  sendVerse: (data, options) => ipcRenderer.invoke('verse:update', data, options),
  stepGoogleSlides: (direction) => ipcRenderer.invoke('projector:step-google-slides', direction),
  getGoogleSlidesPreview: hasImage => ipcRenderer.invoke('projector:google-slides-preview', hasImage === true),
  onVerse: (cb) => {
    let receivedUpdate = false
    ipcRenderer.on('verse:update', (event, data) => {
      receivedUpdate = true
      cb(data)
    })
    ipcRenderer.invoke('verse:current').then(data => {
      if (!receivedUpdate) cb(data)
    }).catch(error => console.error('Unable to restore live projector slide', error))
  }
})
