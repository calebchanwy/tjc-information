const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

async function setup(api, { confirm = () => true } = {}) {
  const { createPanelRefresh } = await import('../src/integrations/panel-refresh.mjs')
  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase()
      this.value = ''
      this.checked = false
      this.disabled = false
      this.hidden = false
      this.textContent = ''
      this.attributes = {}
      this.children = []
      this.dataset = {}
      this.listeners = {}
      this.classList = { toggle() {}, add() {}, remove() {} }
    }
    addEventListener(event, listener) { this.listeners[event] = listener }
    append(...nodes) { this.children.push(...nodes) }
    replaceChildren(...nodes) { this.children = nodes }
    querySelectorAll(selector) {
      const found = []
      const visit = node => node.children.forEach(child => {
        if (child.tagName === selector.toUpperCase()) found.push(child)
        visit(child)
      })
      visit(this)
      return found
    }
    getAttribute(name) { return this.attributes[name] }
    setAttribute(name, value) { this.attributes[name] = value }
    focus() { this.focused = true }
    scrollIntoView() {}
    async fire(event) { await this.listeners[event]?.() }
  }
  const elements = new Map()
  const element = id => {
    if (!elements.has(id)) elements.set(id, new Element())
    return elements.get(id)
  }
  const tab = new Element()
  api.getSavedController ||= async () => null
  api.getPresets ||= async () => []
  api.savePreset ||= async preset => [{ id: 'preset-id', ...preset, controller: { host: session.host, port: session.port } }]
  api.deletePreset ||= async () => []
  api.runPreset ||= async () => {}
  api.getRoom ||= async () => structuredClone(room22)
  api.getRoomSources ||= async id => {
    const room = await api.getRoom(id)
    return { video: room.video, audio: room.audio }
  }
  api.getRoomStatuses ||= async () => [{ id: 22, status: room22.status }]
  const events = {}
  const timers = new Map()
  let nextTimer = 0
  function tick(delay = 8000) {
    assert.equal(timers.size, 1)
    const [id, timer] = timers.entries().next().value
    assert.equal(timer.delay, delay)
    timers.delete(id)
    return timer.callback()
  }
  const describe = (key, params) => params ? `${key} ${JSON.stringify(params)}` : key
  const window = {
    confirm,
    setTimeout: (callback, delay) => { timers.set(++nextTimer, { callback, delay }); return nextTimer },
    clearTimeout: id => timers.delete(id),
    I18n: {
      t: describe,
      setAttribute: (target, name, key, params) => target.setAttribute(name, describe(key, params)),
      setText: (target, key, params) => { target.textContent = key ? describe(key, params) : '' },
      setPlainText: (target, text) => { target.textContent = text }
    }
  }
  const document = {
    hidden: false,
    getElementById: element,
    querySelector: () => tab,
    createElement: tag => new Element(tag),
    addEventListener: (name, listener) => { events[name] = listener }
  }
  window.document = document
  const context = vm.createContext({ window, document })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/integrations/control4/panel.js'), 'utf8'), context)
  const panel = window.adminTabModules.Control4.init({
    api, tab, onBusy() {}, createPanelRefresh: options => createPanelRefresh(options, window)
  })
  const ready = panel.enable()
  return { element: id => element(`control4-${id}`), tab, document, events, timers, tick, panel, ready }
}

const plain = value => JSON.parse(JSON.stringify(value))
const settle = () => new Promise(resolve => setImmediate(resolve))
function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}
const session = {
  host: '192.168.1.20', port: 5020, version: '2.9.0.528365-res',
  rooms: [{ id: 22, name: '1F Room 1.2' }],
  macros: [{ id: 16, name: 'Input up' }],
  buttons: [
    { id: 102, name: 'Friday Night', screen: 'Scenes', roomId: null, room: null },
    { id: 112, name: 'All Off', screen: 'Scenes', roomId: null, room: null },
    { id: 21202, name: 'Projector On', screen: 'Projector', roomId: 21, room: 'Room 1.1' }
  ]
}
const room22 = {
  id: 22, name: '1F Room 1.2',
  video: [{ id: 40, name: 'Apple TV' }],
  audio: [{ id: 95, name: 'Wireless Mic' }],
  remotes: [],
  status: { on: false, videoId: null, audioId: null, volume: 100, muted: false }
}

function levels(container) {
  const [slider, number] = container.querySelectorAll('input')
  const [down, up, mute] = container.querySelectorAll('button')
  return { slider, number, down, up, mute }
}

test('Control4 connects to the entered address and lists custom buttons by screen', async () => {
  const markup = fs.readFileSync(path.join(__dirname, '../src/integrations/control4/panel.html'), 'utf8')
  assert.ok(markup.indexOf('id="control4-status"') < markup.indexOf('id="control4-login"'))
  assert.ok(markup.indexOf('id="control4-status"') < markup.indexOf('id="control4-controls"'))
  const pageOrder = [...markup.matchAll(/id="control4-show-(presets|scenes|rooms|volumes)"/g)].map(match => match[1])
  assert.deepEqual(pageOrder, ['presets', 'scenes', 'rooms', 'volumes'])
  const calls = []
  const api = {
    connect: async address => { calls.push(['connect', address]); return session },
    pressButton: async id => calls.push(['press', id]),
    runMacro: async id => calls.push(['macro', id]),
    disconnect: async () => calls.push(['disconnect'])
  }
  const { element, panel, ready } = await setup(api)
  await ready
  assert.equal(calls.length, 0)
  element('host').value = ' 192.168.1.20 '
  element('port').value = '5020'
  await element('connect').fire('click')
  assert.deepEqual(plain(calls[0]), ['connect', { host: '192.168.1.20', port: 5020 }])
  assert.equal(element('controls').hidden, false)
  assert.equal(element('login').hidden, true)
  assert.match(element('connection').textContent, /2\.9\.0/)
  assert.equal(element('presets').hidden, false)
  assert.equal(element('rooms').hidden, true)
  assert.equal(element('scenes').hidden, true)
  assert.equal(element('shortcuts').children.length, 0)
  await element('show-scenes').fire('click')
  assert.equal(element('scenes').hidden, false)
  const [scenes, scenesRow, projector, projectorRow] = element('buttons').children
  assert.equal(scenes.textContent, 'Scenes')
  assert.deepEqual(scenesRow.children.map(button => button.textContent), ['Friday Night', 'All Off'])
  assert.equal(projector.textContent, 'control4.roomScreen {"room":"Room 1.1","screen":"Projector"}')
  assert.equal(projectorRow.children.length, 1)
  await scenesRow.children[1].listeners.click()
  assert.deepEqual(calls.at(-1), ['press', 112])
  await element('macro-list').children[0].fire('click')
  assert.deepEqual(calls.at(-1), ['macro', 16])
  panel.disable()
  assert.equal(element('controls').hidden, true)
  assert.equal(element('buttons').children.length, 0)
})

test('a controller opened by an automation replaces the address form and can be refreshed again', async () => {
  const { element, panel, ready } = await setup({})
  await ready
  await panel.connected(session)
  await panel.connected(session)
  assert.equal(element('login').hidden, true)
  assert.equal(element('controls').hidden, false)
  assert.match(element('connection').textContent, /2\.9\.0/)
  assert.equal(element('room-name').textContent, room22.name)
  assert.equal(element('macro-list').children.length, 1)
})

test('Control4 only runs custom buttons and macros after confirmation', async () => {
  const pressed = []
  const api = {
    connect: async () => session,
    pressButton: async id => pressed.push(id),
    runMacro: async id => pressed.push(id)
  }
  const { element } = await setup(api, { confirm: () => false })
  await settle()
  await element('connect').fire('click')
  await element('buttons').children[1].children[0].listeners.click()
  await element('macro-list').children[0].fire('click')
  assert.deepEqual(pressed, [])
})

test('Watch and Listen expose choices without changing the room until a source is pressed', async () => {
  const calls = []
  const api = {
    connect: async () => session,
    getRoom: async id => { calls.push(['room', id]); return structuredClone(room22) },
    selectSource: async options => {
      calls.push(['select', options])
      return { on: true, videoId: options.kind === 'video' ? 40 : null, audioId: 95, volume: 60, muted: false }
    }
  }
  const { element } = await setup(api)
  await settle()
  await element('connect').fire('click')
  assert.equal(element('room-status').textContent, 'control4.roomOff')
  assert.equal(element('remote').hidden, true)
  assert.equal(element('video').hidden, false)
  assert.equal(element('audio').hidden, true)
  await element('listen').fire('click')
  assert.equal(element('audio').hidden, false)
  assert.deepEqual(calls, [['room', 22]])
  const mic = element('audio').children[0]
  assert.equal(mic.textContent, 'Wireless Mic')
  await mic.fire('click')
  assert.equal(element('room-status').textContent, 'control4.roomOn')
  assert.equal(mic.getAttribute('aria-pressed'), 'true')
  assert.equal(element('audio-name').textContent, 'Wireless Mic')
  await element('watch').fire('click')
  await element('video').children[0].fire('click')
  assert.deepEqual(plain(calls.slice(1)), [
    ['select', { roomId: 22, kind: 'audio', sourceId: 95 }],
    ['select', { roomId: 22, kind: 'video', sourceId: 40 }]
  ])
  assert.equal(element('video-name').textContent, 'Apple TV')
  assert.equal(mic.getAttribute('aria-pressed'), 'true')
})

test('Control4 reports connection failures and stays on the address form', async () => {
  const api = {
    connect: async () => { throw new Error('connect ECONNREFUSED 192.168.1.20:5020') }
  }
  const { element } = await setup(api)
  await settle()
  await element('connect').fire('click')
  assert.equal(element('login').hidden, false)
  assert.match(element('status').textContent, /control4.failed .*ECONNREFUSED/)
  assert.equal(element('connect').disabled, false)
})

test('Control4 prefills the last controller address when enabled', async () => {
  const api = {
    getSavedController: async () => ({ host: '10.0.0.5', port: 5021 })
  }
  const { element } = await setup(api)
  await settle()
  assert.equal(element('host').value, '10.0.0.5')
  assert.equal(element('port').value, '5021')
})

test('Control4 room power and volume controls follow the room status', async () => {
  const calls = []
  const on = { on: true, videoId: null, audioId: 95, volume: 40, muted: false, discreteVolume: true, discreteMute: true }
  const api = {
    connect: async () => session,
    getRoom: async () => ({ ...structuredClone(room22), status: { ...on } }),
    setMuted: async options => { calls.push(['mute', options.muted]); return { ...on, muted: options.muted } },
    setVolume: async options => { calls.push(['volume', options.level]); return { ...on, volume: options.level } },
    stepVolume: async options => { calls.push(['step', options.direction]); return { ...on, volume: 41 } },
    roomOff: async () => { calls.push(['off']); return { ...on, on: false, audioId: null } }
  }
  const { element } = await setup(api)
  await settle()
  await element('connect').fire('click')
  const { slider, number, down, up, mute } = levels(element('room-volume'))
  assert.equal(slider.value, '40')
  assert.equal(mute.textContent, 'control4.mute')
  await mute.fire('click')
  assert.equal(mute.textContent, 'control4.unmute')
  assert.equal(element('room').children[0].children[0].textContent, 'control4.muted')
  slider.value = '25'
  await slider.fire('input')
  assert.equal(number.value, '25')
  assert.equal(calls.length, 1)
  await slider.fire('change')
  number.value = '101'
  await number.fire('change')
  assert.equal(element('status').textContent, 'control4.invalidLevel')
  assert.equal(number.value, '25')
  await up.fire('click')
  assert.equal(slider.value, '41')
  await element('off').fire('click')
  assert.equal(element('room-status').textContent, 'control4.roomOff')
  for (const control of [element('off'), mute, up, down, slider, number]) assert.equal(control.disabled, true)
  assert.deepEqual(plain(calls), [['mute', true], ['volume', 25], ['step', 'up'], ['off']])
})

test('the mixer targets each room, including audio-only and relative-volume rooms', async () => {
  const calls = []
  const status = { on: true, audioId: 95, volume: 43, discreteVolume: true, discreteMute: true }
  const relative = { on: true, volume: null, discreteVolume: false, discreteMute: false, muteKey: { remoteId: 52, keyId: 139 } }
  const other = { id: 21, name: 'Room 1.1' }
  const api = {
    connect: async () => ({ ...session, rooms: [...session.rooms, other] }),
    getRoomStatuses: async () => [{ id: 22, status }, { id: 21, status: relative }],
    getRoom: async id => id === 22 ? { ...room22, video: [], status } : { ...room22, ...other, status: relative },
    setVolume: async request => { calls.push(request); return { ...status, volume: request.level } },
    pressKey: async request => { calls.push(request); return relative },
    stepVolume: async request => { calls.push(request); return relative }
  }
  const { element } = await setup(api)
  await settle()
  await element('connect').fire('click')
  assert.equal(element('watch').disabled, true)
  assert.equal(element('audio').hidden, false)
  await element('show-volumes').fire('click')
  const [first, second] = element('mixer').children
  const absolute = levels(first.children[1])
  absolute.number.value = '0'
  await absolute.number.fire('change')
  assert.equal(levels(element('room-volume')).slider.value, '0')
  const tv = levels(second.children[1])
  assert.equal(tv.slider.hidden, true)
  assert.equal(tv.mute.textContent, 'control4.toggleMute')
  await tv.mute.fire('click')
  await tv.down.fire('click')
  assert.deepEqual(plain(calls), [
    { roomId: 22, level: 0 }, { roomId: 21, remoteId: 52, keyId: 139 }, { roomId: 21, direction: 'down' }
  ])
  await second.children[0].children[0].fire('click')
  assert.equal(element('rooms').hidden, false)
  assert.equal(element('room-name').textContent, other.name)
  assert.equal(element('shortcuts').children[1].children[0].textContent, 'Projector On')
})

test('remotes follow the active source, retain room devices and confirm direct power changes', async () => {
  const calls = []
  const prompts = []
  const keys = ['PLAY', 'NUMBER_1', 'ON', 'OFF', 'INPUT_TOGGLE', 'OPEN_CLOSE'].map((name, index) => ({ id: index + 1, name }))
  const player = { id: 40, name: 'Player', source: true, keys }
  const tv = { id: 52, name: 'TV', source: false, keys: [{ id: 101, name: 'Power On' }, { id: 113, name: 'Up' }] }
  const on = { ...room22.status, on: true, videoId: 40 }
  const api = {
    connect: async () => session,
    getRoom: async () => ({ ...room22, remotes: [tv, player] }),
    selectSource: async () => on,
    pressKey: async options => { calls.push(options); return on }
  }
  const { element } = await setup(api, { confirm: message => { prompts.push(message); return false } })
  const key = name => element('keys').querySelectorAll('button').find(node => node.dataset.key === name)
  await settle()
  await element('connect').fire('click')
  await element('remote').fire('click')
  assert.equal(element('remote-name').textContent, 'TV')
  assert.equal(key('PLAY'), undefined)
  await key('POWER_ON').fire('click')
  assert.equal(calls.length, 0)
  await element('watch').fire('click')
  await element('video').children[0].fire('click')
  await element('remote').fire('click')
  assert.equal(element('remote-name').textContent, 'Player')
  assert.equal(key('NUMBER_1').textContent, '1')
  for (const name of ['POWER_ON', 'POWER_OFF', 'TOGGLE_INPUT', 'OPEN_CLOSE']) await key(name).fire('click')
  assert.equal(prompts.filter(text => /control4.confirmSharedKey .*Player/.test(text)).length, 4)
  assert.equal(calls.length, 0)
  await key('PLAY').fire('click')
  await element('devices').children[0].fire('click')
  await key('UP').fire('click')
  assert.deepEqual(plain(calls), [
    { roomId: 22, remoteId: 40, keyId: 1 }, { roomId: 22, remoteId: 52, keyId: 113 }
  ])
  await element('refresh').fire('click')
  assert.equal(element('devices').hidden, true)
  assert.equal(key('PLAY'), undefined)
})

test('room updates pause outside Control4 and resume on return without interrupting a connection', async () => {
  const initial = deferred()
  const api = {
    connect: async () => session,
    getRoomStatuses: () => initial.promise,
    disconnect: async () => {}
  }
  const { element, tab, document, events, timers, tick } = await setup(api)
  await settle()
  tab.setAttribute('aria-pressed', 'true')
  const connecting = element('connect').fire('click')
  await settle()
  tab.setAttribute('aria-pressed', 'false')
  events['admin-tab-change']()
  initial.resolve([{ id: 22, status: room22.status }])
  await connecting
  assert.equal(element('room-name').textContent, room22.name)
  assert.equal(timers.size, 0)

  let reads = 0
  api.getRoomStatuses = async () => {
    reads++
    return [{ id: 22, status: { ...room22.status, on: true, audioId: 95 } }]
  }
  tab.setAttribute('aria-pressed', 'true')
  events['admin-tab-change']()
  await tick(0)
  assert.equal(element('audio-name').textContent, 'Wireless Mic')
  document.hidden = true
  events.visibilitychange()
  assert.equal(timers.size, 0)
  document.hidden = false
  events.visibilitychange()
  await tick(0)
  await tick()
  assert.equal(reads, 3)
  // The timer may already be due when the window becomes hidden.
  document.hidden = true
  await tick()
  assert.equal(reads, 3)
  document.hidden = false
  events.visibilitychange()
  await element('disconnect').fire('click')
  events['admin-tab-change']()
  assert.equal(timers.size, 0)
})

test('a slow room update cannot overlap another poll or undo a newer command', async () => {
  const on = { ...room22.status, on: true }
  const api = {
    connect: async () => session,
    getRoom: async () => ({ ...room22, status: on }),
    roomOff: async () => room22.status
  }
  const { element, tab, events, timers, tick } = await setup(api)
  await settle()
  tab.setAttribute('aria-pressed', 'true')
  await element('connect').fire('click')
  const delayed = deferred()
  api.getRoomStatuses = () => delayed.promise
  const polling = tick()
  events['admin-tab-change']()
  assert.equal(timers.size, 0)
  assert.equal(element('controls').disabled, false)
  await element('off').fire('click')
  delayed.resolve([{ id: 22, status: on }])
  await polling
  assert.equal(element('room-status').textContent, 'control4.roomOff')
  assert.equal(timers.size, 1)
})

test('updates preserve a volume edit while keeping other controls in sync', async () => {
  const on = { on: true, volume: 40, discreteVolume: true, discreteMute: true }
  const api = {
    connect: async () => session,
    getRoom: async () => ({ ...room22, status: on }),
    setVolume: async ({ level }) => ({ ...on, volume: level })
  }
  const { element, tab, tick } = await setup(api)
  await settle()
  tab.setAttribute('aria-pressed', 'true')
  await element('connect').fire('click')
  const room = levels(element('room-volume'))
  const mixer = levels(element('mixer').children[0].children[1])
  room.number.value = '7'
  await room.number.fire('input')
  api.getRoomStatuses = async () => [{ id: 22, status: { ...on, volume: 35, muted: true } }]
  await tick()
  assert.equal(room.number.value, '7')
  assert.equal(mixer.number.value, '35')
  assert.equal(room.mute.textContent, 'control4.unmute')
  await room.number.fire('change')
  assert.equal(mixer.number.value, '7')
  await element('show-volumes').fire('click')
  mixer.slider.value = '26'
  await mixer.slider.fire('input')
  await tick()
  assert.equal(mixer.slider.value, '26')
  assert.equal(mixer.number.value, '26')
  assert.equal(room.number.value, '35')
  await mixer.slider.fire('change')
  assert.equal(room.number.value, '26')
})

test('a failed poll flags stale state and stops until a successful retry', async () => {
  const api = { connect: async () => session }
  const { element, tab, timers, tick } = await setup(api)
  await settle()
  tab.setAttribute('aria-pressed', 'true')
  await element('connect').fire('click')
  api.getRoomStatuses = async () => { throw new Error('Controller unavailable') }
  await tick()
  assert.equal(element('connection').hidden, true)
  assert.match(element('status').textContent, /control4.refreshFailed .*Controller unavailable/)
  assert.equal(timers.size, 0)
  api.getRoomStatuses = async () => [{ id: 22, status: { ...room22.status, on: true } }]
  await element('refresh').fire('click')
  assert.equal(element('status').textContent, '')
  assert.equal(element('connection').hidden, false)
  assert.equal(element('room-status').textContent, 'control4.roomOn')
  await tick()
})

test('custom presets save actions in the user-selected order and run the selected preset', async () => {
  const calls = []
  const prompts = []
  let saved = []
  const api = {
    connect: async () => session,
    getPresets: async () => saved,
    savePreset: async draft => {
      saved = [{ id: 'preset-id', controller: { host: session.host, port: 5020 }, ...draft }]
      return saved
    },
    getRoom: async () => structuredClone(room22),
    getRoomStatuses: async () => [{ id: 22, status: room22.status }],
    runPreset: async id => { calls.push(['runPreset', id]) }
  }
  const { element, ready } = await setup(api, { confirm: prompt => { prompts.push(prompt); return false } })
  await ready
  await element('connect').fire('click')
  await element('create-preset').fire('click')
  await element('add-preset-step').fire('click')
  const [sourceStep, offStep] = element('preset-steps').children
  sourceStep.querySelectorAll('select')[0].value = 'selectSource'
  await sourceStep.querySelectorAll('select')[0].fire('change')
  offStep.querySelectorAll('select')[0].value = 'roomOff'
  await offStep.querySelectorAll('select')[0].fire('change')
  const sourceSelect = sourceStep.querySelectorAll('select')[3]
  sourceSelect.value = '40'
  await offStep.querySelectorAll('button')[0].fire('click')
  assert.equal(element('preset-steps').children[0].children[0].textContent, 'control4.presetActionNumber {"number":1}')
  assert.equal(element('preset-steps').children[1].children[0].textContent, 'control4.presetActionNumber {"number":2}')
  element('preset-name').value = 'Movie night'
  await element('save-preset').fire('click')
  assert.equal(element('create-preset').focused, true)
  assert.deepEqual(plain(saved[0].steps), [
    { type: 'roomOff', roomId: 22 },
    { type: 'selectSource', roomId: 22, kind: 'video', sourceId: 40 }
  ])
  await element('preset-list').children[0].children[1].children[0].fire('click')
  assert.deepEqual(plain(calls), [['runPreset', 'preset-id']])
  assert.deepEqual(prompts, [])
  assert.match(element('status').textContent, /control4.presetDone/)
})

test('creating and adding actions is local, and cancel discards the draft', async () => {
  let roomReads = 0
  const api = {
    connect: async () => session,
    getRoom: async () => { roomReads++; return structuredClone(room22) }
  }
  const { element, ready } = await setup(api)
  await ready
  await element('connect').fire('click')
  const readsAtStart = roomReads
  await element('create-preset').fire('click')
  assert.equal(element('preset-editor').hidden, false)
  assert.equal(element('create-preset').hidden, true)
  assert.equal(element('preset-list').hidden, true)
  assert.equal(element('preset-steps').children.length, 1)
  assert.equal(element('preset-steps').children[0].querySelectorAll('select')[0].value, '')
  await element('add-preset-step').fire('click')
  assert.equal(element('preset-steps').children.length, 2)
  assert.equal(element('preset-steps').children[1].querySelectorAll('select')[0].focused, true)
  assert.equal(roomReads, readsAtStart)
  element('preset-name').value = 'Unfinished'
  await element('cancel-preset').fire('click')
  assert.equal(element('preset-editor').hidden, true)
  assert.equal(element('create-preset').hidden, false)
  assert.equal(element('preset-list').hidden, false)
  assert.equal(element('preset-name').value, '')
  assert.equal(element('create-preset').focused, true)
  await element('create-preset').fire('click')
  assert.equal(element('preset-steps').children.length, 1)
})

test('multiple preset cards clearly target the selected run and delete actions', async () => {
  const presets = [
    { id: 'one', name: 'Morning', steps: [{ type: 'roomOff', roomId: 22 }] },
    { id: 'two', name: 'Evening', steps: [{ type: 'pressButton', buttonId: 102 }] }
  ]
  const calls = []
  const prompts = []
  const api = {
    connect: async () => session,
    getPresets: async () => presets,
    runPreset: async id => { calls.push(['run', id]) },
    deletePreset: async id => { calls.push(['delete', id]); return presets.filter(preset => preset.id !== id) }
  }
  const { element, ready } = await setup(api, { confirm: prompt => { prompts.push(prompt); return true } })
  await ready
  await element('connect').fire('click')
  const [morning, evening] = element('preset-list').children
  assert.equal(morning.children[0].children[0].textContent, 'Morning')
  assert.equal(evening.children[0].children[0].textContent, 'Evening')
  assert.equal(evening.children[0].children[2].textContent, 'control4.presetActionCount {"count":1}')
  assert.equal(evening.children[1].children[0].className, 'control4-preset-run')
  assert.equal(evening.children[1].children[0].textContent, 'control4.runPreset')
  assert.equal(evening.children[1].children[0].getAttribute('aria-label'), 'control4.runNamedPreset {"name":"Evening"}')
  assert.equal(morning.children[1].children[1].getAttribute('aria-label'), 'control4.deleteNamedPreset {"name":"Morning"}')
  await evening.children[1].children[0].fire('click')
  assert.deepEqual(calls, [['run', 'two']])
  assert.deepEqual(prompts, [])
  await morning.children[1].children[1].fire('click')
  assert.deepEqual(calls, [['run', 'two'], ['delete', 'one']])
  assert.match(prompts[0], /"name":"Morning"/)
  assert.equal(element('create-preset').focused, true)
  assert.equal(element('preset-list').children[0].children[0].children[0].textContent, 'Evening')
})

test('a preset runs without confirmation and reports completion', async () => {
  const calls = []
  const api = {
    connect: async () => session,
    getPresets: async () => [{ id: 'one', name: 'Evening', steps: [{ type: 'roomOff', roomId: 22 }] }],
    runPreset: async id => { calls.push(id) }
  }
  const { element, ready } = await setup(api, { confirm: () => false })
  await ready
  await element('connect').fire('click')
  await element('preset-list').children[0].children[1].children[0].fire('click')
  assert.deepEqual(calls, ['one'])
  assert.match(element('status').textContent, /control4.presetDone/)
})

test('preset cards describe each action, including missing items and asynchronously loaded sources', async () => {
  const lookup = deferred()
  const roomReads = []
  const next = { ...session, rooms: [...session.rooms, { id: 23, name: 'Hall' }] }
  const steps = [
    { type: 'selectSource', roomId: 23, kind: 'audio', sourceId: 95 },
    { type: 'selectSource', roomId: 99, kind: 'video', sourceId: 88 },
    { type: 'setVolume', roomId: 22, level: 35 },
    { type: 'setMuted', roomId: 22, muted: true },
    { type: 'setMuted', roomId: 22, muted: false },
    { type: 'roomOff', roomId: 22 },
    { type: 'pressButton', buttonId: 102 },
    { type: 'pressButton', buttonId: 999 },
    { type: 'runMacro', macroId: 16 },
    { type: 'runMacro', macroId: 999 }
  ]
  const api = {
    connect: async () => next,
    getPresets: async () => [{ id: 'one', name: 'Details', steps }],
    getRoomStatuses: async () => [22, 23].map(id => ({ id, status: room22.status })),
    getRoom: async id => { roomReads.push(id); return structuredClone(room22) },
    getRoomSources: async id => id === 23 ? lookup.promise : { video: room22.video, audio: room22.audio }
  }
  const { element, events, ready } = await setup(api)
  await ready
  await element('connect').fire('click')
  const summary = element('preset-list').children[0].children[0].children[1]
  assert.match(summary.children[0].textContent, /presetSourceId.*95/)
  assert.match(summary.children[1].textContent, /presetRoomId.*99/)
  assert.deepEqual(roomReads, [22])
  lookup.resolve({ video: room22.video, audio: room22.audio })
  await settle()
  assert.match(summary.children[0].textContent, /Hall.*Wireless Mic.*presetAudio/)
  assert.match(summary.children[2].textContent, /presetSummarySetVolume.*35/)
  assert.match(summary.children[3].textContent, /presetSummaryMute/)
  assert.match(summary.children[4].textContent, /presetSummaryUnmute/)
  assert.match(summary.children[5].textContent, /presetSummaryRoomOff/)
  assert.match(summary.children[6].textContent, /Scenes \/ Friday Night/)
  assert.match(summary.children[7].textContent, /presetButtonId.*999/)
  assert.match(summary.children[8].textContent, /Input up/)
  assert.match(summary.children[9].textContent, /presetMacroId.*999/)
  const old = summary.children[1]
  events['language-change']()
  assert.notEqual(summary.children[1], old)
  assert.match(summary.children[1].textContent, /presetSourceId.*88/)
})

test('source lookup failures do not replace preset run feedback', async () => {
  const lookup = deferred()
  const next = { ...session, rooms: [...session.rooms, { id: 23, name: 'Hall' }] }
  const api = {
    connect: async () => next,
    getPresets: async () => [{ id: 'one', name: 'Evening', steps: [{ type: 'selectSource', roomId: 23, kind: 'audio', sourceId: 95 }] }],
    getRoomStatuses: async () => [22, 23].map(id => ({ id, status: room22.status })),
    getRoomSources: async id => id === 23 ? lookup.promise : { video: room22.video, audio: room22.audio },
    selectSource: async () => {}
  }
  const { element, ready } = await setup(api)
  await ready
  await element('connect').fire('click')
  await element('preset-list').children[0].children[1].children[0].fire('click')
  lookup.resolve(Promise.reject(new Error('Unavailable')))
  await settle()
  assert.match(element('status').textContent, /control4.presetDone/)
  assert.match(element('preset-sources-error').textContent, /control4.presetSourcesFailed.*Unavailable/)
})

test('a stale preset source lookup cannot update a replacement session', async () => {
  const lookup = deferred()
  const next = { ...session, rooms: [...session.rooms, { id: 23, name: 'Hall' }] }
  let delayed = true
  const api = {
    getPresets: async () => [{ id: 'one', name: 'Evening', steps: [{ type: 'selectSource', roomId: 23, kind: 'audio', sourceId: 95 }] }],
    getRoomStatuses: async () => [22, 23].map(id => ({ id, status: room22.status })),
    getRoomSources: async id => id === 23
      ? (delayed ? lookup.promise : { video: [], audio: [{ id: 95, name: 'New source' }] })
      : { video: room22.video, audio: room22.audio }
  }
  const { element, panel, ready } = await setup(api)
  await ready
  await panel.connected(next)
  delayed = false
  await panel.connected(next)
  await settle()
  lookup.resolve({ video: [], audio: [{ id: 95, name: 'Old source' }] })
  await settle()
  const line = element('preset-list').children[0].children[0].children[1].children[0].textContent
  assert.match(line, /New source/)
  assert.doesNotMatch(line, /Old source/)
})

test('preset editor explains missing name, actions, and source before saving', async () => {
  const { validatePresetDraft } = require('../src/control4-presets')
  const saved = []
  const api = {
    connect: async () => session,
    savePreset: async draft => { saved.push(validatePresetDraft(plain(draft))); return [] }
  }
  const { element, ready } = await setup(api)
  await ready
  await element('connect').fire('click')
  await element('create-preset').fire('click')
  await element('save-preset').fire('click')
  assert.equal(element('preset-error').textContent, 'control4.presetInvalidName')
  assert.equal(element('preset-name').focused, true)
  element('preset-name').value = 'Test'
  await element('preset-steps').children[0].querySelectorAll('button')[2].fire('click')
  await element('save-preset').fire('click')
  assert.equal(element('preset-error').textContent, 'control4.presetNeedsAction')
  assert.equal(element('add-preset-step').focused, true)
  await element('add-preset-step').fire('click')
  await element('save-preset').fire('click')
  assert.equal(element('preset-error').textContent, 'control4.presetInvalidField {"step":1,"field":"control4.presetAction"}')
  const action = element('preset-steps').children[0].querySelectorAll('select')[0]
  action.value = 'selectSource'
  await action.fire('change')
  await element('save-preset').fire('click')
  assert.equal(element('preset-error').textContent, 'control4.presetInvalidField {"step":1,"field":"control4.presetSource"}')
  assert.equal(saved.length, 0)
  const source = element('preset-steps').children[0].querySelectorAll('select')[3]
  assert.equal(source.focused, true)
  source.value = '40'
  await element('save-preset').fire('click')
  assert.equal(element('preset-error').textContent, '')
  assert.deepEqual(saved, [{ name: 'Test', steps: [{ type: 'selectSource', roomId: 22, kind: 'video', sourceId: 40 }] }])
})

test('preset editor rejects blank mute, volume, button and macro fields instead of guessing', async () => {
  const saved = []
  const api = { connect: async () => session, savePreset: async draft => { saved.push(plain(draft)); return [] } }
  const { element, ready } = await setup(api)
  await ready
  await element('connect').fire('click')
  await element('create-preset').fire('click')
  element('preset-name').value = 'Test'
  await element('add-preset-step').fire('click')
  const [first, second] = element('preset-steps').children
  first.querySelectorAll('select')[0].value = 'roomOff'
  await first.querySelectorAll('select')[0].fire('change')
  const cases = [
    ['setMuted', 'select', 2, 'control4.presetMuteAction', 'false'],
    ['setVolume', 'input', 0, 'control4.presetLevel', '0'],
    ['pressButton', 'select', 1, 'control4.presetButtonLabel', '102'],
    ['runMacro', 'select', 1, 'control4.presetMacroLabel', '16']
  ]
  for (const [type, tag, index, label, valid] of cases) {
    second.querySelectorAll('select')[0].value = type
    await second.querySelectorAll('select')[0].fire('change')
    const control = second.querySelectorAll(tag)[index]
    control.value = ''
    await element('save-preset').fire('click')
    assert.equal(element('preset-error').textContent, `control4.presetInvalidField {"step":2,"field":"${label}"}`)
    assert.equal(control.focused, true)
    assert.equal(saved.length, 0)
    control.value = valid
  }
  await element('save-preset').fire('click')
  assert.deepEqual(saved[0].steps, [{ type: 'roomOff', roomId: 22 }, { type: 'runMacro', macroId: 16 }])
})

test('preset editor saves explicitly selected unmute and zero volume values', async () => {
  const { validatePresetDraft } = require('../src/control4-presets')
  const saved = []
  const api = {
    connect: async () => session,
    savePreset: async draft => { saved.push(validatePresetDraft(plain(draft))); return [] }
  }
  const { element, ready } = await setup(api)
  await ready
  await element('connect').fire('click')
  await element('create-preset').fire('click')
  element('preset-name').value = 'Quiet'
  await element('add-preset-step').fire('click')
  const [mute, volume] = element('preset-steps').children
  mute.querySelectorAll('select')[0].value = 'setMuted'
  await mute.querySelectorAll('select')[0].fire('change')
  mute.querySelectorAll('select')[2].value = 'false'
  volume.querySelectorAll('select')[0].value = 'setVolume'
  await volume.querySelectorAll('select')[0].fire('change')
  volume.querySelectorAll('input')[0].value = '0'
  await element('save-preset').fire('click')
  assert.deepEqual(saved[0].steps, [
    { type: 'setMuted', roomId: 22, muted: false },
    { type: 'setVolume', roomId: 22, level: 0 }
  ])
})

test('preset execution reports the failed step from the integration', async () => {
  const calls = []
  const preset = {
    id: 'preset-id',
    name: 'Movie night',
    controller: { host: session.host, port: 5020 },
    steps: [
      { type: 'roomOff', roomId: 22 },
      { type: 'setVolume', roomId: 22, level: 25 },
      { type: 'pressButton', buttonId: 102 }
    ]
  }
  const api = {
    connect: async () => session,
    getPresets: async () => [preset],
    getRoom: async () => structuredClone(room22),
    getRoomStatuses: async () => [{ id: 22, status: room22.status }],
    runPreset: async id => {
      calls.push(['runPreset', id])
      throw new Error('Step 2 of 3 failed. Earlier actions may already have changed the system. offline')
    }
  }
  const { element, ready } = await setup(api)
  await ready
  await element('connect').fire('click')
  await element('preset-list').children[0].children[1].children[0].fire('click')
  assert.deepEqual(plain(calls), [['runPreset', 'preset-id']])
  assert.match(element('status').textContent, /control4\.presetStepFailed/)
  assert.match(element('status').textContent, /current\\":2/)
  assert.match(element('status').textContent, /offline/)
})
