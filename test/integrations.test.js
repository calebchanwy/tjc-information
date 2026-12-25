const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const { registerIntegrations } = require('../src/integrations/registry')
const { validateDeviceSettings } = require('../src/device-settings')
const { bindAutomationResults, initAutomations } = require('../src/integrations/automations/settings.mjs')

function setup(modules) {
  const handlers = new Map()
  const results = []
  const connected = []
  const admin = {
    sender: {
      send(channel, ...data) {
        if (channel === 'integrations:connected') return connected.push(data)
        assert.equal(channel, 'automations:result')
        results.push(...data)
      }
    }
  }
  const integrations = {}
  const store = {
    device: { projectorDisplayId: null, integrations },
    controls: { drafts: {}, hiddenSlides: [] },
    updateIntegration(id, options) { integrations[id] = { ...integrations[id], ...options } },
    saveDevice(changes) {
      validateDeviceSettings({ ...this.device, ...changes })
      Object.assign(this.device, changes)
    }
  }
  const registry = registerIntegrations({
    modules, store, isAdminFrame: event => event === admin,
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) }
  })
  const invoke = async (channel, ...args) => handlers.get(channel)(admin, ...args)
  return { handlers, registry, invoke, store, admin, results, connected }
}

test('only the Control Center main frame receives specific methods from the bundled catalog', async () => {
  const { handlers, invoke } = setup()
  const source = fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8')
  const listeners = []
  function expose(argv, isMainFrame) {
    const window = {}
    const contextBridge = { exposeInMainWorld(name, value) { window[name] = value } }
    const on = (channel, listener) => listeners.push([channel, listener])
    vm.runInNewContext(source, {
      process: { argv, isMainFrame },
      require: () => ({ contextBridge, ipcRenderer: { invoke, on } })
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
  for (const method of ['getRemoteControlStatus', 'setRemoteControlEnabled', 'onRemoteRequest', 'replyRemoteRequest',
    'getAutomations', 'saveAutomation', 'removeAutomation', 'onAutomationResult']) {
    assert.equal(typeof extended.electronAPI[method], 'function')
    for (const frame of others) assert.equal(Object.hasOwn(frame.electronAPI, method), false)
  }
  assert.throws(() => handlers.get('integrations:list')({}), /Control Center/)
  for (const channel of ['automations:list', 'automations:save', 'automations:remove']) {
    assert.throws(() => handlers.get(channel)({}), /Control Center/)
  }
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

  const opened = []
  catalog.find(entry => entry.id === 'obsbot').onConnected(session => opened.push(session))
  for (const [channel, listener] of listeners) {
    assert.equal(channel, 'integrations:connected')
    listener({}, 'control4', 'controller')
    listener({}, 'obsbot', 'camera')
  }
  assert.deepEqual(opened, ['camera'])

  const camera = catalog.find(entry => entry.id === 'obsbot').api
  await assert.rejects(camera.listCameras(), /disabled/)
  await camera.setEnabled(true)
  assert.deepEqual(await camera.getState(), { enabled: true, connected: false })
  await assert.rejects(camera.connect('unknown'), /camera/i)
  await assert.rejects(invoke('integrations:call', 'obsbot', 'write'), /Unknown/)
  await camera.setEnabled(false)
  assert.equal((await api.getState()).enabled, true)
})

const output = value => ({ provider: 'projector', value })
const settle = () => new Promise(resolve => setImmediate(resolve))

test('automatic projection uses available live controls, reports rejection and never queues over an operator', async () => {
  const state = { busy: false, live: { type: 'hymns' }, slides: [{ id: 'hymns' }, { id: 'pdf' }] }
  const calls = []
  const notices = []
  let receive
  bindAutomationResults({ onAutomationResult: handler => { receive = handler } }, {
    getState: () => state,
    show(id, options) {
      calls.push([id, options])
      return id === 'pdf' ? { ok: false, error: 'Missing file' } : { ok: true }
    }
  }, (phrase, action, error) => notices.push([phrase, action.value, error]))
  const show = id => receive({ status: 'show', action: output(id) })
  await show('hymns')
  await show('devices')
  state.busy = true
  await show('blank')
  state.busy = false
  await show('pdf')
  await show('blank')
  assert.deepEqual(calls, [['pdf', { automated: true }], ['blank', { automated: true }]])
  assert.deepEqual(notices, [
    ['automations.skipped', 'devices', undefined], ['automations.skipped', 'blank', undefined],
    ['automations.failed', 'pdf', 'Missing file'], ['automations.ran', 'blank', undefined]
  ])
})

test('automation saves and enables without prompts while run notifications and delete confirmation remain', async t => {
  class Element {
    constructor() {
      this.value = ''
      this.hidden = false
      this.disabled = false
      this.listeners = {}
      this.children = []
      this.classList = { add() {}, remove() {} }
    }
    addEventListener(name, callback) { this.listeners[name] = callback }
    setAttribute() {}
    focus() {}
    insertAdjacentHTML() {}
    append(...children) { this.children.push(...children) }
    appendChild(child) { this.append(child) }
    replaceChildren(...children) { this.children = children; this.value = children[0]?.value ?? '' }
    prepend(child) { this.children.unshift(child) }
  }
  const elements = new Map()
  const get = id => {
    if (!elements.has(id)) elements.set(id, new Element())
    return elements.get(id)
  }
  function makeCard() {
    const row = new Element()
    const parts = [0, 1].map(() => ({ querySelector: () => new Element() }))
    const warning = new Element()
    const toggle = new Element()
    const buttons = [new Element(), new Element()]
    row.querySelector = selector => selector === '.warning' ? warning : toggle
    row.querySelectorAll = selector => selector === 'button' ? buttons : parts
    return row
  }
  get('automation-editor').hidden = true
  get('automation-rule').content = { firstElementChild: { cloneNode: makeCard } }
  const body = new Element()
  const action = { provider: 'control4', method: 'runPreset', value: 'one', name: 'Evening' }
  const rules = []
  const calls = []
  let resultHandler
  let confirmations = 0
  const original = { window: global.window, document: global.document, fetch: global.fetch, Option: global.Option }
  t.after(() => Object.assign(global, original))
  global.window = {
    confirm: () => { confirmations++; return false },
    setTimeout() {},
    I18n: { t: key => key, addPhrases() {}, apply() {}, setText: (node, key) => { node.textContent = key } },
    electronAPI: {
      onAutomationResult: handler => { resultHandler = handler },
      getAutomations: async () => ({ rules: [...rules], choices: { control4: [action] } }),
      saveAutomation: async rule => {
        calls.push(rule)
        rules.splice(0, rules.length, { ...rule, id: 'rule-1' })
      },
      removeAutomation: async () => { throw new Error('Deletion should have been cancelled') }
    }
  }
  global.document = {
    body, createElement: () => new Element(), getElementById: get, addEventListener() {}
  }
  global.fetch = async () => ({ ok: true, json: async () => ({}), text: async () => '' })
  global.Option = class { constructor(label, value) { this.label = label; this.value = value } }
  const refresh = await initAutomations([{ id: 'control4', automationConfirm: 'old.confirmation' }], {
    getSavedOutputs: () => [{ id: 'hymnal', label: 'Hymnal' }]
  })
  await refresh()
  get('automation-add').listeners.click()
  get('automation-trigger').value = get('automation-trigger').children[1].value
  get('automation-action').value = get('automation-action').children[1].value
  get('automation-action').listeners.change()
  get('automation-editor').listeners.submit({ preventDefault() {} })
  await settle()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].enabled, true)
  assert.equal(confirmations, 0)
  let card = get('automation-list').children[0]
  card.querySelector('input').listeners.change()
  await settle()
  card = get('automation-list').children[0]
  card.querySelector('input').listeners.change()
  await settle()
  assert.deepEqual(calls.map(rule => rule.enabled), [true, false, true])
  assert.equal(confirmations, 0)
  await resultHandler({ status: 'ran', action })
  await resultHandler({ status: 'failed', action, error: 'Unavailable' })
  assert.deepEqual(body.children[0].children.map(node => node.textContent), ['automations.ran', 'automations.failed'])
  get('automation-list').children[0].querySelectorAll('button')[1].listeners.click()
  assert.equal(confirmations, 1)
})

async function automatedDevices() {
  const camera = require('../src/integrations/obsbot/ipc')
  const controller = require('../src/integrations/control4/ipc')
  const commands = []
  const backend = {
    async connect(address) {
      this.connected = true
      return {
        ...address, rooms: [{ id: 22, name: 'Hall' }, { id: 23, name: 'Chapel' }],
        buttons: [{ id: 8, name: 'Lights', room: 'Hall', screen: 'Stage' }], macros: [{ id: 8, name: 'Service' }]
      }
    },
    disconnect() { this.connected = false },
    getRoomSources(id) {
      return { video: [{ id: 40, name: 'Player' }], audio: id === 22 ? [{ id: 40, name: 'Player' }] : [] }
    },
    selectSource(value) { commands.push(['source', value]) },
    roomOff(id) { commands.push(['off', id]) },
    setVolume(value) { commands.push(['volume', value]) },
    pressButton(id) { commands.push(['button', id]) },
    runMacro(id) { commands.push(['macro', id]) }
  }
  function createDriver() {
    return {
      running: true, close() { this.running = false },
      async request(action, ...args) {
        if (action === 'list') return ['front', 'back'].map(key => ({ key, name: 'Tiny 2 Lite' }))
        if (action === 'open' || action === 'read') {
          return { controls: { zoom: { min: 0, max: 100, step: 1, value: 20 } }, presets: [1, 3], tracking: 0, asleep: false }
        }
        commands.push([action, ...args])
        return true
      }
    }
  }
  const f = setup({
    obsbot: () => ({ ...camera, createIntegration: options => camera.createIntegration({ ...options, createDriver }) }),
    control4: () => ({ ...controller, createIntegration: options => controller.createIntegration({ ...options, backend }) })
  })
  const call = (id, ...args) => f.invoke('integrations:call', id, ...args)
  const obsbot = (...args) => call('obsbot', ...args)
  const control4 = (...args) => call('control4', ...args)
  await obsbot('setEnabled', true)
  await obsbot('connect', (await obsbot('listCameras'))[0].id)
  await obsbot('saveView', { slot: 2, name: 'Hymnal' })
  await control4('setEnabled', true)
  await control4('connect', { host: 'test.local', port: 5020 })
  const { choices } = await f.invoke('automations:list')
  const save = (trigger, action) => f.invoke('automations:save', { enabled: true, trigger, action })
  const show = slide => f.registry.outputChanged(f.admin, slide)
  return { ...f, commands, backend, choices, obsbot, control4, save, show }
}

test('Control4 source and local preset choices execute in both directions without chaining', async () => {
  const { invoke, control4, save, show, commands, results, store } = await automatedDevices()
  const draft = { name: 'Evening', steps: [
    { type: 'selectSource', roomId: 22, kind: 'video', sourceId: 40 },
    { type: 'roomOff', roomId: 23 }
  ] }
  const [preset] = await control4('savePreset', draft)
  let choices = (await invoke('automations:list')).choices.control4
  const video = choices.find(choice => choice.value === 'video:22:40')
  const audio = choices.find(choice => choice.value === 'audio:22:40')
  const otherRoom = choices.find(choice => choice.value === 'video:23:40')
  const local = choices.find(choice => choice.value === preset.id)
  assert.equal(video.name, 'Hall / Player')
  assert.ok(audio && otherRoom && local)
  assert.equal(local.name, 'Evening')
  await save(video, output('hymns'))
  await save(local, output('hymnal'))
  await save(output('hymns'), local)
  await save(output('hymnal'), audio)

  await control4('selectSource', { roomId: 22, kind: 'audio', sourceId: 40 })
  await settle()
  assert.equal(results.length, 0)
  await control4('selectSource', { roomId: 22, kind: 'video', sourceId: 40 })
  await settle()
  assert.deepEqual(results.splice(0).map(item => item.action), [output('hymns')])
  commands.length = 0
  await control4('runPreset', preset.id)
  await settle()
  assert.deepEqual(commands, [['source', { roomId: 22, kind: 'video', sourceId: 40 }], ['off', 23]])
  assert.deepEqual(results.splice(0).map(item => item.action), [output('hymnal')])

  commands.length = 0
  show('hymns')
  await settle()
  assert.deepEqual(commands, [['source', { roomId: 22, kind: 'video', sourceId: 40 }], ['off', 23]])
  assert.deepEqual(results.splice(0).map(item => item.status), ['ran'])
  show('hymnal')
  await settle()
  assert.deepEqual(commands.at(-1), ['source', { roomId: 22, kind: 'audio', sourceId: 40 }])
  assert.deepEqual(results.splice(0).map(item => item.status), ['ran'])
  assert.equal(store.device.automations.length, 4)

  await control4('deletePreset', preset.id)
  choices = (await invoke('automations:list')).choices.control4
  assert.equal(choices.some(choice => choice.value === preset.id), false)
  await assert.rejects(control4('runPreset', preset.id), /not saved/)
  const [replacement] = await control4('savePreset', draft)
  assert.notEqual(replacement.id, preset.id)
  show('hymns')
  await settle()
  assert.equal(results.at(-1).status, 'unavailable')
})

test('Control4 preset commands share the queue and failed presets never trigger rules', async () => {
  const { invoke, control4, backend, save, commands, results } = await automatedDevices()
  const [preset] = await control4('savePreset', { name: 'Sequence', steps: [
    { type: 'roomOff', roomId: 22 }, { type: 'runMacro', macroId: 8 }
  ] })
  const local = (await invoke('automations:list')).choices.control4.find(choice => choice.value === preset.id)
  await save(local, output('hymns'))
  let release
  let started
  const running = new Promise(resolve => { started = resolve })
  backend.roomOff = async id => {
    commands.push(['off', id])
    started()
    await new Promise(resolve => { release = resolve })
  }
  const first = control4('runPreset', preset.id)
  await running
  const second = control4('pressButton', 8)
  await settle()
  assert.deepEqual(commands, [['off', 22]])
  release()
  await Promise.all([first, second])
  await settle()
  assert.deepEqual(commands, [['off', 22], ['macro', 8], ['button', 8]])
  assert.deepEqual(results.splice(0).map(item => item.action), [output('hymns')])
  backend.roomOff = () => { throw new Error('offline') }
  await assert.rejects(control4('runPreset', preset.id), /Step 1 of 2 failed.*offline/)
  await settle()
  assert.equal(results.length, 0)
})

test('Control4 source discovery and preset choices survive reconnect and stay controller-scoped', async () => {
  const { invoke, control4, backend, save, show, commands, results } = await automatedDevices()
  const [preset] = await control4('savePreset', { name: 'Quiet', steps: [{ type: 'roomOff', roomId: 22 }] })
  const local = (await invoke('automations:list')).choices.control4.find(choice => choice.value === preset.id)
  await save(output('hymns'), local)
  await control4('disconnect')
  assert.equal((await invoke('automations:list')).choices.control4, null)
  show('hymns')
  await settle()
  assert.deepEqual(commands.at(-1), ['off', 22])
  assert.equal(results.at(-1).status, 'ran')
  assert.ok((await invoke('automations:list')).choices.control4.some(choice => choice.value === 'video:23:40'))
  await control4('connect', { host: 'other.local', port: 5020 })
  assert.equal((await invoke('automations:list')).choices.control4.some(choice => choice.value === preset.id), false)
  await assert.rejects(control4('runPreset', preset.id), /not saved/)
  backend.getRoomSources = () => { throw new Error('discovery failed') }
  await assert.rejects(control4('connect', { host: 'test.local', port: 5020 }), /discovery failed/)
  assert.equal(backend.connected, false)
  assert.equal((await invoke('automations:list')).choices.control4, null)
})

test('output actions and successful equipment calls work in both directions without chaining', async () => {
  const { commands, choices, obsbot, control4, save, show, results, backend } = await automatedDevices()
  const [preset, , view] = choices.obsbot
  const [button, macro] = choices.control4
  assert.deepEqual(choices.obsbot.map(c => [c.method, c.value, c.name]), [
    ['recallPreset', 1, ''], ['recallPreset', 3, ''], ['recallView', 2, 'Hymnal']
  ])
  assert.equal(button.name, 'Hall / Stage / Lights')
  await save(output('hymnal'), view)
  await save(output('hymns'), preset)
  await save(output('hymns'), macro)
  await save(macro, output('hymns'))
  await save(view, output('hymnal'))
  await save(preset, button)
  show('hymnal')
  await settle()
  show('hymns')
  await settle()
  assert.deepEqual(commands, [['zoom', 20], ['preset', 1], ['macro', 8]])
  assert.deepEqual(results.splice(0).map(item => item.status), ['ran', 'ran', 'ran'])
  await obsbot('refresh')
  await obsbot('setZoom', 40)
  await control4('pressButton', 8)
  assert.deepEqual(results, [])
  await obsbot('recallView', 2)
  await control4('runMacro', 8)
  await settle()
  assert.deepEqual(results.splice(0).map(item => [item.status, item.action]), [['show', output('hymnal')], ['show', output('hymns')]])
  await obsbot('recallPreset', 1)
  await settle()
  assert.deepEqual(commands.at(-1), ['button', 8])
  assert.equal(results.length, 1)
  backend.runMacro = () => { throw new Error('Command failed') }
  await assert.rejects(control4('runMacro', 8), /Command failed/)
  assert.equal(results.length, 1)
})

test('only live approved choices can be saved or run; pausing, editing and removing persist independently', async () => {
  const { choices, invoke, obsbot, store, commands, save, show, results, connected } = await automatedDevices()
  const [preset, another] = choices.obsbot
  const trigger = output('hymnal')
  for (const invalid of [{ ...preset, value: 2 }, { ...preset, method: 'setZoom' }, { ...preset, method: 'disconnect' }]) {
    await assert.rejects(save(trigger, invalid), /unavailable/)
  }
  await assert.rejects(save(output('custom-1'), preset), /unavailable/)
  await assert.rejects(save(preset, another), /Invalid/)
  await assert.rejects(invoke('automations:save', { enabled: 'yes', trigger, action: preset }), /Invalid/)
  await save(trigger, preset)
  await assert.rejects(save(trigger, another), /already/)
  const [rule] = (await invoke('automations:list')).rules
  await invoke('automations:save', { ...rule, enabled: false })
  show('hymnal')
  await settle()
  assert.deepEqual(commands, [])
  await invoke('automations:save', { ...rule, action: another })
  show('hymnal')
  await settle()
  assert.deepEqual(commands.splice(0), [['preset', 3]])
  await obsbot('disconnect')
  show('hymnal')
  await settle()
  assert.deepEqual(commands.splice(0), [['preset', 3]])
  assert.equal(results.at(-1).status, 'ran')
  assert.deepEqual(connected.map(([id, session]) => [id, session.name]), [['obsbot', 'Tiny 2 Lite']])
  await obsbot('disconnect')
  await obsbot('connect', (await obsbot('listCameras'))[1].id)
  show('hymnal')
  await settle()
  assert.equal(results.at(-1).status, 'unavailable')
  assert.equal(connected.length, 1)
  store.device.automations[0].action = { ...(await invoke('automations:list')).choices.obsbot[0], method: 'setZoom' }
  show('hymnal')
  await settle()
  assert.deepEqual(commands, [])
  await invoke('automations:remove', rule.id)
  assert.deepEqual((await invoke('automations:list')).rules, [])
})

test('automations reopen only the saved controller of an enabled integration and report connection failures', async t => {
  const { backend, choices, control4, store, commands, save, show, results, connected } = await automatedDevices()
  const macro = choices.control4[1]
  await save(output('hymns'), macro)
  await control4('disconnect')
  show('hymns')
  await settle()
  assert.deepEqual(commands, [['macro', 8]])
  assert.deepEqual(connected.map(([id, session]) => [id, session.host]), [['control4', 'test.local']])
  await control4('disconnect')
  const { integrations } = store.device
  integrations.control4.endpoint = { host: 'other.local', port: 5020 }
  show('hymns')
  await settle()
  assert.equal(results.at(-1).status, 'unavailable')
  assert.equal(backend.connected, false)
  integrations.control4.endpoint = { host: 'test.local', port: 5020 }
  const log = t.mock.method(console, 'error', () => {})
  backend.connect = async () => { throw new Error('Controller offline') }
  show('hymns')
  await settle()
  assert.equal(log.mock.callCount(), 1)
  assert.deepEqual(results.at(-1), { status: 'failed', action: macro, error: 'Controller offline' })
  assert.equal(connected.length, 1)
})

test('slow equipment never blocks a second integration and superseded queued actions do not run', async () => {
  const { backend, control4, choices, save, show, commands } = await automatedDevices()
  const started = Promise.withResolvers()
  const waiting = Promise.withResolvers()
  backend.pressButton = () => { started.resolve(); return waiting.promise }
  await save(output('hymnal'), choices.control4[1])
  await save(output('hymnal'), choices.obsbot[0])
  const pending = control4('pressButton', 8)
  await started.promise
  show('hymnal')
  await settle()
  assert.deepEqual(commands, [['preset', 1]])
  show('blank')
  waiting.resolve()
  await pending
  await settle()
  assert.deepEqual(commands, [['preset', 1]])
})

test('unrelated device commands do not cancel a queued action and failures leave the original command successful', async t => {
  const { backend, control4, choices, obsbot, save, show, commands, results, store } = await automatedDevices()
  const started = Promise.withResolvers()
  const waiting = Promise.withResolvers()
  backend.pressButton = () => { started.resolve(); return waiting.promise }
  await save(output('hymns'), choices.control4[1])
  const pending = control4('pressButton', 8)
  await started.promise
  show('hymns')
  await obsbot('recallPreset', 1)
  assert.deepEqual(commands, [['preset', 1]])
  waiting.resolve()
  await pending
  await settle()
  assert.deepEqual(commands.at(-1), ['macro', 8])
  await save(choices.obsbot[0], choices.control4[1])
  const log = t.mock.method(console, 'error', () => {})
  backend.runMacro = () => { throw new Error('Macro failed') }
  assert.equal((await obsbot('recallPreset', 1)).name, 'Tiny 2 Lite')
  await settle()
  assert.equal(log.mock.callCount(), 1)
  assert.deepEqual(results.at(-1), { status: 'failed', action: choices.control4[1], error: 'Macro failed' })
  await save(choices.control4[0], output('devices'))
  store.controls.hiddenSlides = ['devices']
  await control4('pressButton', 8)
  await settle()
  assert.equal(results.at(-1).status, 'unavailable')
  await control4('setEnabled', false)
  show('hymns')
  await settle()
  assert.equal(results.at(-1).status, 'unavailable')
  assert.equal(log.mock.callCount(), 1)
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

test('integration queues bound outstanding work, preserve FIFO order, and admit work after draining', async () => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const calls = []
  const { invoke } = setup({
    player: () => ({
      manifest: { tab: 'Player' },
      createIntegration: () => ({
        actions: {
          wait() {
            started.resolve()
            return release.promise
          },
          record(value) { calls.push(value) }
        }
      })
    })
  })
  const call = (...args) => invoke('integrations:call', ...args)
  await call('player', 'setEnabled', true)

  const active = call('player', 'wait')
  await started.promise
  const queued = Array.from({ length: 15 }, (_, index) => call('player', 'record', index))
  await assert.rejects(call('player', 'record', 'overflow'), /busy/)

  release.resolve()
  await Promise.all([active, ...queued])
  assert.deepEqual(calls, Array.from({ length: 15 }, (_, index) => index))
  await call('player', 'record', 'after-drain')
  assert.equal(calls.at(-1), 'after-drain')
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
