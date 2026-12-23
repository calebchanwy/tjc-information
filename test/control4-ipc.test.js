const test = require('node:test')
const assert = require('node:assert/strict')
const { createControl4IPC } = require('../src/control4-ipc')

function setup(onSetEnabled = () => {}) {
  const handlers = new Map()
  const calls = []
  let enabled = false
  let saved = null
  const backend = Object.fromEntries([
    'inspectCertificate', 'connect', 'activateScene', 'getRoomSources', 'setRoomSources', 'disconnect'
  ].map(name => [name, async value => { calls.push([name, value]); return name }]))
  createControl4IPC({
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    isAdminFrame: event => event.admin === true,
    backend,
    credentials: {
      load: async () => saved,
      save: async value => { saved = value },
      forget: () => { saved = null }
    },
    getEnabled: () => enabled,
    setEnabled: value => { onSetEnabled(value); enabled = value }
  })
  const invoke = async (name, value, event = { admin: true }) => handlers.get(`control4:${name}`)(event, value)
  return { invoke, calls, backend }
}

test('saved credentials stay in the main process and survive failed connections', async () => {
  const { invoke, backend } = setup()
  await assert.rejects(invoke('saved-account'), /disabled/)
  await invoke('set-enabled', true)
  backend.connect = async () => { throw new Error('inventory failed') }
  const input = {
    host: '192.168.1.20', username: 'name', password: 'secret',
    fingerprint: 'a'.repeat(64), remember: true
  }
  await assert.rejects(invoke('connect', input), /inventory failed/)
  assert.deepEqual(await invoke('saved-account'), { username: 'name' })
  let received
  backend.connect = async options => { received = options; return true }
  await invoke('connect', { ...input, password: '', useSaved: true })
  assert.equal(received.password, 'secret')
  await assert.rejects(invoke('connect', { ...input, username: 'other', password: '', useSaved: true }), /match/)
  await invoke('forget-account')
  assert.equal(await invoke('saved-account'), null)
  await assert.rejects(invoke('connect', { ...input, password: '', useSaved: true }), /match/)
})

test('Control4 IPC only accepts the trusted admin frame and requires enabling', async () => {
  const { invoke, calls } = setup()
  await assert.rejects(invoke('get-enabled', undefined, {}), /Control Center/)
  await assert.rejects(invoke('set-enabled', true, {}), /Control Center/)
  await assert.rejects(invoke('inspect-certificate', '192.168.1.20'), /disabled/)
  assert.equal(await invoke('get-enabled'), false)
  assert.equal(await invoke('set-enabled', true), true)
  assert.equal(await invoke('inspect-certificate', '192.168.1.20'), 'inspectCertificate')
  assert.equal(await invoke('set-enabled', false), false)
  await assert.rejects(invoke('activate-scene', 9), /disabled/)
  assert.deepEqual(calls.map(call => call[0]), ['inspectCertificate', 'disconnect'])
})

test('Control4 IPC accepts only narrow request shapes and valid IDs', async () => {
  const { invoke, calls } = setup()
  await invoke('set-enabled', true)
  const fingerprint = 'AB:'.repeat(31) + 'AB'
  const credentials = { host: '192.168.1.20', username: 'name', password: 'secret', fingerprint }
  await assert.rejects(invoke('connect', { ...credentials, command: 'arbitrary' }), /Invalid/)
  await assert.rejects(invoke('connect', { ...credentials, fingerprint: 'bad' }), /fingerprint/)
  await assert.rejects(invoke('activate-scene', '../3'), /ID/)
  await assert.rejects(invoke('get-room-sources', -1), /ID/)
  await assert.rejects(invoke('set-room-sources', { roomId: 3 }), /source/)
  await assert.rejects(invoke('set-room-sources', { roomId: 3, audioId: 1, command: 'arbitrary' }), /Invalid/)
  assert.equal(calls.length, 0)
  await invoke('connect', credentials)
  await invoke('activate-scene', 5)
  await invoke('get-room-sources', 3)
  await invoke('set-room-sources', { roomId: 3, videoId: 4, audioId: 6 })
  assert.deepEqual(calls.map(call => call[0]), ['connect', 'activateScene', 'getRoomSources', 'setRoomSources'])
})

test('Control4 IPC serializes disconnect with in-flight operations', async () => {
  const { invoke, backend } = setup()
  await invoke('set-enabled', true)
  let finish
  let disconnected = false
  backend.connect = () => new Promise(resolve => { finish = resolve })
  backend.disconnect = async () => { disconnected = true }
  const connecting = invoke('connect', {
    host: '192.168.1.20', username: 'name', password: 'secret', fingerprint: 'a'.repeat(64)
  })
  await Promise.resolve()
  const disabling = invoke('set-enabled', false)
  await Promise.resolve()
  assert.equal(disconnected, false)
  finish()
  await connecting
  await disabling
  assert.equal(disconnected, true)
  assert.equal(await invoke('get-enabled'), false)
})

test('Control4 IPC rechecks the sender before queued work begins', async () => {
  const { invoke, backend, calls } = setup()
  await invoke('set-enabled', true)
  let finish
  let markStarted
  const started = new Promise(resolve => { markStarted = resolve })
  backend.inspectCertificate = () => new Promise(resolve => { finish = resolve; markStarted() })
  const first = invoke('inspect-certificate', '192.168.1.20')
  await started
  const sender = { admin: true }
  const second = invoke('activate-scene', 5, sender)
  sender.admin = false
  finish()
  await first
  await assert.rejects(second, /no longer available/)
  assert.deepEqual(calls, [])
})

test('disabling destroys the session before persisting the disabled flag', async () => {
  const events = []
  const { invoke, backend } = setup(value => events.push(`persist:${value}`))
  await invoke('set-enabled', true)
  backend.disconnect = async () => { events.push('disconnect') }
  assert.equal(await invoke('set-enabled', false), false)
  assert.deepEqual(events, ['persist:true', 'disconnect', 'persist:false'])
  assert.equal(await invoke('get-enabled'), false)
  await assert.rejects(invoke('connect', {
    host: '192.168.1.20', username: 'name', password: 'secret', fingerprint: 'a'.repeat(64)
  }), /disabled/)
})
