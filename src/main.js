const { app, BrowserWindow, screen, ipcMain } = require('electron')
const path = require('path')

let adminWindow = null
let projectorWindow = null

function createWindows() {
  const displays = screen.getAllDisplays()
  console.log('displays found:', displays.length)
  displays.forEach((d, i) => console.log(`display[${i}] bounds:`, d.bounds))

  // Admin window on primary display
  adminWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    autoHideMenuBar: true,
    // explicitly set a non-deprecated title bar style on macOS
    titleBarStyle: process.platform === 'darwin' ? 'default' : undefined,
    icon: path.join(__dirname, '..', 'assets', 'tjcbird.png')
  })
  adminWindow.loadFile(path.join(__dirname, 'admin.html'))

  // Projector window: use second display if available, otherwise primary
  const targetDisplay = displays.length > 1 ? displays[1] : displays[0]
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
    // ensure no deprecated macOS window types are used
    titleBarStyle: process.platform === 'darwin' ? 'default' : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  projectorWindow.loadFile(path.join(__dirname, 'projector.html'))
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
  createWindows()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindows()
    }
  })
})

ipcMain.on('verse:update', (event, data) => {
  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.webContents.send('verse:update', data)
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})