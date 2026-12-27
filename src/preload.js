const { contextBridge, ipcRenderer } = require('electron')
let settingsRevision = 0

const edition = process.isMainFrame ? process.argv.find(arg => arg.startsWith('--tjc-admin-edition='))?.split('=')[1] : undefined
if (edition === 'extended') {
  contextBridge.exposeInMainWorld('loadIntegrations', async () => {
    const catalog = await ipcRenderer.invoke('integrations:list')
    return catalog.map(({ id, methods, ...manifest }) => ({
      ...manifest, id,
      api: Object.fromEntries(methods.map(method => [
        method, value => ipcRenderer.invoke('integrations:call', id, method, value)
      ])),
      onConnected: callback => ipcRenderer.on('integrations:connected', (event, source, session) => {
        if (source === id) callback(session)
      })
    }))
  })
}

contextBridge.exposeInMainWorld('electronAPI', {
  edition,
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
  resetSettings: () => ipcRenderer.invoke('settings:reset'),
  choosePDF: () => ipcRenderer.invoke('pdf:choose'),
  readPDF: path => ipcRenderer.invoke('pdf:read', path),
  openPDF: path => ipcRenderer.invoke('pdf:open', path),
  readPDFRange: (path, begin, end) => ipcRenderer.invoke('pdf:range', path, begin, end),
  ...(edition === 'extended' && {
    getAutomations: () => ipcRenderer.invoke('automations:list'),
    saveAutomation: rule => ipcRenderer.invoke('automations:save', rule),
    removeAutomation: id => ipcRenderer.invoke('automations:remove', id),
    onAutomationResult: callback => ipcRenderer.on('automations:result', (event, result) => callback(result)),
    getRemoteControlStatus: () => ipcRenderer.invoke('remote:status'),
    setRemoteControlEnabled: enabled => ipcRenderer.invoke('remote:set-enabled', enabled),
    onRemoteRequest: callback => ipcRenderer.on('remote:request', (event, request) => callback(request)),
    replyRemoteRequest: (id, result) => ipcRenderer.invoke('remote:reply', id, result)
  }),
  setLanguage: (language, primary, secondary) => ipcRenderer.invoke('app:set-language', language, primary, secondary),
  checkForAppUpdate: () => ipcRenderer.invoke('app:check-for-update'),
  downloadAppUpdate: () => ipcRenderer.invoke('app:download-update'),
  openGitHubProject: () => ipcRenderer.invoke('app:open-github-project'),
  openUserGuide: () => ipcRenderer.invoke('app:open-user-guide'),
  reportIssue: () => ipcRenderer.invoke('app:report-issue'),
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
