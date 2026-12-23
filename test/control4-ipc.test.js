const test = require('node:test')
const assert = require('node:assert/strict')
const { createControl4IPC } = require('../src/integrations/control4/ipc')

const address = { host: '192.168.1.20', port: 5020 }

function setup(onSetEnabled = () => {}) {
  const handlers = new Map()
  const calls = []
  let enabled = false
  const saved = { controller: undefined }
  const backend = Object.fromEntries([
    'getRoom', 'getRoomStatuses', 'selectSource', 'pressButton', 'pressKey', 'runMacro', 'roomOff', 'setMuted', 'setVolume', 'stepVolume', 'disconnect'
  ].map(name => [name, async value => { calls.push([name, value]); return name }]))
  backend.connect = async value => { calls.push(['connect', value]); return { ...value, version: '2.9.0' } }
  createControl4IPC({
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    isAdminFrame: event => event.admin === true,
    backend,
    getEnabled: () => enabled,
    setEnabled: value => { onSetEnabled(value); enabled = value },
    getController: () => saved.controller,
    setController: value => { saved.controller = value }
  })
  const invoke = async (name, value, event = { admin: true }) => handlers.get(`control4:${name}`)(event, value)
  return { invoke, calls, backend, saved }
}

test('Control4 IPC only accepts the trusted admin frame and requires enabling', async () => {
  const { invoke, calls } = setup()
  await assert.rejects(invoke('get-enabled', undefined, {}), /Control Center/)
  await assert.rejects(invoke('set-enabled', true, {}), /Control Center/)
  await assert.rejects(invoke('connect', address), /disabled/)
  assert.equal(await invoke('get-enabled'), false)
  assert.equal(await invoke('set-enabled', true), true)
  assert.equal((await invoke('connect', address)).version, '2.9.0')
  assert.equal(await invoke('set-enabled', false), false)
  await assert.rejects(invoke('press-button', 9), /disabled/)
  assert.deepEqual(calls.map(call => call[0]), ['connect', 'disconnect'])
})

test('Control4 IPC accepts only narrow request shapes and valid IDs', async () => {
  const { invoke, calls } = setup()
  await invoke('set-enabled', true)
  await assert.rejects(invoke('connect', { ...address, command: 'arbitrary' }), /Invalid/)
  await assert.rejects(invoke('connect', { host: '192.168.1.20\n', port: 5020 }), /address/)
  await assert.rejects(invoke('connect', { host: '192.168.1.20', port: 70000 }), /port/)
  await assert.rejects(invoke('connect', { host: '192.168.1.20' }), /port/)
  await assert.rejects(invoke('press-button', '../3'), /ID/)
  await assert.rejects(invoke('run-macro', { id: 7, command: 'x' }), /ID/)
  await assert.rejects(invoke('get-room', -1), /ID/)
  await assert.rejects(invoke('get-room-statuses', [3]), /Unexpected/)
  await assert.rejects(invoke('select-source', { roomId: 3, kind: 'lights', sourceId: 4 }), /source type/)
  await assert.rejects(invoke('select-source', { roomId: 3, kind: 'video', sourceId: 4, command: 'x' }), /Invalid/)
  await assert.rejects(invoke('room-off', 0), /ID/)
  await assert.rejects(invoke('set-muted', { roomId: 22, muted: 1 }), /mute/)
  await assert.rejects(invoke('set-volume', { roomId: 22, level: 100.5 }), /volume/)
  await assert.rejects(invoke('set-volume', { roomId: 22, level: -1 }), /volume/)
  await assert.rejects(invoke('step-volume', { roomId: 22, direction: 'left' }), /direction/)
  assert.equal(calls.length, 0)
  await invoke('room-off', 22)
  await invoke('set-muted', { roomId: 22, muted: true })
  await invoke('set-volume', { roomId: 22, level: 0 })
  await invoke('step-volume', { roomId: 22, direction: 'up' })
  assert.deepEqual(calls.splice(0).map(call => call[0]), ['roomOff', 'setMuted', 'setVolume', 'stepVolume'])
  await invoke('connect', address)
  await invoke('press-button', 102)
  await invoke('run-macro', 7)
  await invoke('get-room', 22)
  await invoke('get-room-statuses')
  await invoke('select-source', { roomId: 22, kind: 'audio', sourceId: 95 })
  assert.deepEqual(calls, [
    ['connect', address], ['pressButton', 102], ['runMacro', 7], ['getRoom', 22], ['getRoomStatuses', undefined],
    ['selectSource', { roomId: 22, kind: 'audio', sourceId: 95 }]
  ])
})

test('Control4 IPC serializes disconnect with in-flight operations', async () => {
  const { invoke, backend } = setup()
  await invoke('set-enabled', true)
  let finish
  let disconnected = false
  backend.connect = () => new Promise(resolve => { finish = resolve })
  backend.disconnect = async () => { disconnected = true }
  const connecting = invoke('connect', address)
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

test('remote requests take room, device and key IDs, never commands from the renderer', async () => {
  const { invoke, calls } = setup()
  const request = { roomId: 22, remoteId: 52, keyId: 139 }
  await assert.rejects(invoke('press-key', request), /disabled/)
  await invoke('set-enabled', true)
  await assert.rejects(invoke('press-key', request, {}), /Control Center/)
  await assert.rejects(invoke('press-key', { ...request, command: 'anything' }), /Invalid/)
  await assert.rejects(invoke('press-key', { ...request, keyId: 'PLAY' }), /ID/)
  await invoke('press-key', request)
  assert.deepEqual(calls, [['pressKey', request]])
})

test('Control4 IPC rechecks the sender before queued work begins', async () => {
  const { invoke, backend, calls } = setup()
  await invoke('set-enabled', true)
  let finish
  let markStarted
  const started = new Promise(resolve => { markStarted = resolve })
  backend.connect = () => new Promise(resolve => { finish = resolve; markStarted() })
  const first = invoke('connect', address)
  await started
  const sender = { admin: true }
  const second = invoke('press-button', 5, sender)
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
  await assert.rejects(invoke('connect', address), /disabled/)
})

test('a successful connection remembers the controller address', async t => {
  const { invoke, backend, saved } = setup()
  await invoke('set-enabled', true)
  assert.equal(await invoke('saved-controller'), null)
  await assert.rejects(invoke('saved-controller', 'x'), /Unexpected/)
  backend.connect = async () => { throw new Error('connect ECONNREFUSED') }
  await assert.rejects(invoke('connect', address), /ECONNREFUSED/)
  assert.equal(await invoke('saved-controller'), null)
  backend.connect = async value => ({ ...value, version: '2.9.0' })
  await invoke('connect', address)
  assert.deepEqual(await invoke('saved-controller'), address)
  t.mock.method(console, 'error', () => {})
  Object.defineProperty(saved, 'controller', { set() { throw new Error('disk full') }, get: () => address })
  assert.equal((await invoke('connect', { host: '192.168.1.21', port: 5020 })).host, '192.168.1.21')
  assert.equal(console.error.mock.callCount(), 1)
})
