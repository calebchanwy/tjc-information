const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const { registerIntegrations } = require('../src/integrations/registry')

function setup(modules) {
  const handlers = new Map()
  const admin = {}
  const integrations = {}
  const registry = registerIntegrations({
    modules, isAdminFrame: event => event === admin,
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    store: {
      device: { integrations },
      updateIntegration(id, options) { integrations[id] = { ...integrations[id], ...options } }
    }
  })
  const invoke = async (channel, ...args) => handlers.get(channel)(admin, ...args)
  return { handlers, registry, invoke }
}

test('only the Control Center main frame receives specific methods from the bundled catalog', async () => {
  const { handlers, invoke } = setup()
  const source = fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8')
  function expose(argv, isMainFrame) {
    const window = {}
    const contextBridge = { exposeInMainWorld(name, value) { window[name] = value } }
    vm.runInNewContext(source, {
      process: { argv, isMainFrame },
      require: () => ({ contextBridge, ipcRenderer: { invoke } })
    })
    return window
  }
  const admin = ['--tjc-admin-edition=extended']
  const extended = expose(admin, true)
  const others = [expose([], true), expose(admin, false), expose(['--tjc-admin-edition=standard'], true)]
  for (const frame of others) {
    assert.equal(frame.loadIntegrations, undefined)
    assert.equal(typeof frame.electronAPI.sendVerse, 'function')
  }
  for (const method of ['getRemoteControlStatus', 'setRemoteControlEnabled', 'onRemoteRequest', 'replyRemoteRequest']) {
    assert.equal(typeof extended.electronAPI[method], 'function')
    for (const frame of others) assert.equal(Object.hasOwn(frame.electronAPI, method), false)
  }
  assert.throws(() => handlers.get('integrations:list')({}), /Control Center/)
  const catalog = await extended.loadIntegrations()
  const { api, id } = catalog.find(entry => entry.id === 'control4')
  assert.equal(id, 'control4')
  assert.equal(api.invoke, undefined)
  assert.equal(api.sendToDevice, undefined)
  await assert.rejects(api.getSavedController(), /disabled/)
  await api.setEnabled(true)
  assert.equal(await api.getSavedController(), null)
  assert.deepEqual(await api.getState(), { enabled: true, connected: false })
  await assert.rejects(invoke('integrations:call', id, 'constructor'), /Unknown/)
  await assert.rejects(invoke('integrations:call', 'missing', 'setEnabled', true), /Unknown/)

  const camera = catalog.find(entry => entry.id === 'obsbot').api
  await assert.rejects(camera.listCameras(), /disabled/)
  await camera.setEnabled(true)
  assert.deepEqual(await camera.getState(), { enabled: true, connected: false })
  await assert.rejects(camera.connect('unknown'), /camera/i)
  await assert.rejects(invoke('integrations:call', 'obsbot', 'write'), /Unknown/)
  await camera.setEnabled(false)
  assert.equal((await api.getState()).enabled, true)
})

test('a failed module and a slow command do not block other integrations or shutdown', async t => {
  const log = t.mock.method(console, 'error', () => {})
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  const calls = []
  const { invoke, registry } = setup({
    broken() { throw new Error('missing module') },
    slow: () => ({
      manifest: { tab: 'Slow' },
      createIntegration: () => ({
        actions: { wait() { started.resolve(); return pending.promise }, next() { calls.push('next') } },
        disconnect() { throw new Error('shutdown failed') }
      })
    }),
    other: () => ({
      manifest: { tab: 'Other' },
      createIntegration: () => ({
        actions: { read: () => 'ready' },
        disconnect() { calls.push('disconnected') }
      })
    })
  })
  const list = await invoke('integrations:list')
  assert.equal(list.find(entry => entry.id === 'broken').unavailable, true)
  const call = (...args) => invoke('integrations:call', ...args)
  await assert.rejects(call('broken', 'getState'), /Unknown/)
  await call('slow', 'setEnabled', true)
  const first = call('slow', 'wait')
  await started.promise
  const queued = call('slow', 'next')
  await assert.rejects(call('other', 'read'), /disabled/)
  await call('other', 'setEnabled', true)
  assert.equal(await call('other', 'read'), 'ready')
  await registry.disconnectAll()
  pending.resolve()
  await first
  await assert.rejects(queued, /no longer available/)
  assert.deepEqual(calls, ['disconnected'])
  assert.equal(log.mock.callCount(), 2)
})

test('a new Control Center reads status only after the previous session disconnects', async () => {
  const finish = Promise.withResolvers()
  let connected = true
  const { registry, invoke } = setup({
    player: () => ({
      manifest: { tab: 'Player' },
      createIntegration: () => ({
        actions: {},
        get connected() { return connected },
        async disconnect() { await finish.promise; connected = false }
      })
    })
  })
  const closing = registry.disconnectAll()
  const state = invoke('integrations:call', 'player', 'getState')
  await Promise.resolve()
  finish.resolve()
  await closing
  assert.equal((await state).connected, false)
})

test('a pending disable cannot overwrite the next Control Center generation', async () => {
  const started = Promise.withResolvers()
  const finish = Promise.withResolvers()
  let disconnects = 0
  const { registry, invoke } = setup({
    player: () => ({
      manifest: { tab: 'Player' },
      createIntegration: () => ({
        actions: {},
        disconnect() { disconnects++; started.resolve(); return finish.promise }
      })
    })
  })
  const call = (...args) => invoke('integrations:call', 'player', ...args)
  await call('setEnabled', true)
  const disabling = call('setEnabled', false)
  await started.promise
  const closing = registry.disconnectAll()
  finish.resolve()
  await closing
  await assert.rejects(disabling, /no longer available/)
  assert.equal(disconnects, 1)
  assert.equal((await call('getState')).enabled, true)
})
