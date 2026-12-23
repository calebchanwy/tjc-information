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
  assert.equal(expose([], true).loadIntegrations, undefined)
  assert.equal(expose(admin, false).loadIntegrations, undefined)
  assert.equal(expose(['--tjc-admin-edition=standard'], true).loadIntegrations, undefined)
  assert.throws(() => handlers.get('integrations:list')({}), /Control Center/)
  const [{ api, id }] = await expose(admin, true).loadIntegrations()
  assert.equal(id, 'control4')
  assert.equal(api.invoke, undefined)
  assert.equal(api.sendToDevice, undefined)
  await assert.rejects(api.getSavedController(), /disabled/)
  await api.setEnabled(true)
  assert.equal(await api.getSavedController(), null)
  assert.deepEqual(await api.getState(), { enabled: true, connected: false })
  await assert.rejects(invoke('integrations:call', id, 'constructor'), /Unknown/)
  await assert.rejects(invoke('integrations:call', 'missing', 'setEnabled', true), /Unknown/)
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
