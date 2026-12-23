const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const directory = path.join(__dirname, '../src/integrations/obsbot')
const markup = fs.readFileSync(path.join(directory, 'panel.html'), 'utf8')
const script = fs.readFileSync(path.join(directory, 'panel.js'), 'utf8')
const devices = [{ id: 'tiny', name: 'OBSBOT Tiny 2 Lite' }, { id: 'meet', name: 'OBSBOT Meet' }]
const zoom = { min: 100, max: 300, step: 10, value: 150 }
const meet = { name: devices[1].name, controls: { zoom }, views: [null, null, null] }
const tiny = {
  ...meet, name: devices[0].name, tracking: 0, asleep: false, presets: [1, 3],
  controls: { zoom, pan: {}, tilt: {}, autoFocus: { value: 1 }, focus: zoom }
}

function setup(api) {
  class Element {
    children = []
    listeners = {}
    dataset = {}
    classList = { add() {}, toggle() {} }
    get valueAsNumber() { return Number(this.value) }
    setAttribute(name, value) { this[name] = value }
    addEventListener(event, listener) { this.listeners[event] = listener }
    fire(event = 'click') { return this.listeners[event]({ preventDefault() {} }) }
    append(node) { this.children.push(node) }
    add(option) {
      if (!this.children.length) this.value = option.value
      this.append(option)
    }
    replaceChildren() { this.children = []; this.value = '' }
    querySelectorAll() { return this.children }
    showModal() { this.open = true }
    select() {}
    close() { this.open = false; this.fire('close') }
  }
  const nodes = new Map([...markup.matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, new Element()]))
  const get = id => nodes.get(`obsbot-${id}`)
  get('steps').value = '5'
  for (const [, move] of markup.matchAll(/data-move="(\w+)"/g)) {
    const arrow = new Element()
    arrow.dataset.move = move
    get('pad').append(arrow)
  }
  get('fields').querySelector = () => ['tracking', 'auto', 'focus', 'brightness', 'hdr'].some(id => !get(`${id}-group`).hidden)
  const document = new Element()
  document.getElementById = id => nodes.get(id)
  document.createElement = () => new Element()
  const tab = { active: true, getAttribute() { return String(this.active) } }
  const timers = new Set()
  const window = {
    confirm: () => true,
    setTimeout(callback) { timers.add(callback); return callback },
    clearTimeout: id => timers.delete(id),
    I18n: {
      t: key => key,
      setText(node, key, params) { node.textContent = params ? `${key} ${JSON.stringify(params)}` : key },
      setPlainText(node, text) { node.textContent = text },
      setAttribute(node, name, key) { node.setAttribute(name, key) }
    }
  }
  function Option(text, value) { this.text = text; this.value = value }
  vm.runInNewContext(script, { window, document, Option, console })
  const busy = []
  const panel = window.adminTabModules.OBSBOT.init({ api, tab, onBusy: value => busy.push(value) })
  panel.enable()
  function tick() {
    assert.equal(timers.size, 1)
    const [callback] = timers
    timers.delete(callback)
    return callback()
  }
  return { get, panel, timers, tick, document, tab, busy }
}

test('OBSBOT requires an explicit scan and selection and hides unavailable controls on a fixed camera', async () => {
  const calls = []
  const { get, timers, document } = setup({
    listCameras() { calls.push('find'); return calls.length === 1 ? [] : devices },
    connect(id) { calls.push(id); return meet },
    setZoom(value) { calls.push(value); return { ...meet, controls: { zoom: { ...zoom, value } } } },
    disconnect() { calls.push('disconnect') }
  })
  document.fire('admin-tab-change')
  assert.deepEqual(calls, [])
  await get('find').fire()
  assert.equal(get('picker').hidden, true)
  assert.equal(get('status').textContent, 'obsbot.none')
  await get('find').fire()
  assert.equal(get('camera').children.length, 2)
  get('camera').value = 'meet'
  await get('connect').fire()
  assert.deepEqual(calls, ['find', 'find', 'meet'])
  for (const id of ['motion', 'power', 'onboard', 'settings']) assert.equal(get(id).hidden, true)
  assert.equal(get('zoom-value').textContent, '25%')
  await get('in').fire()
  assert.equal(calls.at(-1), 160)
  get('zoom').value = '230'
  get('zoom').fire('input')
  assert.equal(calls.at(-1), 160)
  await get('zoom').fire('change')
  assert.equal(calls.at(-1), 230)
  await get('disconnect').fire()
  assert.equal(get('camera').children.length, 0)
  assert.equal(get('controls').hidden, true)
  assert.equal(timers.size, 0)
})

test('Tiny 2 Lite keeps camera presets separate from named views and locks manual controls while tracking or asleep', async () => {
  const calls = []
  const { get, timers } = setup({
    listCameras: () => devices,
    connect: () => tiny,
    move(options) { calls.push(structuredClone(options)); return tiny },
    recallPreset(slot) { calls.push(['preset', slot]); return tiny },
    saveView(options) { calls.push(structuredClone(options)); return { ...tiny, views: [options.name, null, null] } },
    recallView(slot) { calls.push(['view', slot]); return tiny },
    setTracking: tracking => ({ ...tiny, tracking }),
    setSleep: asleep => ({ ...tiny, asleep })
  })
  await get('find').fire()
  await get('connect').fire()
  assert.equal(get('focus-group').hidden, true)
  const presets = get('slots').children
  assert.deepEqual(presets.map(button => button.disabled), [false, true, false])
  await get('pad').children.find(arrow => arrow.dataset.move === 'left').fire()
  await presets[2].fire()
  const [view, save] = get('views').children
  assert.equal(view.disabled, true)
  save.fire()
  assert.equal(timers.size, 0)
  get('view-name').value = 'Pulpit'
  await get('save-form').fire('submit')
  assert.equal(view.textContent, '1. Pulpit')
  await view.fire()
  assert.deepEqual(calls, [{ direction: 'left', steps: 5 }, ['preset', 3], { slot: 1, name: 'Pulpit' }, ['view', 1]])
  get('tracking').value = '2'
  await get('tracking').fire('change')
  assert.ok(get('motion').disabled && save.disabled && presets[0].disabled)
  await get('power').fire()
  assert.equal(get('layout').hidden, true)
  assert.equal(get('power').textContent, 'obsbot.wake')
  await get('power').fire()
  assert.equal(get('layout').hidden, false)
})

test('a late refresh cannot replace a newer command, poll a hidden tab or reopen a disabled panel', async () => {
  let read = Promise.withResolvers()
  const { get, panel, tick, timers, tab, document } = setup({
    connect: () => tiny,
    refresh: () => read.promise,
    setZoom: value => ({ ...tiny, controls: { ...tiny.controls, zoom: { ...zoom, value } } })
  })
  await get('connect').fire()
  const pending = tick()
  await get('in').fire()
  read.resolve(tiny)
  await pending
  assert.equal(get('zoom').valueAsNumber, 160)
  tab.active = false
  document.fire('admin-tab-change')
  assert.equal(timers.size, 0)
  tab.active = true
  document.fire('admin-tab-change')
  read = Promise.withResolvers()
  const last = tick()
  panel.disable()
  panel.enable()
  read.resolve(tiny)
  await last
  assert.equal(get('controls').hidden, true)
  assert.equal(timers.size, 0)
})

test('disabling during discovery discards results; connection loss restores the search and the Settings switch', async () => {
  const scan = Promise.withResolvers()
  const { get, panel, busy, tick, timers } = setup({
    listCameras: () => scan.promise,
    connect: () => tiny,
    async refresh() { throw new Error('USB disconnected') },
    getState: async () => ({ connected: false })
  })
  const pending = get('find').fire()
  panel.disable()
  panel.enable()
  scan.resolve(devices)
  await pending
  assert.equal(get('camera').children.length, 0)
  await get('find').fire()
  await get('connect').fire()
  await tick()
  assert.equal(get('setup').hidden, false)
  assert.equal(get('setup').disabled, false)
  assert.match(get('status').textContent, /USB disconnected/)
  assert.equal(busy.at(-1), false)
  assert.equal(timers.size, 0)
})
