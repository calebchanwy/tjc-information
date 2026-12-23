const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

test('Remote IPC requires trusted admin frames, explicit activation and correlated command replies', async () => {
  const handlers = new Map()
  const changes = []
  let callbacks
  let enabled = false
  const loaded = []
  const dependencies = {
    electron: {
      app: { isPackaged: false, getPath: () => '/test', on() {}, whenReady: () => ({ then() {} }) },
      ipcMain: { handle: (name, callback) => handlers.set(name, callback), on() {} }
    },
    path, './presentation': require('../src/presentation'),
    'node:url': require('node:url'),
    './control4': { createControl4: () => ({ disconnect() {} }) },
    './control4-ipc': { createControl4IPC() {} },
    './control4-sidecar-client': { createSidecarClient() {} },
    './control4-credentials': { createControl4Credentials: () => ({}) },
    './settings-store': { createSettingsStore: () => ({}) },
    './device-settings': {}, './app-updates': {}, './pdf-files': { createPDFFiles: () => ({}) },
    './i18n/i18n': require('../src/i18n/i18n'),
    './remote-control-bridge': require('../src/remote-control-bridge'),
    './remote-control-server': { createRemoteControlServer: options => {
      callbacks = options
      return {
        status: () => ({ enabled }),
        start: async () => { changes.push('start'); enabled = true; return { enabled, code: '123456', urls: [] } },
        stop: async () => { changes.push('stop'); enabled = false; return { enabled } }
      }
    } }
  }
  const context = vm.createContext({
    require: name => { loaded.push(name); return dependencies[name] }, __dirname: path.join(__dirname, '../src'), process,
    console: { error() {} }, setTimeout, clearTimeout
  })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), context)
  assert.equal(loaded.includes('./remote-control-server'), false)
  const sent = []
  const admin = { isDestroyed: () => false, webContents: { mainFrame: {}, send: (...args) => sent.push(args) } }
  context.admin = admin
  vm.runInContext('adminWindow = admin', context)
  const event = { sender: admin.webContents, senderFrame: admin.webContents.mainFrame }
  assert.equal(handlers.get('remote:status')(event).enabled, false)
  assert.equal((await handlers.get('remote:set-enabled')({ sender: admin.webContents }, true)).ok, false)
  assert.equal((await handlers.get('remote:set-enabled')(event, 'true')).ok, false)
  assert.deepEqual(changes, [])
  assert.equal((await handlers.get('remote:set-enabled')(event, false)).enabled, false)
  assert.equal(loaded.includes('./remote-control-server'), false)
  assert.equal(callbacks, undefined)
  assert.equal((await handlers.get('remote:set-enabled')(event, true)).code, '123456')
  assert.equal(loaded.filter(name => name === './remote-control-server').length, 1)
  const state = callbacks.getState()
  const request = sent[0][1]
  assert.equal(sent[0][0], 'remote:request')
  assert.equal(request.action, 'state')
  assert.equal(handlers.get('remote:reply')({}, request.id, { ok: true, data: {} }).ok, false)
  handlers.get('remote:reply')(event, request.id, { ok: true, data: { slides: [], busy: false } })
  assert.deepEqual(await state, { slides: [], busy: false })
  const command = callbacks.execute({ action: 'show', slide: 'blank' })
  handlers.get('remote:reply')(event, sent[1][1].id, { ok: true, data: { ok: true } })
  assert.deepEqual(await command, { ok: true })
  await assert.rejects(callbacks.getPreview(), /projector window is closed/i)
  let captures = 0
  let release
  context.projector = {
    isDestroyed: () => false,
    webContents: {
      capturePage: () => {
        captures++
        return new Promise(resolve => {
          release = () => resolve({
            isEmpty: () => false,
            getSize: () => ({ width: 1000 }),
            resize: options => {
              assert.equal(options.width, 720)
              return { toJPEG: quality => { assert.equal(quality, 82); return Buffer.from('live-output') } }
            }
          })
        })
      }
    }
  }
  vm.runInContext('projectorWindow = projector', context)
  const previews = [callbacks.getPreview(), callbacks.getPreview()]
  release()
  for (const image of await Promise.all(previews)) assert.equal(image.toString(), 'live-output')
  assert.equal(captures, 1)
  const stale = callbacks.getPreview()
  vm.runInContext('projectorPreviewRevision++', context)
  release()
  await assert.rejects(stale, /preview.*ready/i)
  assert.equal((await handlers.get('remote:set-enabled')(event, false)).enabled, false)
  assert.deepEqual(changes, ['start', 'stop'])
  assert.equal((await handlers.get('remote:set-enabled')(event, true)).enabled, true)
  assert.equal(loaded.filter(name => name === './remote-control-server').length, 1)
})
