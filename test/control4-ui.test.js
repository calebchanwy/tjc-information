const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function setup(api, { confirm = () => true } = {}) {
  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase()
      this.value = ''
      this.checked = false
      this.disabled = false
      this.hidden = false
      this.textContent = ''
      this.options = []
      this.children = []
      this.dataset = {}
      this.listeners = {}
      this.classList = { toggle() {}, add() {}, remove() {} }
    }
    addEventListener(event, listener) { this.listeners[event] = listener }
    add(option) { this.options.push(option) }
    append(...nodes) { this.children.push(...nodes) }
    replaceChildren() { this.options = []; this.children = [] }
    querySelectorAll(selector) {
      const found = []
      const visit = node => node.children.forEach(child => {
        if (child.tagName === selector.toUpperCase()) found.push(child)
        visit(child)
      })
      visit(this)
      return found
    }
    getAttribute() { return 'false' }
    async fire(event) { await this.listeners[event]?.() }
  }
  class Option {
    constructor(text, value) { this.text = text; this.value = value }
  }
  const elements = new Map()
  const element = id => {
    if (!elements.has(id)) elements.set(id, new Element())
    return elements.get(id)
  }
  const tab = new Element()
  api.getSavedController ||= async () => null
  const describe = (key, params) => params ? `${key} ${JSON.stringify(params)}` : key
  const window = {
    control4: api,
    confirm,
    I18n: {
      t: describe,
      setText: (target, key, params) => { target.textContent = key ? describe(key, params) : '' },
      setPlainText: (target, text) => { target.textContent = text }
    }
  }
  const document = {
    getElementById: element,
    querySelector: () => tab,
    createElement: tag => new Element(tag),
    addEventListener() {}
  }
  const context = vm.createContext({ window, document, Option })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/tabs/control4.js'), 'utf8'), context)
  window.initControl4()
  return { element: id => element(`control4-${id}`), tab }
}

const plain = value => JSON.parse(JSON.stringify(value))
const settle = () => new Promise(resolve => setImmediate(resolve))
const session = {
  host: '192.168.1.20', port: 5020, version: '2.9.0.528365-res',
  rooms: [{ id: 22, name: '1F Room 1.2' }],
  buttons: [
    { id: 102, name: 'Friday Night', screen: 'Scenes', room: null },
    { id: 112, name: 'All Off', screen: 'Scenes', room: null },
    { id: 21202, name: 'Projector On', screen: 'Projector', room: 'Room 1.1' }
  ]
}
const room22 = {
  id: 22, name: '1F Room 1.2',
  video: [{ id: 40, name: 'Apple TV' }],
  audio: [{ id: 95, name: 'Wireless Mic' }],
  status: { on: false, videoId: null, audioId: null, volume: 100, muted: false }
}

test('Control4 connects to the entered address and lists custom buttons by screen', async () => {
  const calls = []
  const api = {
    getEnabled: async () => false,
    setEnabled: async enabled => { calls.push(['enabled', enabled]); return enabled },
    connect: async address => { calls.push(['connect', address]); return session },
    pressButton: async id => calls.push(['press', id]),
    disconnect: async () => calls.push(['disconnect'])
  }
  const { element, tab } = setup(api)
  await settle()
  assert.equal(tab.hidden, true)
  element('enabled').checked = true
  await element('enabled').fire('change')
  assert.equal(tab.hidden, false)
  element('host').value = ' 192.168.1.20 '
  element('port').value = '5020'
  await element('connect').fire('click')
  assert.deepEqual(plain(calls[1]), ['connect', { host: '192.168.1.20', port: 5020 }])
  assert.equal(element('controls').hidden, false)
  assert.equal(element('login').hidden, true)
  assert.match(element('connection').textContent, /2\.9\.0/)
  const [scenes, scenesRow, projector, projectorRow] = element('buttons').children
  assert.equal(scenes.textContent, 'Scenes')
  assert.deepEqual(scenesRow.children.map(button => button.textContent), ['Friday Night', 'All Off'])
  assert.equal(projector.textContent, 'control4.roomScreen {"room":"Room 1.1","screen":"Projector"}')
  assert.equal(projectorRow.children.length, 1)
  await scenesRow.children[1].listeners.click()
  assert.deepEqual(calls.at(-1), ['press', 112])
  element('enabled').checked = false
  await element('enabled').fire('change')
  assert.equal(tab.hidden, true)
  assert.equal(element('controls').hidden, true)
  assert.equal(element('buttons').children.length, 0)
})

test('Control4 only presses a custom button after confirmation', async () => {
  const pressed = []
  const api = {
    getEnabled: async () => true,
    connect: async () => session,
    pressButton: async id => pressed.push(id)
  }
  const { element } = setup(api, { confirm: () => false })
  await settle()
  await element('connect').fire('click')
  await element('buttons').children[1].children[0].listeners.click()
  assert.deepEqual(pressed, [])
})

test('Control4 shows room status and switches the selected source', async () => {
  const calls = []
  const api = {
    getEnabled: async () => true,
    connect: async () => session,
    getRoom: async id => { calls.push(['room', id]); return structuredClone(room22) },
    selectSource: async options => {
      calls.push(['select', options])
      return { on: true, videoId: null, audioId: 95, volume: 60, muted: false }
    }
  }
  const { element } = setup(api)
  await settle()
  await element('connect').fire('click')
  assert.equal(element('watch').disabled, true)
  element('room').value = '22'
  await element('room').fire('change')
  await settle()
  assert.equal(element('room-status').textContent, 'control4.roomOff')
  assert.deepEqual(element('audio').options.map(option => option.value), ['', '95'])
  element('audio').value = '95'
  await element('audio').fire('change')
  assert.equal(element('listen').disabled, false)
  await element('listen').fire('click')
  assert.deepEqual(plain(calls.at(-1)), ['select', { roomId: 22, kind: 'audio', sourceId: 95 }])
  assert.equal(element('room-status').textContent,
    'control4.roomOn {"video":"control4.none","audio":"Wireless Mic","volume":"60"}')
})

test('Control4 reports connection failures and stays on the address form', async () => {
  const api = {
    getEnabled: async () => true,
    connect: async () => { throw new Error('connect ECONNREFUSED 192.168.1.20:5020') }
  }
  const { element } = setup(api)
  await settle()
  await element('connect').fire('click')
  assert.equal(element('login').hidden, false)
  assert.match(element('status').textContent, /control4.failed .*ECONNREFUSED/)
  assert.equal(element('connect').disabled, false)
})

test('Control4 prefills the last controller address when enabled', async () => {
  const api = {
    getEnabled: async () => true,
    getSavedController: async () => ({ host: '10.0.0.5', port: 5021 })
  }
  const { element } = setup(api)
  await settle()
  assert.equal(element('host').value, '10.0.0.5')
  assert.equal(element('port').value, '5021')
})

test('Control4 room power and volume controls follow the room status', async () => {
  const calls = []
  const on = { on: true, videoId: null, audioId: 95, volume: 40, muted: false, discreteVolume: true, discreteMute: true }
  const api = {
    getEnabled: async () => true,
    connect: async () => session,
    getRoom: async () => ({ ...structuredClone(room22), status: { ...on } }),
    setMuted: async options => { calls.push(['mute', options.muted]); return { ...on, muted: options.muted } },
    setVolume: async options => { calls.push(['volume', options.level]); return { ...on, volume: options.level } },
    stepVolume: async options => { calls.push(['step', options.direction]); return { ...on, volume: 41 } },
    roomOff: async () => { calls.push(['off']); return { ...on, on: false, audioId: null } }
  }
  const { element } = setup(api)
  await settle()
  await element('connect').fire('click')
  assert.equal(element('off').disabled, true)
  element('room').value = '22'
  await element('room').fire('change')
  await settle()
  assert.equal(element('volume').value, '40')
  assert.equal(element('mute').textContent, 'control4.mute')
  await element('mute').fire('click')
  assert.equal(element('mute').textContent, 'control4.unmute')
  assert.match(element('room-status').textContent, /control4.muted/)
  element('volume').value = '25'
  await element('volume').fire('change')
  await element('volume-up').fire('click')
  assert.equal(element('volume').value, '41')
  await element('off').fire('click')
  assert.equal(element('room-status').textContent, 'control4.roomOff')
  for (const id of ['off', 'mute', 'volume-up', 'volume-down', 'volume']) assert.equal(element(id).disabled, true, id)
  assert.deepEqual(plain(calls), [['mute', true], ['volume', 25], ['step', 'up'], ['off']])
})
