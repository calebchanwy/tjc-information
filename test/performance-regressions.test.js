const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const presentation = require('../src/presentation')
const { createSettingsSaveQueue } = require('../src/settings-save-queue')

test('owned save snapshots avoid copying while public saves remain isolated', async () => {
  const written = []
  let clones = 0
  const window = {
    createSettingsSaveQueue,
    electronAPI: { loadSettings: () => ({ ok: true, controls: {} }),
      saveSettings: async snapshot => { written.push(snapshot); return { ok: true } } }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/control-settings.js'), 'utf8'), {
    window, console,
    structuredClone: value => { clones++; return structuredClone(value) }
  })
  const owned = { drafts: { welcome: { welcomeLayout: 'centered' } } }
  await window.controlSettings.saveSnapshot(owned)
  assert.equal(written[0], owned)
  assert.equal(clones, 0)
  const ordinary = { drafts: { welcome: { welcomeLayout: 'side' } } }
  const saving = window.controlSettings.save(ordinary)
  ordinary.drafts.welcome.welcomeLayout = 'centered'
  await saving
  assert.equal(written[1].drafts.welcome.welcomeLayout, 'side')
  assert.equal(clones, 1)
})

test('resize and font bursts fit existing preview content once without rebuilding it', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const frames = []
  const fitted = []
  const warning = {}
  const context = vm.createContext({
    requestAnimationFrame: callback => { frames.push(callback); return frames.length },
    presentation: { fit: canvas => { fitted.push(canvas); return false } },
    get: () => warning,
    i18n: { setText: (node, value) => { node.text = value } }
  })
  const start = source.indexOf('  function createPreviewRefitter(')
  vm.runInContext(source.slice(start, source.indexOf('  function scheduleDraftStatus()', start)), context)
  let visible = true
  const frame = { getClientRects: () => visible ? [{}] : [] }
  const canvas = { children: [{}] }
  const refit = context.createPreviewRefitter(frame, canvas, 'layout-warning')
  refit()
  refit()
  assert.equal(frames.length, 1)
  frames.shift()()
  assert.deepEqual(fitted, [canvas])
  assert.equal(warning.text, 'preview.overflow')
  visible = false
  refit()
  frames.shift()()
  assert.equal(fitted.length, 1)
  visible = true
  canvas.children = []
  refit()
  frames.shift()()
  assert.equal(fitted.length, 1)
  canvas.children = [{}]
  refit()
  frames.shift()()
  assert.equal(fitted.length, 2)
})

test('drag reordering reuses final bounds and never queries or moves individual cards', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  let boundsReads = 0
  let animations = 0
  const cards = Array.from({ length: 20 }, (_, index) => ({
    dataset: { slide: `custom-${index + 1}` },
    style: { order: index },
    getBoundingClientRect() {
      boundsReads++
      return { left: 0, top: this.style.order * 40, width: 200, height: 40 }
    },
    animate() { animations++; return { cancel() {} } }
  }))
  const blank = { style: {} }
  const list = { scrollTop: 0, querySelectorAll: () => cards }
  const output = {
    querySelectorAll: () => cards,
    querySelector: selector => {
      if (selector === '.output-slide-list') return list
      assert.equal(selector, '.output-slide-blank')
      return blank
    }
  }
  const context = vm.createContext({
    get: () => output,
    window: { matchMedia: () => ({ matches: false }) },
    outputAnimations: new Map(),
    pendingOutputOrder: cards.map(card => card.dataset.slide).reverse(),
    draggedOutputSlide: 'custom-1',
    outputDragBounds: new Map(), outputDragScroll: 0
  })
  const start = source.indexOf('  function previewOutputOrder()')
  vm.runInContext(source.slice(start, source.indexOf('  function outputDragTarget(', start)), context)
  context.previewOutputOrder()
  assert.equal(boundsReads, cards.length * 2)
  assert.equal(animations, cards.length - 1)
  assert.equal(blank.style.order, cards.length)
  assert.equal(cards[0].style.order, cards.length - 1)
})

test('indexed schedule skips consecutive weekly overrides and detects in-place edits', () => {
  const start = new Date(2026, 0, 3, 9)
  const schedule = [{ name: 'Weekly', day: 6, start: '10:00' }]
  for (let week = 0; week < 100; week++) {
    const date = new Date(2026, 0, 3 + week * 7)
    schedule.push({ name: 'Replacement', date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`, start: '08:00' })
  }
  const next = presentation.nextService(schedule, start)
  assert.equal(next.name, 'Replacement')
  assert.equal(next.start.getDate(), 10)
  schedule.splice(1, 1)
  assert.equal(presentation.nextService(schedule, start).name, 'Weekly')
  schedule[0].start = '07:00'
  assert.equal(presentation.nextService(schedule, start).name, 'Replacement')
  const before = structuredClone(schedule)
  presentation.nextService(schedule, start)
  assert.deepEqual(schedule, before)
})

test('schedule override jumps retain local weekly time across daylight-saving boundaries', () => {
  for (const month of [2, 9]) {
    const day = month === 2 ? 22 : 18
    const first = new Date(2026, month, day, 9)
    const schedule = [{ name: 'Weekly', day: first.getDay(), start: '10:30' }]
    for (let week = 0; week < 4; week++) {
      const date = new Date(2026, month, day + week * 7)
      schedule.push({ name: 'Past replacement', start: '08:00',
        date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` })
    }
    const now = new Date(2026, month, day + 21, 9)
    const result = presentation.nextService(schedule, now)
    assert.equal(result.name, 'Weekly')
    assert.equal(result.start.getTime(), new Date(2026, month, day + 28, 10, 30).getTime())
    assert.equal(result.start.getHours(), 10)
    assert.equal(result.start.getMinutes(), 30)
  }
})

test('projector font and resize events share one fit and retain resize priority', async () => {
  const frames = []
  const events = {}
  const fontEvents = {}
  let fits = 0
  let renders = 0
  let sizes = 0
  let fontsReady
  const slide = { parentElement: { style: {} } }
  const window = {
    innerWidth: 1280, innerHeight: 720,
    addEventListener: (name, callback) => { events[name] = callback },
    electronAPI: { onVerse() {} },
    Presentation: {
      fit: node => { assert.equal(node, slide); fits++ },
      render: () => { renders++ },
      projectorFrameSize: (width, height) => { sizes++; return { width, height } }
    }
  }
  const document = {
    getElementById: () => slide,
    fonts: { ready: new Promise(resolve => { fontsReady = resolve }),
      addEventListener: (name, callback) => { fontEvents[name] = callback } }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/projector.js'), 'utf8'), {
    window, document, console, setInterval() {},
    fetch: () => new Promise(() => {}),
    requestAnimationFrame: callback => { frames.push(callback); return frames.length }
  })
  fontEvents.loadingdone()
  events.resize()
  events.resize()
  fontsReady()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(frames.length, 1)
  frames.shift()()
  assert.equal(fits, 1)
  assert.equal(sizes, 1)
  assert.equal(renders, 0)
  assert.equal(slide.parentElement.style.width, '1280px')
  fontEvents.loadingdone()
  frames.shift()()
  assert.equal(fits, 2)
  assert.equal(sizes, 1)
})
