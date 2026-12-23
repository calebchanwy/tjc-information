const { contextBridge, ipcRenderer } = require('electron')
let settingsRevision = 0

if (process.argv.includes('--control4-admin') && process.isMainFrame) {
  contextBridge.exposeInMainWorld('control4', {
    getEnabled: () => ipcRenderer.invoke('control4:get-enabled'),
    setEnabled: enabled => ipcRenderer.invoke('control4:set-enabled', enabled),
    getSavedController: () => ipcRenderer.invoke('control4:saved-controller'),
    connect: address => ipcRenderer.invoke('control4:connect', address),
    getRoom: roomId => ipcRenderer.invoke('control4:get-room', roomId),
    getRoomStatuses: () => ipcRenderer.invoke('control4:get-room-statuses'),
    selectSource: options => ipcRenderer.invoke('control4:select-source', options),
    pressButton: buttonId => ipcRenderer.invoke('control4:press-button', buttonId),
    runMacro: macroId => ipcRenderer.invoke('control4:run-macro', macroId),
    pressKey: options => ipcRenderer.invoke('control4:press-key', options),
    roomOff: roomId => ipcRenderer.invoke('control4:room-off', roomId),
    setMuted: options => ipcRenderer.invoke('control4:set-muted', options),
    setVolume: options => ipcRenderer.invoke('control4:set-volume', options),
    stepVolume: options => ipcRenderer.invoke('control4:step-volume', options),
    disconnect: () => ipcRenderer.invoke('control4:disconnect')
  })
}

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
  getYouTubePreview: (type, url, hasImage) => ipcRenderer.invoke('projector:youtube-preview', type, url, hasImage === true),
  getYouTubeState: (type, url) => ipcRenderer.invoke('projector:youtube-get-state', type, url),
  onYouTubeState: cb => ipcRenderer.on('projector:youtube-update', (event, state) => cb(state)),
  controlYouTube: (type, url, action, generation) => ipcRenderer.invoke('projector:youtube-control', type, url, action, generation),
  reportYouTubeState: state => ipcRenderer.send('projector:youtube-state', state),
  reportYouTubeCommandResult: result => ipcRenderer.send('projector:youtube-command-result', result),
  onYouTubeCommand: cb => ipcRenderer.on('projector:youtube-command', (event, command) => cb(command)),
  onVerse: (cb) => {
    let receivedUpdate = false
    ipcRenderer.on('verse:update', (event, data, generation) => {
      receivedUpdate = true
      cb(data, generation)
    })
    ipcRenderer.invoke('verse:current').then(data => {
      if (!receivedUpdate) cb(data, data?.projectorGeneration)
    }).catch(error => console.error('Unable to restore live projector slide', error))
  }
})
