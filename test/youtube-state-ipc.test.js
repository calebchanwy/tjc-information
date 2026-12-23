const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { pathToFileURL } = require('node:url')

function harness(edition = 'standard') {
  const handlers = new Map()
  const listeners = new Map()
  const dependencies = {
    electron: {
      app: { isPackaged: false, commandLine: { getSwitchValue: () => edition }, getPath: () => '/test', on() {}, whenReady: () => ({ then() {} }) },
      ipcMain: {
        handle: (name, callback) => handlers.set(name, callback),
        on: (name, callback) => listeners.set(name, callback)
      }
    },
    path, './presentation': require('../src/presentation'),
    'node:url': require('node:url'),
    './integrations/registry': require('../src/integrations/registry'),
    './settings-store': { createSettingsStore: () => ({}) },
    './device-settings': {}, './app-updates': {}, './pdf-files': { createPDFFiles: () => ({}) },
    './remote/bridge': require('../src/remote/bridge'),
    './i18n/i18n': { defaultLanguage: 'en', translate: (language, key) => key }
  }
  const context = vm.createContext({
    require: name => dependencies[name], __dirname: path.join(__dirname, '../src'), process,
    console, setTimeout, clearTimeout
  })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), context)
  let captures = 0
  const updates = []
  const mainFrame = { url: pathToFileURL(path.join(__dirname, '../src/admin.html')).href }
  const admin = { isDestroyed: () => false, webContents: { mainFrame, send: (...args) => updates.push(args) } }
  const projector = {
    isDestroyed: () => false,
    webContents: {
      mainFrame: {}, send() {},
      capturePage() { captures++; throw new Error('Unexpected image capture') }
    }
  }
  context.admin = admin
  context.projector = projector
  vm.runInContext('adminWindow = admin; projectorWindow = projector', context)
  const event = window => ({ sender: window.webContents, senderFrame: window.webContents.mainFrame })
  return { handlers, listeners, admin, projector, event, updates, captures: () => captures }
}

test('remote YouTube uses authoritative state and rejects commands for a superseded output', async t => {
  const h = harness('extended')
  let remote
  t.mock.method(require('../src/remote/server'), 'createRemoteControlServer', options => {
    remote = options
    return { start: () => ({ enabled: true }) }
  })
  const admin = h.event(h.admin)
  assert.equal((await h.handlers.get('remote:set-enabled')(admin, true)).enabled, true)
  function readState() {
    const result = remote.getState()
    const [channel, request] = h.updates.at(-1)
    assert.equal(channel, 'remote:request')
    h.handlers.get('remote:reply')(admin, request.id, { ok: true, data: { live: { type: 'announcements' } } })
    return result
  }
  const update = h.handlers.get('verse:update')
  await update(h.event(h.admin), { type: 'announcements', embedWebsite: true, websiteUrl: 'https://youtu.be/abcdefghijk' })
  h.listeners.get('projector:youtube-state')(h.event(h.projector), {
    generation: 1, ready: true, state: 1, error: null, currentTime: 12, timestamp: 1000
  })
  const state = await readState()
  assert.equal(state.live.youtube.generation, 1)
  assert.equal(state.live.youtube.player.currentTime, 12)
  const sent = []
  h.projector.webContents.send = (channel, data) => sent.push([channel, data])
  const pending = remote.execute({ action: 'youtube', playback: 'pause', generation: 1 })
  assert.equal(sent[0][0], 'projector:youtube-command')
  h.listeners.get('projector:youtube-command-result')(h.event(h.projector), {
    ...sent[0][1], ok: true
  })
  assert.equal((await pending).ok, true)
  await update(h.event(h.admin), { type: 'blank' })
  assert.equal((await remote.execute({ action: 'youtube', playback: 'play', generation: 1 })).ok, false)
  assert.equal((await readState()).live.youtube, undefined)
  assert.equal(h.captures(), 0)
})

test('YouTube state IPC is frame and live slide scoped, validates timing, and never captures', async () => {
  const h = harness()
  const url = 'https://www.youtube.com/watch?v=abcdefghijk'
  const adminEvent = h.event(h.admin)
  const projectorEvent = h.event(h.projector)
  const get = h.handlers.get('projector:youtube-get-state')
  const report = h.listeners.get('projector:youtube-state')
  const update = h.handlers.get('verse:update')
  assert.equal((await update(adminEvent, { type: 'announcements', embedWebsite: true, websiteUrl: url })).ok, true)
  const initial = get(adminEvent, 'announcements', url)
  assert.equal(initial.ok, true)
  assert.equal(initial.generation, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(initial.player)), {
    ready: false, state: -1, error: null, currentTime: null, timestamp: null
  })
  for (const event of [projectorEvent, { sender: h.admin.webContents, senderFrame: {} }, {}]) {
    assert.equal(get(event, 'announcements', url).ok, false)
  }
  assert.equal(get(adminEvent, 'service', url).ok, false)
  assert.equal(get(adminEvent, 'announcements', `${url}&t=1`).ok, false)
  const state = { generation: 1, ready: true, state: 1, error: null, currentTime: 12.5, timestamp: 1000 }
  for (const event of [adminEvent, { sender: h.projector.webContents, senderFrame: {} }]) report(event, state)
  report(projectorEvent, { ...state, generation: 0 })
  assert.equal(get(adminEvent, 'announcements', url).player.ready, false)
  assert.equal(h.updates.some(([channel]) => channel === 'projector:youtube-update'), false)
  report(projectorEvent, state)
  const pushed = h.updates.filter(([channel]) => channel === 'projector:youtube-update')
  assert.equal(pushed.length, 1)
  assert.equal(pushed[0][1].generation, 1)
  assert.equal(pushed[0][1].url, url)
  assert.equal(pushed[0][1].player.currentTime, 12.5)
  assert.deepEqual(JSON.parse(JSON.stringify(get(adminEvent, 'announcements', url).player)), {
    ready: true, state: 1, error: null, currentTime: 12.5, timestamp: 1000
  })
  for (const timing of [
    { currentTime: NaN }, { currentTime: Infinity }, { currentTime: -1 }, { currentTime: '12' },
    { timestamp: NaN }, { timestamp: Infinity }, { timestamp: -1 }, { timestamp: null }
  ]) {
    report(projectorEvent, { ...state, ...timing, state: 2 })
    assert.equal(get(adminEvent, 'announcements', url).player.state, 1)
  }
  report(projectorEvent, { generation: 1, ready: true, state: 2, error: null })
  assert.equal(get(adminEvent, 'announcements', url).player.currentTime, null)
  assert.equal((await update(adminEvent, { type: 'announcements', embedWebsite: true, websiteUrl: url })).ok, true)
  report(projectorEvent, state)
  assert.equal(get(adminEvent, 'announcements', url).generation, 2)
  assert.equal(get(adminEvent, 'announcements', url).player.ready, false)
  h.projector.isDestroyed = () => true
  assert.equal(get(adminEvent, 'announcements', url).ok, false)
  assert.equal(h.captures(), 0)
})

test('preload forwards lightweight YouTube state requests unchanged', async () => {
  let api
  const calls = []
  const listeners = new Map()
  const result = { ok: true, generation: 7 }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8'), {
    process: { argv: [], isMainFrame: true },
    require: () => ({
      contextBridge: { exposeInMainWorld: (name, value) => { api = value } },
      ipcRenderer: {
        invoke: (...args) => { calls.push(args); return Promise.resolve(result) },
        on: (name, callback) => listeners.set(name, callback)
      }
    })
  })
  assert.equal(await api.getYouTubeState('service', 'raw-url'), result)
  assert.deepEqual(calls, [['projector:youtube-get-state', 'service', 'raw-url']])
  let pushed
  api.onYouTubeState(state => { pushed = state })
  listeners.get('projector:youtube-update')({}, result)
  assert.equal(pushed, result)
})
