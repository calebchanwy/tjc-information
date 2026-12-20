const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function harness() {
  const elements = new Map()
  const commands = []
  const previews = []
  const timers = new Map()
  let timerId = 0
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '', disabled: false, attributes: {}, listeners: {},
      addEventListener(event, callback) { this.listeners[event] = callback },
      setAttribute(key, value) { this.attributes[key] = value },
      removeAttribute(key) { delete this.attributes[key] }
    })
    return elements.get(id)
  }

  const context = vm.createContext({
    get, pendingOutput: null, liveSlide: { embedWebsite: true },
    googleSlideNumberTimer: null,
    setTimeout: callback => { timers.set(++timerId, callback); return timerId },
    clearTimeout: id => timers.delete(id),
    googleSlidesSteps: Promise.resolve(), previewRetryAt: 0, previewNavigationPolls: 0,
    previewNavigationRevision: 0,
    googleSlidesDeck: slide => slide?.embedWebsite,
    i18n: { setText: (node, key, params) => { node.text = key; node.params = params } },
    t: key => key,
    window: { electronAPI: { stepGoogleSlides: async command => {
      commands.push(command)
      return { ok: true }
    } } },
    scheduleGoogleSlidesPreview: (delay, force) => previews.push({ delay, force })
  })
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const start = source.indexOf('  function updateGoogleSlidesButtons()')
  vm.runInContext(source.slice(start, source.indexOf('  try {\n    if (!profile.ok)', start)), context)
  return { context, get, commands, previews, timers,
    flushTimers: () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(callback => callback()) } }
}

test('Google Slides number applies after typing pauses without sending partial or stale numbers', async () => {
  const h = harness()
  const input = h.get('google-slides-number')
  input.value = '1'
  input.listeners.input()
  input.value = '12'
  input.listeners.input()
  assert.equal(h.timers.size, 1)
  assert.deepEqual(h.commands, [])
  h.flushTimers()
  await h.context.googleSlidesSteps
  assert.deepEqual(h.commands, [12])
  input.value = '3'
  input.listeners.input()
  input.listeners.keydown({ key: 'Enter', preventDefault() {} })
  assert.equal(h.timers.size, 0)
  await h.context.googleSlidesSteps
  assert.deepEqual(h.commands, [12, 3])
  input.value = '5'
  input.listeners.input()
  h.get('google-slides-next').listeners.click()
  assert.equal(h.timers.size, 0)
  await h.context.googleSlidesSteps
  assert.deepEqual(h.commands, [12, 3, 'next'])
  input.value = '4'
  input.listeners.input()
  h.context.liveSlide = { embedWebsite: true }
  h.flushTimers()
  await h.context.googleSlidesSteps
  assert.deepEqual(h.commands, [12, 3, 'next'])
  input.value = '0'
  input.listeners.input()
  h.flushTimers()
  await h.context.googleSlidesSteps
  assert.equal(h.get('google-slides-status').text, 'google.invalidSlide')
  assert.deepEqual(h.commands, [12, 3, 'next'])
})

test('Google Slides uses the same compact navigation design as PDF', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/service.html'), 'utf8')
  const styles = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(html, /class="pdf-navigation google-slides-navigation"/)
  assert.match(html, /class="pdf-page-picker google-slide-picker"/)
  assert.doesNotMatch(styles, /\.google-slide-picker\s*\{[^}]*flex: 1\.5/)
})

test('Google Slides navigation queues previous, jump and next in order, including Enter', async () => {
  const h = harness()
  h.get('google-slides-previous').listeners.click()
  h.get('google-slides-number').value = '12'
  let prevented = false
  h.get('google-slides-number').listeners.keydown({ key: 'Enter', preventDefault() { prevented = true } })
  h.get('google-slides-next').listeners.click()
  await h.context.googleSlidesSteps
  assert.equal(prevented, true)
  assert.deepEqual(h.commands, ['previous', 12, 'next'])
  assert.deepEqual(h.previews, [
    { delay: 80, force: true }, { delay: 80, force: true }, { delay: 80, force: true }
  ])
})

test('Google Slides Go validates input and disables controls when unavailable', async () => {
  const h = harness()
  for (const value of ['', '0', '-1', '1.5', 'bad', '9007199254740992']) {
    h.get('google-slides-number').value = value
    h.get('google-slides-go').listeners.click()
    assert.equal(h.get('google-slides-status').text, 'google.invalidSlide')
    assert.equal(h.get('google-slides-number').attributes['aria-invalid'], 'true')
  }
  assert.deepEqual(h.commands, [])
  h.get('google-slides-number').value = '3'
  h.get('google-slides-go').listeners.click()
  await h.context.googleSlidesSteps
  assert.deepEqual(h.commands, [3])
  assert.equal(h.get('google-slides-number').attributes['aria-invalid'], undefined)
  for (const state of [{ pendingOutput: {} }, { pendingOutput: null, liveSlide: null }]) {
    Object.assign(h.context, state)
    h.context.updateGoogleSlidesButtons()
    for (const id of ['previous', 'next', 'number', 'go']) assert.equal(h.get(`google-slides-${id}`).disabled, true)
  }
})

test('queued Google Slides jumps do not reach a different live deck and errors remain visible', async () => {
  const h = harness()
  h.get('google-slides-number').value = '3'
  h.get('google-slides-go').listeners.click()
  h.context.liveSlide = { embedWebsite: true }
  await h.context.googleSlidesSteps
  assert.deepEqual(h.commands, [])
  h.context.window.electronAPI.stepGoogleSlides = async () => ({ ok: false, error: 'Player not ready' })
  h.get('google-slides-go').listeners.click()
  await h.context.googleSlidesSteps
  assert.equal(h.get('google-slides-status').text, 'google.navigateFailed')
  assert.equal(h.get('google-slides-status').params.error, 'Player not ready')
})

test('Google Slides navigation refreshes delayed player frames promptly with bounded forced captures', async () => {
  const timers = new Map()
  const captures = []
  let timerId = 0
  const image = { hidden: false, hasAttribute: () => true, getAttribute: () => 'old-image' }
  const context = vm.createContext({
    previewTimer: null, readingGoogleSlidesPreview: false, previewRefreshPending: false,
    previewRefreshForce: false, previewNavigationPolls: 6, previewRetryAt: 0,
    previewNavigationRevision: 0, previewFallbackDelay: 2000, liveSlide: {}, Date,
    get: () => image, canPreviewGoogleSlides: () => true, googleSlidesPreviewStatus() {},
    googleSlidesDeck: () => true,
    window: { electronAPI: { getGoogleSlidesPreview: async (hasImage, force) => {
      captures.push(force)
      return captures.length < 3 ? { ok: true, unchanged: true } : { ok: true, image: 'new-image' }
    } } },
    t: key => key,
    setTimeout: (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId },
    clearTimeout: id => timers.delete(id)
  })
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const start = source.indexOf('  function scheduleGoogleSlidesPreview(')
  vm.runInContext(source.slice(start, source.indexOf('  function updateGoogleSlidesPanel()', start)), context)
  context.scheduleGoogleSlidesPreview(80, true)
  for (const delay of [80, 150, 150, 150, 150, 150, 150]) {
    const [id, timer] = timers.entries().next().value
    timers.delete(id)
    assert.equal(timer.delay, delay)
    await timer.callback()
  }
  assert.deepEqual(captures, [true, true, true, true, true, true, true])
  assert.equal(image.src, 'new-image')
  assert.equal(timers.values().next().value.delay, 2000)
  context.readingGoogleSlidesPreview = true
  context.scheduleGoogleSlidesPreview(80, true)
  assert.equal(context.previewRefreshPending, true)
  assert.equal(context.previewRefreshForce, true)
  context.readingGoogleSlidesPreview = false
  await context.refreshGoogleSlidesPreview()
  assert.equal(timers.values().next().value.delay, 0)
  const timer = timers.values().next().value
  timers.clear()
  await timer.callback()
  assert.equal(captures.at(-1), true)
  let resolveCapture
  context.window.electronAPI.getGoogleSlidesPreview = () => new Promise(resolve => { resolveCapture = resolve })
  const capturing = context.refreshGoogleSlidesPreview(true)
  context.previewNavigationRevision++
  context.previewNavigationPolls = 6
  context.scheduleGoogleSlidesPreview(80, true)
  resolveCapture({ ok: true, image: 'stale-image' })
  await capturing
  assert.equal(image.src, 'new-image')
  assert.equal(image.hidden, false)
  assert.equal(timers.values().next().value.delay, 0)
  let ready
  context.window.electronAPI.onGoogleSlidesPreviewReady = callback => { ready = callback }
  vm.runInContext(source.slice(source.indexOf('  window.electronAPI?.onGoogleSlidesPreviewReady'),
    source.indexOf('  function updateGoogleSlidesPanel()')), context)
  context.previewRetryAt = Date.now() + 5000
  ready()
  assert.equal(context.previewRetryAt, 0)
  assert.equal(context.previewNavigationPolls, 6)
  assert.equal(timers.values().next().value.delay, 0)
  context.window.electronAPI.getGoogleSlidesPreview = async () => ({ ok: false, error: 'Not ready' })
  image.hasAttribute = () => false
  const beforeRetry = Date.now()
  await context.refreshGoogleSlidesPreview(true)
  assert.ok(context.previewRetryAt >= beforeRetry + 150)
  assert.ok(context.previewRetryAt <= Date.now() + 150)
  assert.equal(timers.values().next().value.delay <= 150, true)
})

test('Showing a Google Slides deck starts forced startup captures and clears the old preview', () => {
  const image = { hidden: false, removeAttribute: key => { image.removed = key } }
  const refreshes = []
  const context = vm.createContext({
    liveSlide: null, presentation: { normalize: data => data },
    i18n: { slideLanguage: 'en', setText() {} },
    googleSlidesDeck: slide => slide?.embedWebsite ? { href: slide.websiteUrl } : null,
    get: () => image, updateSaveButton() {}, outputStatus() {}, googleSlidesPreviewStatus() {},
    updateGoogleSlidesPanel() {}, updateYouTubePanel() {}, paintLive() {}, refreshDraftSaveStatus() {},
    scheduleGoogleSlidesPreview: (delay, force) => refreshes.push({ delay, force }),
    previewNavigationPolls: 0, previewNavigationRevision: 0, previewRetryAt: Date.now() + 5000
  })
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const start = source.indexOf('  function markLive(')
  vm.runInContext(source.slice(start, source.indexOf('  function paintLive()', start)), context)
  context.markLive({ type: 'custom-1', embedWebsite: true, websiteUrl: 'https://example.org/deck' })
  assert.equal(context.previewNavigationPolls, 20)
  assert.equal(context.previewRetryAt, 0)
  assert.equal(context.previewNavigationRevision, 1)
  assert.equal(image.hidden, true)
  assert.equal(image.removed, 'src')
  assert.deepEqual(refreshes, [{ delay: 0, force: true }])
  context.markLive({ type: 'custom-1', embedWebsite: true, websiteUrl: 'https://example.org/deck2' })
  assert.equal(context.previewNavigationRevision, 2)
  assert.equal(context.previewNavigationPolls, 20)
  context.markLive({ type: 'blank' })
  assert.equal(context.previewNavigationPolls, 0)
})
