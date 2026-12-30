const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createPanelRefresh } = require('../src/integrations/panel-refresh.mjs')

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
    style = {}
    classList = { add() {}, toggle() {} }
    get valueAsNumber() { return Number(this.value) }
    setAttribute(name, value) { this[name] = value }
    addEventListener(event, listener) { (this.listeners[event] ??= []).push(listener) }
    fire(event = 'click', details = {}) {
      return this.listeners[event]?.map(listener => listener({ preventDefault() {}, ...details })).at(-1)
    }
    focus() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 160, height: 160 } }
    setPointerCapture(id) { this.pointer = id }
    hasPointerCapture(id) { return this.pointer === id }
    releasePointerCapture() { this.pointer = undefined }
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
    addEventListener: (event, listener) => document.addEventListener(`window-${event}`, listener),
    document,
    confirm: () => true,
    setTimeout(callback, delay) {
      const timer = { callback, delay }
      timers.add(timer)
      return timer
    },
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
  const panel = window.adminTabModules.OBSBOT.init({
    api, tab, onBusy: value => busy.push(value), createPanelRefresh: options => createPanelRefresh(options, window)
  })
  panel.enable()
  function tick(delay = 1200) {
    assert.equal(timers.size, 1)
    const [timer] = timers
    assert.equal(timer.delay, delay)
    timers.delete(timer)
    return timer.callback()
  }
  return { get, panel, timers, tick, document, tab, busy }
}

test('OBSBOT requires an explicit scan and selection and hides unavailable controls on a fixed camera', async () => {
  assert.ok(markup.indexOf('id="obsbot-status"') < markup.indexOf('id="obsbot-workspace"'))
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
  for (const id of ['motion', 'mounting', 'power', 'settings']) assert.equal(get(id).hidden, true)
  assert.equal(get('joystick').disabled, true)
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

test('Tiny 2 Lite shows only named saved views and locks manual controls while tracking or asleep', async () => {
  const calls = []
  const { get, timers } = setup({
    listCameras: () => devices,
    connect: () => tiny,
    move(options) { calls.push(structuredClone(options)); return tiny },
    saveView(options) { calls.push(structuredClone(options)); return { ...tiny, views: [options.name, null, null] } },
    recallView(slot) { calls.push(['view', slot]); return tiny },
    setTracking: tracking => ({ ...tiny, tracking }),
    setSleep: asleep => ({ ...tiny, asleep })
  })
  await get('find').fire()
  await get('connect').fire()
  assert.equal(get('focus-group').hidden, true)
  assert.equal(get('mounting').hidden, false)
  assert.ok(markup.indexOf('id="obsbot-adjust-title"') < markup.indexOf('id="obsbot-steps"'))
  assert.ok(markup.indexOf('id="obsbot-zoom-group"') < markup.indexOf('id="obsbot-mounting"'))
  assert.equal(get('slots'), undefined)
  assert.equal(get('onboard'), undefined)
  await get('pad').children.find(arrow => arrow.dataset.move === 'left').fire()
  const [view, save] = get('views').children
  assert.equal(view.disabled, true)
  save.fire()
  assert.equal(timers.size, 0)
  get('view-name').value = 'Pulpit'
  await get('save-form').fire('submit')
  assert.equal(view.textContent, '1. Pulpit')
  await view.fire()
  assert.deepEqual(calls, [{ direction: 'left', steps: 5 }, { slot: 1, name: 'Pulpit' }, ['view', 1]])
  get('tracking').value = '2'
  await get('tracking').fire('change')
  assert.ok(get('motion').disabled && save.disabled && view.disabled)
  assert.equal(get('joystick').disabled, true)
  await get('power').fire()
  assert.equal(get('layout').hidden, true)
  assert.equal(get('power').textContent, 'obsbot.wake')
  await get('power').fire()
  assert.equal(get('layout').hidden, false)
})

test('a camera opened by an automation shows its controls and resumes updates only while enabled', () => {
  const { get, panel, timers } = setup({})
  panel.connected(tiny)
  assert.equal(get('setup').hidden, true)
  assert.equal(get('name').textContent, tiny.name)
  assert.deepEqual([...timers].map(timer => timer.delay), [8000])
  panel.disable()
  panel.connected(tiny)
  assert.equal(get('controls').hidden, true)
  assert.equal(timers.size, 0)
})

test('saved views can be named, replaced and cleared without showing camera presets', async () => {
  const calls = []
  let state = { ...tiny, views: ['Pulpit', null, null] }
  const { get } = setup({
    connect: () => state,
    saveView(options) {
      calls.push(structuredClone(options))
      state = { ...state, views: state.views.map((name, index) => index === options.slot - 1 ? options.name.trim() : name) }
      return state
    }
  })
  await get('connect').fire()
  const [view, save, empty, emptySave] = get('views').children
  assert.equal(view.textContent, '1. Pulpit')
  assert.equal(empty.disabled, true)
  assert.equal(emptySave.disabled, false)
  save.fire()
  assert.equal(get('view-name').value, 'Pulpit')
  assert.equal(get('name-label').textContent, 'obsbot.viewName')
  assert.equal(get('save-help').textContent, 'obsbot.saveHelp')
  get('view-name').value = 'Altar'
  get('cancel').fire()
  assert.deepEqual(calls, [])
  save.fire()
  get('view-name').value = 'Altar'
  await get('save-form').fire('submit')
  assert.equal(view.textContent, '1. Altar')
  assert.deepEqual(calls, [{ slot: 1, name: 'Altar' }])
  save.fire()
  get('view-name').value = ''
  await get('save-form').fire('submit')
  assert.match(view.textContent, /^obsbot.view /)
  assert.equal(view.disabled, false)
})

test('failed view replacement reports the error without displaying an unsaved name', async () => {
  const { get } = setup({
    connect: () => ({ ...tiny, views: ['Pulpit', null, null] }),
    saveView() { throw new Error('Unable to save settings') },
    getState: async () => ({ connected: true })
  })
  await get('connect').fire()
  get('views').children[1].fire()
  get('view-name').value = 'Choir'
  await get('save-form').fire('submit')
  assert.match(get('status').textContent, /Unable to save settings/)
  assert.equal(get('views').children[0].textContent, '1. Pulpit')
})

test('joystick repeats proportional diagonal moves without queuing and stops on release, including an in-flight move', async () => {
  const calls = []
  let pending
  const { get, tick, timers } = setup({
    connect: () => tiny,
    moveVector(vector) { calls.push(structuredClone(vector)); return pending?.promise ?? tiny }
  })
  await get('connect').fire()
  const stick = get('joystick')
  await stick.fire('pointerdown', { button: 0, pointerId: 1, clientX: 110, clientY: 40 })
  assert.equal(calls.length, 1)
  assert.ok(calls[0].x > 0 && calls[0].y > calls[0].x)
  assert.ok(Math.hypot(calls[0].x, calls[0].y) < 1)
  assert.equal(get('controls').disabled, false)
  stick.fire('pointermove', { pointerId: 1, clientX: 300, clientY: 80 })
  pending = Promise.withResolvers()
  const moving = tick(100)
  assert.deepEqual(calls[1], { x: 1, y: 0 })
  stick.fire('pointermove', { pointerId: 1, clientX: 80, clientY: 0 })
  assert.equal(calls.length, 2)
  stick.fire('pointerup', { pointerId: 1 })
  assert.equal(get('stick').style.transform, '')
  assert.equal(stick.pointer, undefined)
  pending.resolve(tiny)
  await moving
  assert.equal(calls.length, 2)
  assert.deepEqual([...timers].map(timer => timer.delay), [1200])
})

test('a speed-driven camera is told to stop when the stick is centred or released', async () => {
  const calls = []
  const state = { ...tiny, speed: true }
  const { get, tick } = setup({
    connect: () => state,
    moveVector(vector) { calls.push(structuredClone(vector)); return state }
  })
  await get('connect').fire()
  const stick = get('joystick')
  await stick.fire('keydown', { key: 'ArrowRight' })
  stick.fire('keyup', { key: 'ArrowRight' })
  assert.deepEqual(calls, [{ x: 1, y: 0 }, { x: 0, y: 0 }])
  await stick.fire('pointerdown', { button: 0, pointerId: 1, clientX: 300, clientY: 80 })
  stick.fire('pointermove', { pointerId: 1, clientX: 82, clientY: 82 })
  await tick(100)
  assert.equal(Math.hypot(calls.at(-1).x, calls.at(-1).y), 0)
  stick.fire('pointerup', { pointerId: 1 })
  assert.equal(calls.length, 4)
})

test('joystick has a dead zone, keyboard diagonal control and stops on cancellation or leaving the panel', async () => {
  const calls = []
  const { get, tick, tab, document, panel } = setup({
    connect: () => tiny,
    moveVector(vector) { calls.push(structuredClone(vector)); return tiny }
  })
  await get('connect').fire()
  const stick = get('joystick')
  await stick.fire('pointerdown', { button: 0, pointerId: 1, clientX: 82, clientY: 82 })
  await tick(100)
  assert.equal(calls.length, 0)
  stick.fire('pointercancel', { pointerId: 1 })
  await stick.fire('keydown', { key: 'ArrowRight' })
  stick.fire('keydown', { key: 'ArrowUp' })
  await tick(100)
  assert.ok(Math.abs(calls.at(-1).x - Math.SQRT1_2) < 1e-10)
  assert.ok(Math.abs(calls.at(-1).y - Math.SQRT1_2) < 1e-10)
  stick.fire('keyup', { key: 'ArrowRight' })
  await tick(100)
  assert.deepEqual(calls.at(-1), { x: 0, y: 1 })
  stick.fire('keyup', { key: 'ArrowUp' })
  for (const stop of [
    () => stick.fire('blur'),
    () => document.fire('window-blur'),
    () => { document.hidden = true; document.fire('visibilitychange') },
    () => { tab.active = false; document.fire('admin-tab-change') },
    () => panel.disable()
  ]) {
    document.hidden = false
    tab.active = true
    await stick.fire('keydown', { key: 'ArrowLeft' })
    stop()
    assert.equal(get('stick').style.transform, '')
  }
})

test('disconnect interrupts the joystick and waits for its single in-flight bounded move', async () => {
  const pending = Promise.withResolvers()
  const calls = []
  const { get, timers } = setup({
    connect: () => tiny,
    moveVector() { calls.push('move'); return pending.promise },
    disconnect() { calls.push('disconnect') }
  })
  await get('connect').fire()
  const moving = get('joystick').fire('keydown', { key: 'ArrowRight' })
  const disconnecting = get('disconnect').fire()
  assert.equal(get('stick').style.transform, '')
  assert.deepEqual(calls, ['move'])
  pending.resolve(tiny)
  await Promise.all([moving, disconnecting])
  assert.deepEqual(calls, ['move', 'disconnect'])
  assert.equal(get('controls').hidden, true)
  assert.equal(timers.size, 0)
})

test('joystick stops on command errors and mounting changes are rendered from camera state', async () => {
  const { get, timers } = setup({
    connect: () => tiny,
    setUpsideDown: upsideDown => ({ ...tiny, upsideDown }),
    async moveVector() { throw new Error('Motor failed') },
    getState: async () => ({ connected: true })
  })
  await get('connect').fire()
  get('upside-down').checked = true
  await get('upside-down').fire('change')
  assert.equal(get('upside-down').checked, true)
  await get('joystick').fire('keydown', { key: 'ArrowLeft' })
  assert.match(get('status').textContent, /Motor failed/)
  assert.equal(get('stick').style.transform, '')
  assert.deepEqual([...timers].map(timer => timer.delay), [1200])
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
  assert.equal([...timers][0].delay, 1200)
  tab.active = false
  document.fire('admin-tab-change')
  assert.equal(timers.size, 0)
  tab.active = true
  document.fire('admin-tab-change')
  read = Promise.withResolvers()
  const last = tick(0)
  panel.disable()
  panel.enable()
  read.resolve(tiny)
  await last
  assert.equal(get('controls').hidden, true)
  assert.equal(timers.size, 0)
})

test('a camera read spanning a tab switch is discarded and refreshed on return', async () => {
  const first = Promise.withResolvers()
  let reads = 0
  const { get, tick, tab, document } = setup({
    connect: () => tiny,
    refresh: () => ++reads === 1 ? first.promise : { ...tiny, tracking: 2 }
  })
  await get('connect').fire()
  const pending = tick()
  tab.active = false
  document.fire('admin-tab-change')
  tab.active = true
  document.fire('admin-tab-change')
  first.resolve({ ...tiny, asleep: true })
  await pending
  assert.equal(get('layout').hidden, false)
  await tick(0)
  assert.equal(get('tracking').value, '2')
  document.hidden = true
  await tick(8000)
  assert.equal(reads, 2)
})

test('hiding the document pauses reads without forgetting an explicit camera connection', async () => {
  const camera = Promise.withResolvers()
  const { get, tick, timers, document } = setup({
    connect: () => camera.promise, refresh: () => ({ ...tiny, asleep: true })
  })
  const connecting = get('connect').fire()
  document.hidden = true
  document.fire('visibilitychange')
  camera.resolve(tiny)
  await connecting
  assert.equal(get('controls').hidden, false)
  assert.equal(timers.size, 0)
  document.hidden = false
  document.fire('visibilitychange')
  await tick(0)
  assert.equal(get('layout').hidden, true)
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
