const { contextBridge, ipcRenderer } = require('electron')
let settingsRevision = 0

contextBridge.exposeInMainWorld('electronAPI', {
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  loadSettings: () => {
    const settings = ipcRenderer.sendSync('settings:load')
    settingsRevision = settings?.revision ?? 0
    return settings
  },
  saveSettings: controls => ipcRenderer.invoke('settings:save', { revision: ++settingsRevision, controls }),
  flushSettings: controls => ipcRenderer.sendSync('settings:flush', { revision: ++settingsRevision, controls }),
  backupSettings: () => ipcRenderer.invoke('settings:backup'),
  restoreSettings: () => ipcRenderer.invoke('settings:restore'),
  choosePDF: () => ipcRenderer.invoke('pdf:choose'),
  readPDF: path => ipcRenderer.invoke('pdf:read', path),
  getRemoteControlStatus: () => ipcRenderer.invoke('remote:status'),
  setRemoteControlEnabled: enabled => ipcRenderer.invoke('remote:set-enabled', enabled),
  onRemoteRequest: callback => ipcRenderer.on('remote:request', (event, request) => callback(request)),
  replyRemoteRequest: (id, result) => ipcRenderer.invoke('remote:reply', id, result),
  setLanguage: (language, primary, secondary) => ipcRenderer.invoke('app:set-language', language, primary, secondary),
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
  getGoogleSlidesPreview: (hasImage, force = false) =>
    ipcRenderer.invoke('projector:google-slides-preview', hasImage === true, force === true),
  onGoogleSlidesPreviewReady: cb => ipcRenderer.on('projector:preview-ready', () => cb()),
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
