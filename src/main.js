const { app, BrowserWindow, screen, ipcMain, shell, dialog } = require('electron')
const path = require('path')
const presentation = require('./presentation')
const deviceSettings = require('./device-settings')
const { checkForUpdate } = require('./app-updates')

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
let availableUpdate = null
let checkingForUpdate = false
let checkedUpdateOnLaunch = false

function monitorState() {
  const displays = screen.getAllDisplays()
  const primary = screen.getPrimaryDisplay()
  const active = projectorWindow && !projectorWindow.isDestroyed()
    ? screen.getDisplayMatching(projectorWindow.getBounds()).id : null
  return {
    displays: displays.map(display => ({
      id: display.id, label: display.label || 'Monitor',
      width: display.bounds.width, height: display.bounds.height,
      primary: display.id === primary.id
    })),
    savedDisplayId: projectorDisplayId, activeDisplayId: active,
    warning: deviceSettingsError || (projectorDisplayId !== null && !displays.some(display => display.id === projectorDisplayId)
      ? 'Your saved monitor is disconnected. Using an available display; the saved preference is retained.' : '')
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
  if (!window || window.isDestroyed()) throw new Error('Projector window is closed. Restart the application to reconnect.')
  if (window.isFullScreen()) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        window.removeListener('leave-full-screen', done)
        reject(new Error('The projector did not exit fullscreen. Try again.'))
      }, 5000)
      function done() {
        clearTimeout(timer)
        resolve()
      }
      window.once('leave-full-screen', done)
      window.setFullScreen(false)
    })
  }
  if (window.isDestroyed()) throw new Error('Projector window closed while changing monitors.')
  window.setBounds(display.bounds)
  window.setFullScreen(true)
}

function createWindows() {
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
      contextIsolation: true,
      nodeIntegration: false
    },
    autoHideMenuBar: true,
    // explicitly set a non-deprecated title bar style on macOS
    titleBarStyle: process.platform === 'darwin' ? 'default' : undefined,
    icon: iconPath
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
    fullscreenable: true,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    icon: iconPath,
    // ensure no deprecated macOS window types are used
    titleBarStyle: process.platform === 'darwin' ? 'default' : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  projectorWindow.loadFile(path.join(__dirname, 'projector.html'))
  projectorWindow.on('resize', () => {
    if (adminWindow && !adminWindow.isDestroyed()) {
      adminWindow.webContents.send('projector:size', projectorSize())
      notifyMonitors()
    }
  })
  projectorWindow.once('ready-to-show', () => {
    try {
      projectorWindow.show()
      projectorWindow.setFullScreen(true)
      projectorWindow.focus()
      console.log('projector shown')
    } catch (err) {
      console.error('failed to show projector window', err)
    }
  })
  projectorWindow.webContents.on('did-finish-load', () => {
    console.log('projector did-finish-load')
  })

  adminWindow.on('closed', () => { adminWindow = null })
  projectorWindow.on('closed', () => {
    projectorWindow = null
    if (adminWindow && !adminWindow.isDestroyed()) adminWindow.webContents.send('verse:update', null)
  })
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.setIcon(iconPath)
  try {
    const saved = deviceSettings.readDeviceSettings(app.getPath('userData'))
    projectorDisplayId = saved.projectorDisplayId
    projectorAspectRatio = saved.projectorAspectRatio
  } catch (error) {
    console.error('Unable to load device settings', error)
    deviceSettingsError = 'Device settings could not be loaded. Choose a monitor to save a new preference.'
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
  return adminWindow && event.sender === adminWindow.webContents && event.senderFrame === adminWindow.webContents.mainFrame
}

async function runUpdateCheck() {
  if (!app.isPackaged) return { ok: false, error: 'Update checks are available in the packaged desktop app.' }
  if (checkingForUpdate) return { ok: false, error: 'An update check is already in progress.' }
  checkingForUpdate = true
  availableUpdate = null
  try {
    availableUpdate = await checkForUpdate(app.getVersion(), {
      platform: process.platform,
      arch: process.platform === 'darwin' && app.runningUnderARM64Translation ? 'arm64' : process.arch,
      appImage: process.platform === 'linux' && Boolean(process.env.APPIMAGE)
    })
    return { ok: true, version: availableUpdate?.version ?? null }
  } catch (error) {
    console.error('Unable to check GitHub for updates', error)
    return { ok: false, error: 'Unable to check for updates. Check your connection and try again, or visit GitHub Releases.' }
  } finally {
    checkingForUpdate = false
  }
}

async function openUpdateDownload() {
  if (!availableUpdate) return { ok: false, error: 'Check for updates before downloading.' }
  try {
    await shell.openExternal(availableUpdate.downloadUrl)
    return { ok: true }
  } catch (error) {
    console.error('Unable to open the update in the browser', error)
    return { ok: false, error: 'Unable to open the browser. Try again or visit GitHub Releases.' }
  }
}

// Launch checks fail silently; users can retry from Settings.
async function promptForUpdateOnLaunch() {
  const result = await runUpdateCheck()
  if (!result.ok || !result.version || !adminWindow || adminWindow.isDestroyed()) return
  const { response } = await dialog.showMessageBox(adminWindow, {
    type: 'info',
    buttons: ['Download from GitHub', 'Later'],
    defaultId: 0,
    cancelId: 1,
    title: 'Update available',
    message: `Version ${result.version} is available.`,
    detail: `You have version ${app.getVersion()}. Download the installer in your browser, then close the app and install it when convenient. You can also update later from Settings → App updates.`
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

ipcMain.handle('verse:update', (event, data, options) => {
  if (!adminWindow || event.sender !== adminWindow.webContents) {
    return { ok: false, error: 'Only the admin window can update the projector.' }
  }
  if (!projectorWindow || projectorWindow.isDestroyed()) {
    return { ok: false, error: 'Projector window is closed. Restart the application to reconnect.' }
  }
  const nextSlide = presentation.normalize(data)
  const selectedType = options?.selectedType ?? nextSlide.type
  if (selectedType !== nextSlide.type &&
      !(nextSlide.type === 'service' && ['bible', 'hymns'].includes(selectedType))) {
    return { ok: false, error: 'Selected card does not match the projector slide.' }
  }
  if (options?.onlyIfLive && selectedType !== liveType) {
    return { ok: false, error: 'That slide is no longer live. The projector was not changed.' }
  }
  if (nextSlide.embedWebsite) {
    try {
      presentation.websiteURL(nextSlide.websiteUrl)
    } catch (error) {
      return { ok: false, error: error.message }
    }
  }
  liveSlide = nextSlide
  liveType = selectedType
  projectorWindow.webContents.send('verse:update', liveSlide)
  return { ok: true }
})
ipcMain.handle('verse:current', () => projectorWindow && !projectorWindow.isDestroyed()
  ? { ...liveSlide, selectedType: liveType } : null)
ipcMain.handle('projector:google-slides-preview', async event => {
  if (!adminWindow || event.sender !== adminWindow.webContents || event.senderFrame !== adminWindow.webContents.mainFrame) {
    return { ok: false, error: 'Only the admin window can view the live projector preview.' }
  }
  const projector = projectorWindow
  if (!projector || projector.isDestroyed()) return { ok: false, error: 'Projector window is closed.' }
  const slide = liveSlide
  if (!slide.embedWebsite || !presentation.googleSlidesEmbedURL(slide.websiteUrl)) {
    return { ok: false, error: 'No Google Slides deck is live.' }
  }
  const image = await projector.webContents.capturePage()
  if (slide !== liveSlide || projector !== projectorWindow || image.isEmpty()) {
    return { ok: false, error: 'The live projector preview is not ready yet.' }
  }
  const thumbnail = image.getSize().width > 720 ? image.resize({ width: 720 }) : image
  return { ok: true, image: `data:image/jpeg;base64,${thumbnail.toJPEG(82).toString('base64')}` }
})
ipcMain.handle('projector:step-google-slides', async (event, direction) => {
  if (!adminWindow || event.sender !== adminWindow.webContents || event.senderFrame !== adminWindow.webContents.mainFrame) {
    return { ok: false, error: 'Only the admin window can control the projected slides.' }
  }
  if (direction !== 'previous' && direction !== 'next') return { ok: false, error: 'Invalid slide direction.' }
  if (!projectorWindow || projectorWindow.isDestroyed()) {
    return { ok: false, error: 'Projector window is closed. Restart the application to reconnect.' }
  }
  const deck = liveSlide.embedWebsite && presentation.googleSlidesEmbedURL(liveSlide.websiteUrl)
  if (!deck) return { ok: false, error: 'No Google Slides deck is live.' }

  const frame = projectorWindow.webContents.mainFrame.frames.find(candidate => {
    if (!URL.canParse(candidate.url)) return false
    const url = new URL(candidate.url)
    return url.origin === deck.origin && url.pathname === deck.pathname
  })
  const notReady = { ok: false, error: 'The Google Slides player is not ready. Wait for it to load and try again.' }
  if (!frame) return notReady
  const key = direction === 'previous' ? 'ArrowLeft' : 'ArrowRight'
  const keyCode = direction === 'previous' ? 37 : 39
  try {
    // Send the player's shortcut inside its frame without taking focus from the admin window.
    const sent = await frame.executeJavaScript(`(() => {
      if (location.origin !== ${JSON.stringify(deck.origin)} ||
          location.pathname !== ${JSON.stringify(deck.pathname)} || document.readyState !== 'complete') return false
      const target = document.activeElement || document.body
      for (const type of ['keydown', 'keyup']) {
        target.dispatchEvent(new KeyboardEvent(type, {
          key: '${key}', code: '${key}', keyCode: ${keyCode}, which: ${keyCode}, bubbles: true, cancelable: true
        }))
      }
      return true
    })()`)
    return sent ? { ok: true } : notReady
  } catch (error) {
    console.error('Unable to control the Google Slides player', error)
    return notReady
  }
})
ipcMain.handle('projector:size', projectorSize)
ipcMain.handle('projector:set-aspect-ratio', (event, aspectRatio) => {
  if (!adminWindow || event.sender !== adminWindow.webContents || event.senderFrame !== adminWindow.webContents.mainFrame) {
    return { ok: false, error: 'Only the admin window can change the projector aspect ratio.' }
  }
  if (!presentation.projectorRatios.includes(aspectRatio)) return { ok: false, error: 'Invalid projector aspect ratio.' }
  if (!projectorSize()) return { ok: false, error: 'Projector window is closed.' }
  try {
    deviceSettings.writeDeviceSettings(app.getPath('userData'), { projectorDisplayId, projectorAspectRatio: aspectRatio })
  } catch (error) {
    console.error('Unable to save projector aspect ratio', error)
    return { ok: false, error: `Unable to save projector aspect ratio: ${error.message}` }
  }
  projectorAspectRatio = aspectRatio
  const size = projectorSize()
  projectorWindow.webContents.send('projector:size', size)
  return { ok: true, size }
})
ipcMain.handle('projector:monitors', () => monitorState())
ipcMain.handle('projector:select-monitor', async (event, id) => {
  if (!adminWindow || event.sender !== adminWindow.webContents) return { ok: false, error: 'Only the admin window can change the projector monitor.' }
  if (movingProjector) return { ok: false, error: 'A monitor change is already in progress.' }
  const display = screen.getAllDisplays().find(display => display.id === id)
  if (!display) return { ok: false, error: 'That monitor is no longer connected. Choose another monitor.' }
  movingProjector = true
  try {
    await moveProjector(display)
    deviceSettings.writeDeviceSettings(app.getPath('userData'), { projectorDisplayId: id, projectorAspectRatio })
    projectorDisplayId = id
    deviceSettingsError = ''
    notifyMonitors()
    return { ok: true, state: monitorState() }
  } catch (error) {
    console.error('Unable to change projector monitor', error)
    return { ok: false, error: `Monitor change could not be completed and saved: ${error.message}`, state: monitorState() }
  } finally {
    movingProjector = false
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})