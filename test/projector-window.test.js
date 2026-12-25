const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')

function harness(platform) {
  const windows = []
  const displays = [
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    { id: 2, bounds: { x: -2560, y: -200, width: 2560, height: 1440 } }
  ]
  class Window extends EventEmitter {
    constructor(options) {
      super()
      this.options = options
      this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height }
      this.calls = []
      this.webContents = new EventEmitter()
      this.webContents.session = { webRequest: { onBeforeSendHeaders() {} } }
      this.webContents.send = () => {}
      windows.push(this)
    }
    isDestroyed() { return Boolean(this.destroyed) }
    loadFile(file) { this.file = file }
    show() { this.calls.push('show') }
    focus() { this.calls.push('focus') }
    isFullScreen() { return Boolean(this.fullscreen) }
    setFullScreen(value) {
      this.fullscreen = value
      this.calls.push(['fullscreen', value])
      if (!value) queueMicrotask(() => this.emit('leave-full-screen'))
    }
    setBounds(bounds, animate) {
      this.bounds = { ...bounds }
      this.calls.push(['bounds', { ...bounds }, animate])
    }
    getBounds() { return this.bounds }
    getContentSize() { return [this.bounds.width, this.bounds.height] }
  }
  const dependencies = {
    electron: {
      app: { isPackaged: false, commandLine: { getSwitchValue: () => 'standard' },
        getPath: () => '/test', on() {}, whenReady: () => ({ then() {} }) },
      BrowserWindow: Window,
      screen: { getAllDisplays: () => displays },
      ipcMain: { handle() {}, on() {} }
    },
    path,
    'node:url': require('node:url'),
    './presentation': require('../src/presentation'),
    './device-settings': { selectDisplay: () => displays[1] },
    './settings-store': { createSettingsStore: () => ({ clearSession() {} }) },
    './app-updates': {},
    './pdf-files': { createPDFFiles: () => ({}) },
    './i18n/i18n': require('../src/i18n/i18n')
  }
  const context = vm.createContext({
    require: name => {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`)
      return dependencies[name]
    },
    __dirname: path.join(__dirname, '../src'), process: { platform },
    console: { log() {}, error() {} }, setTimeout, clearTimeout
  })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), context)
  vm.runInContext('createWindows()', context)
  return { windows, displays, context }
}

for (const platform of ['win32', 'darwin', 'linux']) {
  test(`projector uses ${platform === 'darwin' ? 'native fullscreen' : 'windowed fullscreen'} on ${platform}`, async () => {
    const { windows, displays, context } = harness(platform)
    const [admin, projector] = windows
    assert.equal(admin.options.frame, undefined)
    assert.equal(projector.options.frame, false)
    assert.equal(projector.options.skipTaskbar, false)
    assert.equal(projector.options.fullscreenable, platform === 'darwin')
    assert.equal(projector.options.thickFrame, false)
    assert.equal(projector.options.resizable, false)
    assert.equal(projector.options.maximizable, false)
    assert.equal(projector.options.alwaysOnTop, undefined)
    assert.equal(projector.options.webPreferences.backgroundThrottling, false)
    assert.equal(path.basename(projector.file), 'projector.html')
    assert.deepEqual(projector.bounds, displays[1].bounds)
    projector.emit('ready-to-show')
    assert.deepEqual(projector.calls, ['show',
      platform === 'darwin' ? ['fullscreen', true] : ['bounds', displays[1].bounds, false], 'focus'])
    projector.calls.length = 0
    context.display = displays[0]
    await vm.runInContext('moveProjector(display)', context)
    assert.deepEqual(projector.bounds, displays[0].bounds)
    assert.deepEqual(projector.getContentSize(), [1920, 1080])
    assert.deepEqual(projector.calls, platform === 'darwin'
      ? [['fullscreen', false], ['bounds', displays[0].bounds, false], ['fullscreen', true]]
      : [['bounds', displays[0].bounds, false]])
    projector.destroyed = true
    await assert.rejects(vm.runInContext('moveProjector(display)', context), /closed/)
  })
}
