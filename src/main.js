const { app, BrowserWindow, screen, ipcMain, shell, dialog } = require('electron')
const path = require('path')
const presentation = require('./presentation')
const deviceSettings = require('./device-settings')
const { createSettingsStore, readBackup } = require('./settings-store')
const { checkForUpdate } = require('./app-updates')
const { createPDFFiles } = require('./pdf-files')
const { pathToFileURL } = require('node:url')
const i18n = require('./i18n/i18n')

const edition = app.isPackaged ? require('../package.json').edition : app.commandLine.getSwitchValue('edition') || 'extended'
if (edition !== 'standard' && edition !== 'extended') throw new Error(`Unknown application edition: ${edition}`)
const iconFile = { darwin: 'tjcbird-mac.png', win32: 'tjcbird.ico' }
const iconPath = path.join(__dirname, '..', 'assets', iconFile[process.platform] || 'tjcbird.png')
let adminWindow = null
let projectorWindow = null
let liveSlide = presentation.defaults('welcome')
let liveType = liveSlide.type
let projectorDisplayId = null
let projectorAspectRatio = 'auto'
let deviceSettingsError = ''
let movingProjector = false
let projectorResizeTimer = null
let lastProjectorPreview = null
let projectorPreviewDirty = true
let projectorPreviewRevision = 0
let pendingProjectorCapture = null
let settingsRevision = 0
let slideUpdateRevision = 0
let projectorGeneration = 0
let youtubeState = null
let youtubeCommandId = 0
const youtubeCommands = new Map()
let availableUpdate = null
let checkingForUpdate = false
let checkedUpdateOnLaunch = false
let language = i18n.defaultLanguage
const settingsDirectory = process.platform === 'darwin' && app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')
  ? path.join(app.getPath('appData'), 'tjc-information') : app.getPath('userData')
const store = createSettingsStore(settingsDirectory)
let integrations
let remoteControl
if (edition === 'extended') {
  const adminURL = pathToFileURL(path.join(__dirname, 'admin.html')).href
  const isControlCenter = event => isAdminFrame(event) && event.senderFrame.url === adminURL
  try {
    integrations = require('./integrations/registry').registerIntegrations({
      ipcMain, store, isAdminFrame: isControlCenter
    })
  } catch (error) {
    console.error('Unable to initialize integrations', error)
  }
  try {
    remoteControl = require('./remote/bridge').registerRemoteControl({
      ipcMain, getAdminWindow: () => adminWindow, isAdminFrame: isControlCenter,
      getPreview: async () => (await captureProjectorImage()).jpeg,
      getYouTube(type) {
        if (!projectorWindow || projectorWindow.isDestroyed() || !matchesLiveYouTube(type, liveSlide.websiteUrl)) return
        return {
          url: presentation.youtubeURL(liveSlide.websiteUrl), generation: projectorGeneration,
          player: youtubeState ?? { ready: false, state: -1, error: null, currentTime: null, timestamp: null }
        }
      },
      controlYouTube: command => controlLiveYouTube(liveType, liveSlide.websiteUrl, command.playback, command.generation)
    })
  } catch (error) {
    console.error('Unable to initialize remote control', error)
  }
}
const pdfFiles = createPDFFiles({
  dialog,
  getAdminWindow: () => adminWindow,
  isAdminFrame,
  isReaderFrame: event => isAdminFrame(event) || Boolean(projectorWindow &&
    !projectorWindow.isDestroyed() && event.sender === projectorWindow.webContents &&
    event.senderFrame === projectorWindow.webContents.mainFrame),
  translate: t
})

// Messages shown in the Control Center follow the language chosen there.
function t(key, params) {
  return i18n.translate(language, key, params)
}

function monitorState() {
  const displays = screen.getAllDisplays()
  const primary = screen.getPrimaryDisplay()
  const active = projectorWindow && !projectorWindow.isDestroyed()
    ? screen.getDisplayMatching(projectorWindow.getBounds()).id : null
  return {
    displays: displays.map(display => ({
      id: display.id, label: display.label || t('main.monitorFallback'),
      width: display.bounds.width, height: display.bounds.height,
      primary: display.id === primary.id
    })),
    savedDisplayId: projectorDisplayId, activeDisplayId: active,
    warning: deviceSettingsError ? t(deviceSettingsError)
      : projectorDisplayId !== null && !displays.some(display => display.id === projectorDisplayId)
        ? t('main.savedMonitorDisconnected') : ''
  }
}

function notifyMonitors() {
  if (adminWindow && !adminWindow.isDestroyed()) {
    adminWindow.webContents.send('projector:monitors', monitorState())
  }
}

function projectorSize() {
  if (!projectorWindow || projectorWindow.isDestroyed()) return null
  const [width, height] = projectorWindow.getContentSize()
  return { width, height, aspectRatio: projectorAspectRatio }
}

async function moveProjector(display) {
  const window = projectorWindow
  if (!window || window.isDestroyed()) throw new Error(t('main.projectorClosedRestart'))
  if (process.platform === 'darwin' && window.isFullScreen()) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        window.removeListener('leave-full-screen', done)
        reject(new Error(t('main.fullscreenTimeout')))
      }, 5000)
      function done() {
        clearTimeout(timer)
        resolve()
      }
      window.once('leave-full-screen', done)
      window.setFullScreen(false)
    })
  }
  if (window.isDestroyed()) throw new Error(t('main.projectorClosedWhileMoving'))
  window.setBounds(display.bounds, false)
  if (process.platform === 'darwin') window.setFullScreen(true)
}

function createWindows() {
  if (!deviceSettingsError) {
    try {
      store.clearSession()
    } catch (error) {
      console.error('Unable to clear sermon data on startup', error)
      deviceSettingsError = 'main.clearSessionFailed'
      dialog.showErrorBox(t('main.clearSessionTitle'), t('main.clearSessionFailed'))
    }
  }
  const controls = store.controls
  const pair = i18n.resolveProjectorLanguages(controls?.primaryLanguage, controls?.secondaryLanguage, language, controls?.slideLanguage)
  const slideLanguage = pair.primary === 'en' ? pair.secondary : pair.primary
  liveSlide = presentation.normalize({
    ...presentation.defaults('welcome', slideLanguage),
    ...controls?.drafts?.welcome,
    ...controls?.shared,
    type: 'welcome',
    primaryLanguage: pair.primary,
    serviceSchedule: controls?.settings?.serviceSchedule ?? [],
    scheduleEnabled: controls?.settings?.scheduleEnabled ?? true
  }, slideLanguage)
  liveType = liveSlide.type
  projectorGeneration++
  youtubeState = null
  lastProjectorPreview = null
  projectorPreviewDirty = true
  projectorPreviewRevision++
  const displays = screen.getAllDisplays()
  console.log('displays found:', displays.length)
  displays.forEach((d, i) => console.log(`display[${i}] bounds:`, d.bounds))

  // Admin window on primary display
  adminWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 1000,
    minHeight: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: [`--tjc-admin-edition=${edition}`],
      contextIsolation: true,
      nodeIntegration: false
    },
    autoHideMenuBar: true,
    // explicitly set a non-deprecated title bar style on macOS
    titleBarStyle: process.platform === 'darwin' ? 'default' : undefined,
    icon: iconPath
  })
  adminWindow.webContents.on('render-process-gone', () => integrations?.disconnectAll())
  adminWindow.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) integrations?.disconnectAll()
  })
  adminWindow.loadFile(path.join(__dirname, 'admin.html'))
  adminWindow.webContents.once('did-finish-load', () => {
    if (checkedUpdateOnLaunch) return
    checkedUpdateOnLaunch = true
    promptForUpdateOnLaunch()
  })

  const targetDisplay = deviceSettings.selectDisplay(displays, projectorDisplayId)
  const bounds = targetDisplay.bounds

  projectorWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    thickFrame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: process.platform === 'darwin',
    show: false,
    skipTaskbar: false,
    icon: iconPath,
    // ensure no deprecated macOS window types are used
    titleBarStyle: process.platform === 'darwin' ? 'default' : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  projectorWindow.webContents.on('did-frame-finish-load', (event, isMainFrame) => {
    if (isMainFrame || !liveSlide.embedWebsite || !presentation.googleSlidesEmbedURL(liveSlide.websiteUrl)) return
    projectorPreviewDirty = true
    projectorPreviewRevision++
    if (adminWindow && !adminWindow.isDestroyed()) {
      adminWindow.webContents.send('projector:preview-ready')
    }
  })
  projectorWindow.webContents.session.webRequest.onBeforeSendHeaders({
    urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*']
  }, (details, callback) => {
    if (details.resourceType === 'subFrame' && details.webContentsId != null &&
        (details.webContentsId === adminWindow?.webContents.id || details.webContentsId === projectorWindow?.webContents.id)) {
      details.requestHeaders.Referer = 'https://github.com/calebchanwy/tjc-information'
    }
    callback({ requestHeaders: details.requestHeaders })
  })
  projectorWindow.loadFile(path.join(__dirname, 'projector.html'))
  projectorWindow.on('resize', () => {
    projectorPreviewDirty = true
    projectorPreviewRevision++
    clearTimeout(projectorResizeTimer)
    projectorResizeTimer = setTimeout(() => {
      projectorResizeTimer = null
      if (!projectorWindow || projectorWindow.isDestroyed()) return
      if (adminWindow && !adminWindow.isDestroyed()) {
        adminWindow.webContents.send('projector:size', projectorSize())
        notifyMonitors()
      }
    }, 50)
  })
  projectorWindow.once('ready-to-show', () => {
    try {
      projectorWindow.show()
      if (process.platform === 'darwin') projectorWindow.setFullScreen(true)
      else projectorWindow.setBounds(bounds, false)
      projectorWindow.focus()
      console.log('projector shown')
    } catch (err) {
      console.error('failed to show projector window', err)
    }
  })
  projectorWindow.webContents.on('did-finish-load', () => {
    console.log('projector did-finish-load')
  })

  adminWindow.on('closed', () => {
    integrations?.disconnectAll()
    remoteControl?.shutdown()
    adminWindow = null
    if (projectorWindow && !projectorWindow.isDestroyed()) projectorWindow.close()
  })
  projectorWindow.on('closed', () => {
    projectorWindow = null
    integrations?.cancelOutput()
    youtubeState = null
    if (adminWindow && !adminWindow.isDestroyed()) adminWindow.webContents.send('verse:update', null)
  })
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin') app.dock.setIcon(iconPath)
  try {
    const saved = store.load()
    projectorDisplayId = saved.device.projectorDisplayId
    projectorAspectRatio = saved.device.projectorAspectRatio
    language = i18n.resolveLanguage(saved.controls?.language)
    await pdfFiles.authorizePersistedReference(saved.controls?.drafts?.pdf?.pdfPath)
  } catch (error) {
    console.error('Unable to load saved settings', error)
    deviceSettingsError = 'main.deviceSettingsUnreadable'
  }
  createWindows()
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, notifyMonitors)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindows()
    }
  })
})

ipcMain.handle('app:version', () => app.getVersion())

function isAdminFrame(event) {
  return adminWindow && !adminWindow.isDestroyed() &&
    event.sender === adminWindow.webContents && event.senderFrame === adminWindow.webContents.mainFrame
}

ipcMain.handle('pdf:choose', event => pdfFiles.choosePDF(event))
ipcMain.handle('pdf:read', (event, filePath) => pdfFiles.readPDF(event, filePath))
ipcMain.handle('pdf:open', (event, filePath) => pdfFiles.openPDF(event, filePath))
ipcMain.handle('pdf:range', (event, filePath, begin, end) => pdfFiles.readPDFRange(event, filePath, begin, end))

// Saves must be acknowledged before the editor advances its saved baseline.
ipcMain.on('settings:load', event => {
  if (!isAdminFrame(event)) {
    event.returnValue = { ok: false }
    return
  }
  event.returnValue = { ok: !deviceSettingsError, controls: store.controls, revision: settingsRevision }
})

ipcMain.handle('settings:save', async (event, request) => {
  if (!isAdminFrame(event) || deviceSettingsError) {
    return { ok: false, error: 'Unable to save settings from this window.' }
  }
  const { revision, controls } = request ?? {}
  if (!Number.isSafeInteger(revision) || revision <= settingsRevision) {
    return { ok: false, error: 'The settings save request is out of date.' }
  }
  settingsRevision = revision
  try {
    await store.saveAsync(controls)
    return { ok: true }
  } catch (error) {
    console.error('Unable to save settings', error)
    return { ok: false, error: error.message }
  }
})

ipcMain.on('settings:flush', (event, controls) => {
  if (!isAdminFrame(event) || deviceSettingsError) {
    event.returnValue = false
    return
  }
  const { revision, controls: snapshot } = controls ?? {}
  if (!Number.isSafeInteger(revision) || revision <= settingsRevision) {
    event.returnValue = false
    return
  }
  settingsRevision = revision
  try {
    store.save(snapshot)
    event.returnValue = true
  } catch (error) {
    console.error('Unable to flush settings before closing', error)
    event.returnValue = false
  }
})

const backupFilters = [{ name: 'TJC Information', extensions: ['json'] }]
ipcMain.handle('settings:backup', async event => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can export settings.')
  const { canceled, filePath } = await dialog.showSaveDialog(adminWindow, {
    title: t('settings.backup'), defaultPath: 'TJC-Information-backup.json', filters: backupFilters
  })
  if (canceled) return false
  store.exportTo(filePath)
  return true
})

ipcMain.handle('settings:restore', async event => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can restore settings.')
  const { canceled, filePaths } = await dialog.showOpenDialog(adminWindow, {
    title: t('settings.restore'), filters: backupFilters, properties: ['openFile']
  })
  if (canceled) return
  const backup = readBackup(filePaths[0])
  const { response } = await dialog.showMessageBox(adminWindow, {
    type: 'warning', buttons: [t('settings.cancel'), t('settings.restoreRestart')],
    defaultId: 0, cancelId: 0, message: t('settings.confirmRestore'), detail: t('settings.restoreWarning')
  })
  if (response !== 1) return
  await integrations?.disconnectAll()
  store.restore(backup)
  app.relaunch()
  app.exit(0)
})

ipcMain.handle('settings:reset', async event => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can reset the app.')
  const { response } = await dialog.showMessageBox(adminWindow, {
    type: 'warning', buttons: [t('settings.cancel'), t('settings.resetRestart')],
    defaultId: 0, cancelId: 0, message: t('settings.confirmReset'), detail: t('settings.resetWarning')
  })
  if (response !== 1) return false
  const previousRevision = settingsRevision
  // Late saves from the window must not recreate the files being deleted.
  settingsRevision = Number.MAX_SAFE_INTEGER
  try {
    await integrations?.disconnectAll()
    await adminWindow.webContents.session.clearStorageData()
    store.reset()
  } catch (error) {
    settingsRevision = previousRevision
    throw error
  }
  app.relaunch()
  app.exit(0)
})

ipcMain.handle('app:set-language', (event, id, primary, secondary) => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can change the language.')
  const next = i18n.resolveLanguage(id)
  const pair = primary === undefined && secondary === undefined
    ? { primary: liveSlide.primaryLanguage, secondary: liveSlide.slideLanguage }
    : i18n.resolveProjectorLanguages(primary, secondary)
  const slideLanguage = primary === undefined && secondary === undefined
    ? i18n.resolveSlideLanguage(next, liveSlide.slideLanguage)
    : pair.primary === 'en' ? pair.secondary : pair.primary
  if (next === language && slideLanguage === liveSlide.slideLanguage && pair.primary === liveSlide.primaryLanguage) return
  language = next
  if (slideLanguage !== liveSlide.slideLanguage || pair.primary !== liveSlide.primaryLanguage) {
    if (liveSlide.embedWebsite || liveSlide.type === 'blank') {
      // Keep the same deck for in-flight preview captures and navigation.
      liveSlide.slideLanguage = slideLanguage
      liveSlide.primaryLanguage = pair.primary
    } else {
      // Reuse the actual output, not a draft that may contain unsent edits.
      liveSlide = presentation.normalize({ ...liveSlide, primaryLanguage: pair.primary }, slideLanguage)
      if (projectorWindow && !projectorWindow.isDestroyed()) projectorWindow.webContents.send('verse:update', liveSlide)
    }
  }
  notifyMonitors()
})

async function runUpdateCheck() {
  if (!app.isPackaged) return { ok: false, error: t('main.updatesPackagedOnly') }
  if (checkingForUpdate) return { ok: false, error: t('main.updateCheckInProgress') }
  checkingForUpdate = true
  availableUpdate = null
  try {
    availableUpdate = await checkForUpdate(app.getVersion(), {
      edition,
      platform: process.platform,
      arch: app.runningUnderARM64Translation ? 'arm64' : process.arch,
      appImage: process.platform === 'linux' && Boolean(process.env.APPIMAGE)
    })
    return { ok: true, version: availableUpdate?.version ?? null }
  } catch (error) {
    console.error('Unable to check GitHub for updates', error)
    return { ok: false, error: t('main.updateCheckFailed') }
  } finally {
    checkingForUpdate = false
  }
}

async function openUpdateDownload() {
  if (!availableUpdate) return { ok: false, error: t('main.checkBeforeDownload') }
  try {
    await shell.openExternal(availableUpdate.downloadUrl)
    return { ok: true }
  } catch (error) {
    console.error('Unable to open the update in the browser', error)
    return { ok: false, error: t('main.browserOpenFailed') }
  }
}

// Launch checks fail silently; users can retry from Settings.
async function promptForUpdateOnLaunch() {
  const result = await runUpdateCheck()
  if (!result.ok || !result.version || !adminWindow || adminWindow.isDestroyed()) return
  const { response } = await dialog.showMessageBox(adminWindow, {
    type: 'info',
    buttons: [t('settings.downloadUpdate'), t('main.later')],
    defaultId: 0,
    cancelId: 1,
    title: t('main.updateTitle'),
    message: t('settings.updateAvailable', { version: result.version }),
    detail: t('main.updateDetail', { installed: app.getVersion() })
  })
  if (response === 0) await openUpdateDownload()
}

ipcMain.handle('app:check-for-update', async event => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can check for updates.')
  return runUpdateCheck()
})

ipcMain.handle('app:download-update', async event => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can open the update download.')
  return openUpdateDownload()
})

ipcMain.handle('app:open-github-project', async event => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can open the GitHub project.')
  await shell.openExternal('https://github.com/calebchanwy/tjc-information')
})

ipcMain.handle('app:open-user-guide', async event => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can open the user guide.')
  await shell.openExternal('https://calebchanwy.github.io/tjc-information/')
})

ipcMain.handle('app:report-issue', async event => {
  if (!isAdminFrame(event)) throw new Error('Only the admin window can report an issue.')
  await shell.openExternal('https://github.com/calebchanwy/tjc-information/issues/new/choose')
})

ipcMain.handle('verse:update', async (event, data, options) => {
  if (!adminWindow || adminWindow.isDestroyed() || event.sender !== adminWindow.webContents) {
    return { ok: false, error: 'Only the admin window can update the projector.' }
  }
  if (!projectorWindow || projectorWindow.isDestroyed()) {
    return { ok: false, error: t('main.projectorClosedRestart') }
  }
  const nextSlide = presentation.normalize(data, liveSlide.slideLanguage)
  const selectedType = options?.selectedType ?? nextSlide.type
  if (selectedType !== nextSlide.type &&
      !(nextSlide.type === 'service' && ['bible', 'hymns'].includes(selectedType))) {
    return { ok: false, error: 'Selected card does not match the projector slide.' }
  }
  if (options?.onlyIfLive && selectedType !== liveType) {
    return { ok: false, error: t('main.slideNoLongerLive') }
  }
  if (nextSlide.embedWebsite) {
    try {
      presentation.websiteURL(nextSlide.websiteUrl)
    } catch (error) {
      return { ok: false, error: error.message }
    }
  }
  const updateRevision = ++slideUpdateRevision
  if (nextSlide.type === 'pdf') {
    const result = await pdfFiles.validatePDF(event, nextSlide.pdfPath)
    if (!result.ok) return result
    if (!isAdminFrame(event)) return { ok: false, error: t('pdf.notAuthorized') }
    if (!projectorWindow || projectorWindow.isDestroyed()) {
      return { ok: false, error: t('main.projectorClosedRestart') }
    }
    if (updateRevision !== slideUpdateRevision || (options?.onlyIfLive && selectedType !== liveType)) {
      return { ok: false, error: t('main.slideNoLongerLive') }
    }
    nextSlide.pdfPath = result.path
    nextSlide.pdfName = result.name
  }
  const changed = selectedType !== liveType
  liveSlide = nextSlide
  liveType = selectedType
  projectorGeneration++
  youtubeState = null
  projectorPreviewDirty = true
  projectorPreviewRevision++
  if (!nextSlide.embedWebsite) lastProjectorPreview = null
  projectorWindow.webContents.send('verse:update', liveSlide, projectorGeneration)
  if (changed) {
    if (options?.automated) integrations?.cancelOutput()
    else integrations?.outputChanged(event, selectedType)
  }
  return { ok: true }
})
ipcMain.handle('verse:current', () => projectorWindow && !projectorWindow.isDestroyed()
  ? { ...liveSlide, selectedType: liveType, projectorGeneration } : null)
async function captureProjectorImage() {
  const projector = projectorWindow
  if (!projector || projector.isDestroyed()) throw new Error(t('main.projectorClosed'))
  const slide = liveSlide
  const revision = projectorPreviewRevision
  if (!pendingProjectorCapture || pendingProjectorCapture.slide !== slide ||
      pendingProjectorCapture.projector !== projector || pendingProjectorCapture.revision !== revision) {
    const pending = { slide, projector, revision }
    pending.promise = (async () => {
      const image = await projector.webContents.capturePage()
      if (image.isEmpty()) return null
      const thumbnail = image.getSize().width > 720 ? image.resize({ width: 720 }) : image
      const jpeg = thumbnail.toJPEG(82)
      return { jpeg }
    })().finally(() => {
      if (pendingProjectorCapture === pending) pendingProjectorCapture = null
    })
    pendingProjectorCapture = pending
  }
  const captured = await pendingProjectorCapture.promise
  if (slide !== liveSlide || projector !== projectorWindow || revision !== projectorPreviewRevision || !captured) {
    throw new Error(t('main.previewNotReady'))
  }
  return { slide, jpeg: captured.jpeg }
}

async function projectorPreview(hasImage, force) {
  if (lastProjectorPreview?.slide === liveSlide && !projectorPreviewDirty && force !== true) {
    return hasImage === true
      ? { ok: true, unchanged: true }
      : { ok: true, image: lastProjectorPreview.dataURL }
  }
  let captured
  try {
    captured = await captureProjectorImage()
  } catch (error) {
    return { ok: false, error: error.message }
  }
  const { slide, jpeg } = captured
  if (lastProjectorPreview?.slide === slide && lastProjectorPreview.jpeg.equals(jpeg)) {
    projectorPreviewDirty = false
    return hasImage === true
      ? { ok: true, unchanged: true }
      : { ok: true, image: lastProjectorPreview.dataURL }
  }
  const dataURL = `data:image/jpeg;base64,${jpeg.toString('base64')}`
  lastProjectorPreview = { slide, jpeg, dataURL }
  projectorPreviewDirty = false
  return { ok: true, image: dataURL }
}

ipcMain.handle('projector:google-slides-preview', async (event, hasImage, force) => {
  if (!isAdminFrame(event)) return { ok: false, error: 'Only the admin window can view the live projector preview.' }
  if (!projectorWindow || projectorWindow.isDestroyed()) return { ok: false, error: t('main.projectorClosed') }
  if (!liveSlide.embedWebsite || !presentation.googleSlidesEmbedURL(liveSlide.websiteUrl)) {
    return { ok: false, error: t('main.noGoogleSlides') }
  }
  return projectorPreview(hasImage, force)
})

function matchesLiveYouTube(type, url) {
  return type === liveType && typeof url === 'string' && liveSlide.embedWebsite &&
    liveSlide.websiteUrl === url && Boolean(presentation.youtubeURL(url))
}
function isProjectorFrame(event) {
  return projectorWindow && !projectorWindow.isDestroyed() &&
    event.sender === projectorWindow.webContents && event.senderFrame === projectorWindow.webContents.mainFrame
}
ipcMain.on('projector:youtube-state', (event, state) => {
  if (!isProjectorFrame(event) || !state || state.generation !== projectorGeneration ||
      !matchesLiveYouTube(liveType, liveSlide.websiteUrl) || typeof state.ready !== 'boolean' ||
      ![-1, 0, 1, 2, 3, 5].includes(state.state) ||
      ![null, 'timeout', 2, 5, 100, 101, 150, 153].includes(state.error)) return
  const noTime = state.currentTime == null && state.timestamp == null
  if (!noTime && (!Number.isFinite(state.currentTime) || state.currentTime < 0 ||
      !Number.isFinite(state.timestamp) || state.timestamp < 0)) return
  youtubeState = {
    ready: state.ready, state: state.state, error: state.error,
    currentTime: noTime ? null : state.currentTime, timestamp: noTime ? null : state.timestamp
  }
  if (adminWindow && !adminWindow.isDestroyed()) {
    adminWindow.webContents.send('projector:youtube-update', {
      generation: projectorGeneration, type: liveType, url: liveSlide.websiteUrl, player: youtubeState
    })
  }
})
ipcMain.on('projector:youtube-command-result', (event, result) => {
  if (!isProjectorFrame(event) || !result || typeof result.ok !== 'boolean') return
  const pending = youtubeCommands.get(result.id)
  if (!pending || result.generation !== pending.generation) return
  youtubeCommands.delete(result.id)
  clearTimeout(pending.timer)
  pending.resolve(result.ok && projectorGeneration === pending.generation && projectorWindow === pending.projector
    ? { ok: true, generation: projectorGeneration, player: youtubeState } : { ok: false, error: t('main.youtubeNotReady') })
})
ipcMain.handle('projector:youtube-preview', async (event, type, url, hasImage) => {
  if (!isAdminFrame(event)) return { ok: false, error: 'Only the admin window can view the live projector preview.' }
  if (!projectorWindow || projectorWindow.isDestroyed()) return { ok: false, error: t('main.projectorClosed') }
  if (!matchesLiveYouTube(type, url)) return { ok: false, error: t('main.youtubeNotLive') }
  const generation = projectorGeneration
  const result = await projectorPreview(hasImage, true)
  if (generation !== projectorGeneration || !projectorWindow || projectorWindow.isDestroyed() || !matchesLiveYouTube(type, url)) {
    return { ok: false, error: t('main.youtubeNotLive') }
  }
  return { ...result, player: youtubeState ?? { ready: false, state: -1, error: null } }
})
ipcMain.handle('projector:youtube-get-state', (event, type, url) => {
  if (!isAdminFrame(event)) return { ok: false, error: 'Only the admin window can view the live projector preview.' }
  if (!projectorWindow || projectorWindow.isDestroyed()) return { ok: false, error: t('main.projectorClosed') }
  if (!matchesLiveYouTube(type, url)) return { ok: false, error: t('main.youtubeNotLive') }
  return {
    ok: true, generation: projectorGeneration,
    player: youtubeState ?? { ready: false, state: -1, error: null, currentTime: null, timestamp: null }
  }
})
ipcMain.handle('projector:youtube-control', async (event, type, url, action, expectedGeneration) => {
  if (!isAdminFrame(event)) return { ok: false, error: 'Only the admin window can control the projector player.' }
  return controlLiveYouTube(type, url, action, expectedGeneration)
})
async function controlLiveYouTube(type, url, action, expectedGeneration) {
  if (!['play', 'pause'].includes(action)) return { ok: false, error: 'Invalid YouTube command.' }
  if (!projectorWindow || projectorWindow.isDestroyed()) return { ok: false, error: t('main.projectorClosed') }
  if (!matchesLiveYouTube(type, url)) return { ok: false, error: t('main.youtubeNotLive') }
  if (expectedGeneration !== undefined && expectedGeneration !== projectorGeneration) return { ok: false, error: t('main.youtubeNotLive') }
  if (!youtubeState?.ready || youtubeState.error) return { ok: false, error: t('main.youtubeNotReady') }
  if (youtubeCommands.size >= 16) return { ok: false, error: t('main.youtubeNotReady') }
  const id = ++youtubeCommandId
  const generation = projectorGeneration
  const projector = projectorWindow
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      youtubeCommands.delete(id)
      resolve({ ok: false, error: t('main.youtubeNotReady') })
    }, 3000)
    youtubeCommands.set(id, { resolve, timer, generation, projector })
    projector.webContents.send('projector:youtube-command', { id, action, generation })
  })
}
ipcMain.handle('projector:step-google-slides', async (event, direction) => {
  if (!adminWindow || event.sender !== adminWindow.webContents || event.senderFrame !== adminWindow.webContents.mainFrame) {
    return { ok: false, error: 'Only the admin window can control the projected slides.' }
  }
  const slideNumber = Number.isSafeInteger(direction) && direction > 0 ? direction : null
  if (direction !== 'previous' && direction !== 'next' && slideNumber === null) {
    return { ok: false, error: 'Invalid slide direction.' }
  }
  if (!projectorWindow || projectorWindow.isDestroyed()) {
    return { ok: false, error: t('main.projectorClosedRestart') }
  }
  const deck = liveSlide.embedWebsite && presentation.googleSlidesEmbedURL(liveSlide.websiteUrl)
  if (!deck) return { ok: false, error: t('main.noGoogleSlides') }

  const frame = projectorWindow.webContents.mainFrame.frames.find(candidate => {
    if (!URL.canParse(candidate.url)) return false
    const url = new URL(candidate.url)
    return url.origin === deck.origin && url.pathname === deck.pathname
  })
  const notReady = { ok: false, error: t('main.googleSlidesNotReady') }
  if (!frame) return notReady
  const shortcuts = slideNumber === null
    ? [{ key: direction === 'previous' ? 'ArrowLeft' : 'ArrowRight',
      code: direction === 'previous' ? 'ArrowLeft' : 'ArrowRight', keyCode: direction === 'previous' ? 37 : 39 }]
    : [...String(slideNumber)].map(digit => ({ key: digit, code: `Digit${digit}`, keyCode: digit.charCodeAt(0) }))
      .concat({ key: 'Enter', code: 'Enter', keyCode: 13 })
  try {
    // Send the player's shortcut inside its frame without taking focus from the admin window.
    const sent = await frame.executeJavaScript(`(() => {
      if (location.origin !== ${JSON.stringify(deck.origin)} ||
          location.pathname !== ${JSON.stringify(deck.pathname)} || document.readyState !== 'complete') return false
      const target = document.activeElement || document.body
      for (const shortcut of ${JSON.stringify(shortcuts)}) {
        for (const type of ['keydown', 'keyup']) {
          target.dispatchEvent(new KeyboardEvent(type, {
            ...shortcut, which: shortcut.keyCode, bubbles: true, cancelable: true
          }))
        }
      }
      return true
    })()`)
    if (sent) {
      projectorPreviewDirty = true
      projectorPreviewRevision++
    }
    return sent ? { ok: true } : notReady
  } catch (error) {
    console.error('Unable to control the Google Slides player', error)
    return notReady
  }
})
ipcMain.handle('projector:size', projectorSize)
ipcMain.handle('projector:set-aspect-ratio', async (event, aspectRatio) => {
  if (!adminWindow || event.sender !== adminWindow.webContents || event.senderFrame !== adminWindow.webContents.mainFrame) {
    return { ok: false, error: 'Only the admin window can change the projector aspect ratio.' }
  }
  if (!presentation.projectorRatios.includes(aspectRatio)) return { ok: false, error: 'Invalid projector aspect ratio.' }
  if (!projectorSize()) return { ok: false, error: t('main.projectorClosed') }
  try {
    await store.saveDeviceAsync({ projectorDisplayId, projectorAspectRatio: aspectRatio })
  } catch (error) {
    console.error('Unable to save projector aspect ratio', error)
    return { ok: false, error: t('main.aspectSaveFailed', { error: error.message }) }
  }
  projectorAspectRatio = aspectRatio
  const size = projectorSize()
  projectorWindow.webContents.send('projector:size', size)
  return { ok: true, size }
})
ipcMain.handle('projector:monitors', () => monitorState())
ipcMain.handle('projector:select-monitor', async (event, id) => {
  if (!adminWindow || event.sender !== adminWindow.webContents) return { ok: false, error: 'Only the admin window can change the projector monitor.' }
  if (movingProjector) return { ok: false, error: t('main.monitorChangeInProgress') }
  const display = screen.getAllDisplays().find(display => display.id === id)
  if (!display) return { ok: false, error: t('main.monitorDisconnected') }
  movingProjector = true
  try {
    await moveProjector(display)
    await store.saveDeviceAsync({ projectorDisplayId: id, projectorAspectRatio })
    projectorDisplayId = id
    deviceSettingsError = ''
    notifyMonitors()
    return { ok: true, state: monitorState() }
  } catch (error) {
    console.error('Unable to change projector monitor', error)
    return { ok: false, error: t('main.monitorChangeFailed', { error: error.message }), state: monitorState() }
  } finally {
    movingProjector = false
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

if (edition === 'extended') {
  let closing
  let closed = false
  // Let the camera helper, controller socket and remote server close before the process exits.
  app.on('will-quit', event => {
    if (closed) return
    event.preventDefault()
    closing ??= Promise.race([
      Promise.all([integrations?.disconnectAll(), remoteControl?.shutdown()]),
      new Promise(resolve => setTimeout(resolve, 2000))
    ]).finally(() => {
      closed = true
      // Electron ignores app.quit() until this will-quit event has returned.
      setImmediate(() => app.quit())
    })
  })
}