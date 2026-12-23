const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function setup(api) {
  class Element {
    constructor() {
      this.value = ''
      this.checked = false
      this.disabled = false
      this.hidden = false
      this.textContent = ''
      this.options = []
      this.listeners = {}
      this.classList = { toggle() {}, add() {}, remove() {} }
    }
    addEventListener(event, listener) { this.listeners[event] = listener }
    add(option) { this.options.push(option) }
    replaceChildren() { this.options = [] }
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
  element('control4-remember').checked = true
  api.getSavedAccount ||= async () => null
  api.forgetAccount ||= async () => {}
  const window = {
    control4: api,
    I18n: {
      t: key => key,
      setText: (target, key, params) => { target.textContent = params ? `${key}: ${params.error}` : key }
    }
  }
  const document = {
    getElementById: element,
    querySelector: () => tab,
    addEventListener() {}
  }
  const context = vm.createContext({ window, document, Option })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/tabs/control4.js'), 'utf8'), context)
  window.initControl4()
  return { element: id => element(`control4-${id}`), tab }
}

test('Control4 enables explicitly, verifies the certificate and sends selected controls', async () => {
  const calls = []
  const api = {
    getEnabled: async () => false,
    setEnabled: async enabled => { calls.push(['enabled', enabled]); return enabled },
    inspectCertificate: async host => { calls.push(['inspect', host]); return { fingerprint: 'AA:BB' } },
    connect: async data => {
      calls.push(['connect', data])
      return { scenes: [{ id: 8, name: 'Friday Night' }], rooms: [{ id: 3, name: '1F room 1.2' }] }
    },
    getRoomSources: async id => { calls.push(['sources', id]); return { video: [{ id: 5, name: 'Camera' }], audio: [{ id: 6, name: 'Microphone' }] } },
    activateScene: async id => calls.push(['scene', id]),
    setRoomSources: async data => calls.push(['room', data]),
    disconnect: async () => calls.push(['disconnect'])
  }
  const { element, tab } = setup(api)
  await Promise.resolve()
  assert.equal(tab.hidden, true)
  element('enabled').checked = true
  await element('enabled').fire('change')
  assert.equal(tab.hidden, false)
  element('host').value = '192.168.1.20'
  await element('inspect').fire('click')
  assert.equal(element('fingerprint').textContent, 'AA:BB')
  assert.equal(element('connect').disabled, true)
  element('trust').checked = true
  await element('trust').fire('change')
  assert.equal(element('connect').disabled, false)
  element('username').value = 'user@example.com'
  element('password').value = 'secret'
  await element('connect').fire('click')
  assert.equal(element('password').value, '')
  assert.equal(element('controls').hidden, false)
  element('scene').value = '8'
  await element('scene').fire('change')
  await element('activate').fire('click')
  element('room').value = '3'
  await element('room').fire('change')
  element('video').value = '5'
  element('audio').value = '6'
  await element('apply').fire('click')
  assert.deepEqual(calls.map(call => call[0]), ['enabled', 'inspect', 'connect', 'scene', 'sources', 'room'])
  assert.deepEqual({ ...calls.at(-1)[1] }, { roomId: 3, videoId: 5, audioId: 6 })
  element('enabled').checked = false
  await element('enabled').fire('change')
  assert.equal(tab.hidden, true)
  assert.equal(element('controls').hidden, true)
})

test('Control4 clears trust on address change and clears the password on login failure', async () => {
  const api = {
    getEnabled: async () => true,
    inspectCertificate: async () => ({ fingerprint: 'AA:BB' }),
    connect: async () => { throw new Error('Sign-in failed') }
  }
  const { element } = setup(api)
  await Promise.resolve()
  element('host').value = '192.168.1.20'
  await element('inspect').fire('click')
  element('trust').checked = true
  await element('trust').fire('change')
  element('host').value = '192.168.1.21'
  await element('host').fire('input')
  assert.equal(element('connect').disabled, true)
  assert.equal(element('fingerprint').textContent, '')
  await element('inspect').fire('click')
  element('trust').checked = true
  await element('trust').fire('change')
  element('password').value = 'secret'
  await element('connect').fire('click')
  assert.equal(element('password').value, '')
  assert.match(element('status').textContent, /Sign-in failed/)
})

test('a failed attempt can be retried using the remembered account and then forgotten', async () => {
  let saved = null
  const calls = []
  const api = {
    getEnabled: async () => true,
    getSavedAccount: async () => saved,
    forgetAccount: async () => { saved = null },
    inspectCertificate: async () => ({ fingerprint: 'AA:BB' }),
    connect: async data => {
      calls.push(data)
      if (data.password) saved = { username: data.username }
      throw new Error('inventory failed')
    }
  }
  const { element } = setup(api)
  await Promise.resolve()
  element('host').value = '192.168.1.20'
  await element('inspect').fire('click')
  element('trust').checked = true
  await element('trust').fire('change')
  element('username').value = 'user@example.com'
  element('password').value = 'secret'
  await element('connect').fire('click')
  assert.equal(element('password').value, '')
  assert.match(element('status').textContent, /inventory failed/)
  await element('connect').fire('click')
  assert.equal(calls[1].password, '')
  assert.equal(calls[1].useSaved, true)
  const restarted = setup(api).element
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(restarted('username').value, 'user@example.com')
  await restarted('forget').fire('click')
  assert.equal(restarted('username').value, '')
  assert.equal(saved, null)
})
