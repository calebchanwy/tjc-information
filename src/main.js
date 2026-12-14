const { app, BrowserWindow, screen, ipcMain } = require('electron')
const path = require('path')
const presentation = require('./presentation')
const deviceSettings = require('./device-settings')

const iconPath = path.join(__dirname, '..', 'assets', process.platform === 'win32' ? 'tjcbird.ico' : 'tjcbird.png')
let adminWindow = null
let projectorWindow = null
let liveSlide = presentation.defaults('welcome')
let projectorDisplayId = null
let deviceSettingsError = ''
let movingProjector = false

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
      const [width, height] = projectorWindow.getContentSize()
      adminWindow.webContents.send('projector:size', { width, height })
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
  projectorWindow.on('closed', () => { projectorWindow = null })
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.setIcon(iconPath)
  try {
    projectorDisplayId = deviceSettings.readDeviceSettings(app.getPath('userData')).projectorDisplayId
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

ipcMain.handle('verse:update', (event, data) => {
  if (!adminWindow || event.sender !== adminWindow.webContents) {
    return { ok: false, error: 'Only the admin window can update the projector.' }
  }
  if (!projectorWindow || projectorWindow.isDestroyed()) {
    return { ok: false, error: 'Projector window is closed. Restart the application to reconnect.' }
  }
  const nextSlide = presentation.normalize(data)
  if (nextSlide.embedWebsite) {
    try {
      presentation.websiteURL(nextSlide.websiteUrl)
    } catch (error) {
      return { ok: false, error: error.message }
    }
  }
  liveSlide = nextSlide
  projectorWindow.webContents.send('verse:update', liveSlide)
  return { ok: true }
})
ipcMain.handle('verse:current', () => liveSlide)
ipcMain.handle('projector:size', () => {
  if (!projectorWindow || projectorWindow.isDestroyed()) return null
  const [width, height] = projectorWindow.getContentSize()
  return { width, height }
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
    deviceSettings.writeDeviceSettings(app.getPath('userData'), { projectorDisplayId: id })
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