const test = require('node:test')
const assert = require('node:assert/strict')
const { registerIntegrations } = require('../src/integrations/registry')
const { createIntegration, manifest } = require('../src/integrations/control4/ipc')

const address = { host: '192.168.1.20', port: 5020 }

function setup(onSetEnabled = () => {}) {
  const handlers = new Map()
  const calls = []
  const saved = { enabled: false }
  const backend = Object.fromEntries([
    'getRoom', 'getRoomSources', 'getRoomStatuses', 'selectSource', 'pressButton', 'pressKey', 'runMacro', 'roomOff', 'setMuted', 'setVolume', 'stepVolume', 'disconnect'
  ].map(name => [name, async value => { calls.push([name, value]); return name }]))
  backend.connected = false
  backend.connect = async value => {
    calls.push(['connect', value])
    backend.connected = true
    return { ...value, version: '2.9.0' }
  }
  backend.disconnect = async value => {
    calls.push(['disconnect', value])
    backend.connected = false
  }
  registerIntegrations({
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    isAdminFrame: event => event.admin === true,
    modules: { control4: () => ({ manifest, createIntegration: options => createIntegration({ ...options, backend }) }) },
    store: {
      device: { integrations: { control4: saved } },
      updateIntegration(id, changes) {
        assert.equal(id, 'control4')
        if ('enabled' in changes) onSetEnabled(changes.enabled)
        Object.assign(saved, changes)
      }
    }
  })
  const invoke = async (name, value, event = { admin: true }) => handlers.get('integrations:call')(event, 'control4', name, value)
  return { invoke, calls, backend, saved }
}

test('Control4 IPC only accepts the trusted admin frame and requires enabling', async () => {
  const { invoke, calls } = setup()
  await assert.rejects(invoke('getState', undefined, {}), /Control Center/)
  await assert.rejects(invoke('setEnabled', true, {}), /Control Center/)
  await assert.rejects(invoke('setEnabled', 'true'), /Invalid/)
  await assert.rejects(invoke('connect', address), /disabled/)
  assert.deepEqual(await invoke('getState'), { enabled: false, connected: false })
  assert.equal(await invoke('setEnabled', true), true)
  assert.equal((await invoke('connect', address)).version, '2.9.0')
  assert.equal(await invoke('setEnabled', false), false)
  await assert.rejects(invoke('pressButton', 9), /disabled/)
  assert.deepEqual(calls.map(call => call[0]), ['connect', 'disconnect'])
})

test('Control4 IPC accepts only narrow request shapes and valid IDs', async () => {
  const { invoke, calls } = setup()
  await invoke('setEnabled', true)
  await assert.rejects(invoke('connect', { ...address, command: 'arbitrary' }), /Invalid/)
  await assert.rejects(invoke('connect', { host: '192.168.1.20\n', port: 5020 }), /address/)
  await assert.rejects(invoke('connect', { host: '192.168.1.20', port: 70000 }), /port/)
  await assert.rejects(invoke('connect', { host: '192.168.1.20' }), /port/)
  await assert.rejects(invoke('pressButton', '../3'), /ID/)
  await assert.rejects(invoke('runMacro', { id: 7, command: 'x' }), /ID/)
  await assert.rejects(invoke('getRoom', -1), /ID/)
  await assert.rejects(invoke('getRoomStatuses', [3]), /Unexpected/)
  await assert.rejects(invoke('selectSource', { roomId: 3, kind: 'lights', sourceId: 4 }), /source type/)
  await assert.rejects(invoke('selectSource', { roomId: 3, kind: 'video', sourceId: 4, command: 'x' }), /Invalid/)
  await assert.rejects(invoke('roomOff', 0), /ID/)
  await assert.rejects(invoke('setMuted', { roomId: 22, muted: 1 }), /mute/)
  await assert.rejects(invoke('setVolume', { roomId: 22, level: 100.5 }), /volume/)
  await assert.rejects(invoke('setVolume', { roomId: 22, level: -1 }), /volume/)
  await assert.rejects(invoke('stepVolume', { roomId: 22, direction: 'left' }), /direction/)
  assert.equal(calls.length, 0)
  await invoke('roomOff', 22)
  await invoke('setMuted', { roomId: 22, muted: true })
  await invoke('setVolume', { roomId: 22, level: 0 })
  await invoke('stepVolume', { roomId: 22, direction: 'up' })
  assert.deepEqual(calls.splice(0).map(call => call[0]), ['roomOff', 'setMuted', 'setVolume', 'stepVolume'])
  await invoke('connect', address)
  await invoke('pressButton', 102)
  await invoke('runMacro', 7)
  await invoke('getRoom', 22)
  await invoke('getRoomSources', 22)
  await invoke('getRoomStatuses')
  await invoke('selectSource', { roomId: 22, kind: 'audio', sourceId: 95 })
  assert.deepEqual(calls, [
    ['connect', address], ['pressButton', 102], ['runMacro', 7], ['getRoom', 22], ['getRoomSources', 22], ['getRoomStatuses', undefined],
    ['selectSource', { roomId: 22, kind: 'audio', sourceId: 95 }]
  ])
})

test('Control4 IPC serializes disconnect with in-flight operations', async () => {
  const { invoke, backend } = setup()
  await invoke('setEnabled', true)
  let finish
  let disconnected = false
  backend.connect = () => new Promise(resolve => { finish = resolve })
  backend.disconnect = async () => { disconnected = true }
  const connecting = invoke('connect', address)
  await Promise.resolve()
  const disabling = invoke('setEnabled', false)
  await Promise.resolve()
  assert.equal(disconnected, false)
  finish(address)
  await connecting
  await disabling
  assert.equal(disconnected, true)
  assert.equal((await invoke('getState')).enabled, false)
})

test('remote requests take room, device and key IDs, never commands from the renderer', async () => {
  const { invoke, calls } = setup()
  const request = { roomId: 22, remoteId: 52, keyId: 139 }
  await assert.rejects(invoke('pressKey', request), /disabled/)
  await invoke('setEnabled', true)
  await assert.rejects(invoke('pressKey', request, {}), /Control Center/)
  await assert.rejects(invoke('pressKey', { ...request, command: 'anything' }), /Invalid/)
  await assert.rejects(invoke('pressKey', { ...request, keyId: 'PLAY' }), /ID/)
  await invoke('pressKey', request)
  assert.deepEqual(calls, [['pressKey', request]])
})

test('Control4 IPC rechecks the sender before queued work begins', async () => {
  const { invoke, backend, calls } = setup()
  await invoke('setEnabled', true)
  let finish
  let markStarted
  const started = new Promise(resolve => { markStarted = resolve })
  backend.connect = () => new Promise(resolve => { finish = resolve; markStarted() })
  const first = invoke('connect', address)
  await started
  const sender = { admin: true }
  const second = invoke('pressButton', 5, sender)
  sender.admin = false
  finish(address)
  await first
  await assert.rejects(second, /no longer available/)
  assert.deepEqual(calls, [])
})

test('disabling destroys the session before persisting the disabled flag', async () => {
  const events = []
  const { invoke, backend } = setup(value => events.push(`persist:${value}`))
  await invoke('setEnabled', true)
  backend.disconnect = async () => { events.push('disconnect') }
  assert.equal(await invoke('setEnabled', false), false)
  assert.deepEqual(events, ['persist:true', 'disconnect', 'persist:false'])
  assert.equal((await invoke('getState')).enabled, false)
  await assert.rejects(invoke('connect', address), /disabled/)
})

test('a successful connection remembers the controller address', async t => {
  const { invoke, backend, saved } = setup()
  await invoke('setEnabled', true)
  assert.equal(await invoke('getSavedController'), null)
  await assert.rejects(invoke('getSavedController', 'x'), /Unexpected/)
  backend.connect = async () => { throw new Error('connect ECONNREFUSED') }
  await assert.rejects(invoke('connect', address), /ECONNREFUSED/)
  assert.equal(await invoke('getSavedController'), null)
  backend.connect = async value => ({ ...value, version: '2.9.0' })
  await invoke('connect', address)
  assert.deepEqual(await invoke('getSavedController'), address)
  t.mock.method(console, 'error', () => {})
  Object.defineProperty(saved, 'endpoint', { set() { throw new Error('disk full') }, get: () => address })
  assert.equal((await invoke('connect', { host: '192.168.1.21', port: 5020 })).host, '192.168.1.21')
  assert.equal(console.error.mock.callCount(), 1)
})

test('Control4 app presets are validated, persisted and scoped to their controller', async () => {
  const { invoke, saved } = setup()
  await invoke('setEnabled', true)
  await assert.rejects(invoke('getPresets'), /Connect/)
  await invoke('connect', address)
  const draft = {
    name: 'Movie night',
    steps: [
      { type: 'selectSource', roomId: 22, kind: 'video', sourceId: 40 },
      { type: 'setVolume', roomId: 22, level: 35 },
      { type: 'setMuted', roomId: 22, muted: false },
      { type: 'roomOff', roomId: 22 },
      { type: 'pressButton', buttonId: 102 },
      { type: 'runMacro', macroId: 16 }
    ]
  }
  const created = await invoke('savePreset', draft)
  assert.equal(created.length, 1)
  assert.match(created[0].id, /^[0-9a-f-]{36}$/)
  assert.deepEqual(created[0].controller, address)
  assert.deepEqual(created[0].steps, draft.steps)
  assert.deepEqual(await invoke('getPresets'), created)
  await assert.rejects(invoke('savePreset', { ...draft, command: 'raw' }), /Invalid/)
  await assert.rejects(invoke('savePreset', { ...draft, steps: [{ type: 'rawCommand', command: 'run' }] }), /Invalid/)
  await assert.rejects(invoke('savePreset', { ...draft, steps: [{ type: 'setVolume', roomId: 22, level: 101 }] }), /Invalid/)
  await invoke('connect', { host: '192.168.1.21', port: 5020 })
  assert.deepEqual(await invoke('getPresets'), [])
  await assert.rejects(invoke('deletePreset', created[0].id), /not saved for this controller/)
  await invoke('connect', address)
  assert.deepEqual(await invoke('deletePreset', created[0].id), [])
  assert.deepEqual(saved.presets, [])
})

test('preset execution uses validated commands in order and stops on failure', async () => {
  const { invoke, calls, backend } = setup()
  await invoke('setEnabled', true)
  await invoke('connect', address)
  const [preset] = await invoke('savePreset', { name: 'Test', steps: [
    { type: 'selectSource', roomId: 22, kind: 'video', sourceId: 40 },
    { type: 'setVolume', roomId: 22, level: 20 },
    { type: 'setMuted', roomId: 22, muted: true },
    { type: 'roomOff', roomId: 22 },
    { type: 'pressButton', buttonId: 102 },
    { type: 'runMacro', macroId: 16 }
  ] })
  calls.length = 0
  await invoke('runPreset', preset.id)
  assert.deepEqual(calls, [
    ['selectSource', { roomId: 22, kind: 'video', sourceId: 40 }],
    ['setVolume', { roomId: 22, level: 20 }],
    ['setMuted', { roomId: 22, muted: true }],
    ['roomOff', 22], ['pressButton', 102], ['runMacro', 16]
  ])
  calls.length = 0
  backend.setVolume = async () => { throw new Error('offline') }
  await assert.rejects(invoke('runPreset', preset.id), /Step 2 of 6 failed.*offline/)
  assert.deepEqual(calls, [['selectSource', { roomId: 22, kind: 'video', sourceId: 40 }]])
  await assert.rejects(invoke('runPreset', 'invalid'), /preset ID/)
  await assert.rejects(invoke('selectSource', 'audio:22:9007199254740992'), /Invalid/)
  await assert.rejects(invoke('selectSource', 'audio:022:40'), /Invalid/)
})
