const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const presentation = require('../src/presentation')
const { createSlideCatalog } = require('../src/tabs/slide-catalog')
const { createSettingsSaveQueue } = require('../src/settings-save-queue')

test('a remote poll resolves visible slide labels once in projector order', () => {
  const drafts = Object.fromEntries(Array.from({ length: 100 - presentation.slides.length }, (_, i) => [`custom-${i + 1}`, {}]))
  const lookups = []
  const catalog = createSlideCatalog({
    presentation, drafts,
    saved: { drafts, outputOrder: ['custom-1', 'pdf', 'welcome', 'devices'], hiddenSlides: ['pdf', 'devices'] },
    t(key, params) {
      const label = params ? `Custom ${params.number}` : key
      lookups.push(label)
      return label
    }
  })
  const { slides, liveLabel } = catalog.describeOutput('custom-1')
  assert.equal(slides.length, 98)
  assert.deepEqual(slides.slice(0, 2), [
    { id: 'custom-1', label: 'Custom 1' }, { id: 'welcome', label: 'slides.welcome' }
  ])
  assert.equal(liveLabel, 'Custom 1')
  assert.deepEqual(lookups, slides.map(slide => slide.label))
})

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
  assert.match(source, /new ResizeObserver\(\(\) => refitDraftPreview\(\)\)/)
  assert.doesNotMatch(source, /new ResizeObserver\(\(\) => refitDraftPreview\(true\)\)/)
  const frames = []
  const fitted = []
  const warning = {}
  const context = vm.createContext({
    requestAnimationFrame: callback => { frames.push(callback); return frames.length },
    cancelAnimationFrame: () => { frames.length = 0 },
    presentation: { fit: canvas => { fitted.push(canvas); return false } },
    get: () => warning,
    i18n: { setText: (node, value) => { node.text = value } }
  })

  test('stable remote slide polls avoid DOM writes and update only changed live selections', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/remote/remote.js'), 'utf8')
    const start = source.indexOf('  for (const button of slides.children)')
    const loop = source.slice(start, source.indexOf('\n\n  pdfControls.hidden', start))
    let writes = 0
    const buttons = Array.from({ length: 100 }, (_, i) => {
      let disabled = false
      const attrs = { 'aria-current': String(i === 0) }
      return {
        dataset: { slide: `custom-${i}` },
        get disabled() { return disabled },
        set disabled(value) { disabled = value; writes++ },
        getAttribute: key => attrs[key],
        setAttribute(key, value) { attrs[key] = value; writes++ }
      }
    })
    const context = vm.createContext({ slides: { children: buttons }, ready: true, live: { type: 'custom-0' } })
    vm.runInContext(loop, context)
    assert.equal(writes, 0)
    context.live.type = 'custom-1'
    vm.runInContext(loop, context)
    assert.equal(writes, 2)
    context.ready = false
    vm.runInContext(loop, context)
    assert.equal(writes, 102)
    vm.runInContext(loop, context)
    assert.equal(writes, 102)
  })
  const start = source.indexOf('  function createPreviewRefitter(')
  vm.runInContext(source.slice(start, source.indexOf('  function scheduleDraftStatus()', start)), context)
  let visible = true
  const frame = { getClientRects: () => visible ? [{}] : [] }
  const canvas = { children: [{}] }
  const refit = context.createPreviewRefitter(frame, canvas, 'layout-warning')
  for (let i = 0; i < 100; i++) refit()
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
  refit()
  assert.equal(frames.length, 1)
  refit(true)
  assert.equal(frames.length, 0)
  assert.equal(fitted.length, 3)
  visible = false
  refit(true)
  assert.equal(fitted.length, 3)
})

test('hidden draft previews stay dirty and render the latest draft after the admin tab is revealed', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const timers = []
  const events = {}
  const rendered = []
  let visible = false
  let draft = { type: 'bible', bodyEn: 'older draft' }
  const previewSection = {
    hidden: false,
    getClientRects: () => visible ? [{}] : [],
    after() {}
  }
  const canvas = { replaceChildren() {} }
  const elements = {
    'draft-preview': previewSection,
    'preview-slide': canvas,
    'google-slides-controls': { after() {} },
    'editor-slide-picker': { after() {} },
    'layout-warning': {}
  }
  const start = source.indexOf('  function scheduleDraftPreview()')
  const end = source.indexOf('  function scheduleAppearancePreview()', start)
  const previewStart = source.indexOf('  function preview()', end)
  const previewEnd = source.indexOf('  function configureWebsite()', previewStart)
  const eventsStart = source.indexOf("  document.addEventListener('visibilitychange'", previewEnd)
  const eventsEnd = source.indexOf('  document.fonts.ready.then', eventsStart)
  const context = vm.createContext({
    draftPreviewTimer: null,
    draftPreviewDirty: false,
    googlePanelMoved: false,
    setTimeout: callback => { timers.push(callback); return timers.length },
    requestAnimationFrame() {},
    get: id => elements[id],
    currentType: 'bible',
    drafts: {},
    slideDraft: () => draft,
    googleSlidesDeck: () => false,
    selectYouTubeEditor() {},
    presentation: {
      slideForOutput: data => data,
      render: (node, data) => rendered.push({ node, bodyEn: data.bodyEn }),
      fit: () => true
    },
    i18n: { setText() {} },
    scheduleGoogleSlidesPreview() {},
    scheduleYouTubePreview() {},
    scheduleAppearancePreview() {},
    document: {
      hidden: false,
      addEventListener: (name, callback) => { events[name] = callback }
    }
  })
  vm.runInContext(source.slice(start, end), context)
  vm.runInContext(source.slice(previewStart, previewEnd), context)
  vm.runInContext(source.slice(eventsStart, eventsEnd), context)

  context.preview()
  assert.equal(rendered.length, 0)
  assert.equal(context.draftPreviewDirty, true)
  events['admin-tab-change']()
  timers.shift()()
  assert.equal(rendered.length, 0)

  draft = { type: 'bible', bodyEn: 'newest draft' }
  visible = true
  events['admin-tab-change']()
  timers.shift()()
  assert.deepEqual(rendered, [{ node: canvas, bodyEn: 'newest draft' }])
  assert.equal(context.draftPreviewDirty, false)
})

test('opening Personalisation renders its initially hidden preview and refreshes it on return', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const frames = []
  const events = {}
  const rendered = []
  const fitted = []
  let visible = false
  let draft = { type: 'bible', titleEn: 'Initial title' }
  const canvas = {}
  const elements = {
    'appearance-frame': { getClientRects: () => visible ? [{}] : [] },
    'appearance-slide': canvas,
    'style-slide': { value: 'bible' },
    'appearance-fit-warning': {}
  }
  const context = vm.createContext({
    appearancePreviewFrame: null,
    draftPreviewDirty: false,
    requestAnimationFrame: callback => { frames.push(callback); return frames.length },
    get: id => elements[id],
    slideDraft: () => draft,
    presentation: {
      render: (node, data) => rendered.push({ node, ...data }),
      fit: node => { fitted.push(node); return true }
    },
    i18n: { setText() {} },
    scheduleGoogleSlidesPreview() {},
    scheduleYouTubePreview() {},
    document: { addEventListener: (name, callback) => { events[name] = callback } }
  })
  const schedulerStart = source.indexOf('  function scheduleAppearancePreview()')
  const previewStart = source.indexOf('  function previewAppearance()')
  const eventsStart = source.indexOf("  document.addEventListener('admin-tab-change'")
  vm.runInContext(source.slice(schedulerStart, source.indexOf('  function createPreviewRefitter(', schedulerStart)), context)
  vm.runInContext(source.slice(previewStart, source.indexOf("  get('style-slide').addEventListener", previewStart)), context)
  vm.runInContext(source.slice(eventsStart, source.indexOf('  document.fonts.ready.then', eventsStart)), context)

  context.previewAppearance()
  assert.equal(rendered.length, 0)
  visible = true
  events['admin-tab-change']()
  events['admin-tab-change']()
  assert.equal(frames.length, 1)
  frames.shift()()
  assert.equal(rendered[0].titleEn, 'Initial title')
  assert.deepEqual(fitted, [canvas])

  visible = false
  draft = { type: 'bible', titleEn: 'Updated title' }
  events['admin-tab-change']()
  frames.shift()()
  assert.equal(rendered.length, 1)
  visible = true
  events['admin-tab-change']()
  frames.shift()()
  assert.equal(rendered[1].titleEn, 'Updated title')
  assert.equal(fitted.length, 2)
})

test('rapid Personalisation size edits coalesce preview work without sending or disabling output', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const frames = []
  let previews = 0
  const status = { classList: { add() {}, remove() {} } }
  const context = vm.createContext({
    drafts: {}, currentType: 'bible', revision: 0, storageError: '',
    appearancePreviewFrame: null,
    get: () => status,
    presentation: { defaults: () => ({ type: 'bible' }) },
    i18n: { setText() {} }, readEditorDraft() {}, scheduleDraftPreview() {},
    savesAutomatically: () => false, scheduleDraftStatus() {},
    requestAnimationFrame: callback => { frames.push(callback); return frames.length },
    previewAppearance: () => { previews++ }
  })
  const scheduler = source.indexOf('  function scheduleAppearancePreview()')
  vm.runInContext(source.slice(scheduler, source.indexOf('  function createPreviewRefitter(', scheduler)), context)
  const update = source.indexOf('  function updateAppearance(')
  vm.runInContext(source.slice(update, source.indexOf('  function showTextFormatting()', update)), context)
  for (const value of ['110', '150', '200']) {
    context.updateAppearance('bible', 'styleTitleEnSize', {
      type: 'number', value, validity: { valid: true }, removeAttribute() {}
    })
  }
  assert.equal(context.drafts.bible.styleTitleEnSize, 200)
  assert.equal(frames.length, 1)
  assert.equal(previews, 0)
  frames.shift()()
  assert.equal(previews, 1)
  context.updateAppearance('bible', 'styleTitleEnSize', {
    type: 'number', value: '', validity: { valid: true }, setAttribute() {}
  })
  assert.equal(context.drafts.bible.styleTitleEnSize, 200)
  assert.equal(frames.length, 0)
})

test('Personalisation preview cannot capture output clicks and reset preserves unrelated draft fields', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/personalisation.html'), 'utf8')
  assert.match(html, /id="appearance-frame"[^>]*inert aria-hidden="true"/)
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  let reset
  const context = vm.createContext({
    drafts: { bible: { bodyEn: 'Keep this', styleTitleEnSize: 200, styleTitleZhSize: 125 } },
    revision: 0, currentType: 'hymns',
    get: id => id === 'reset-style-element' ? { addEventListener: (name, handler) => { reset = handler } }
      : { value: id === 'style-slide' ? 'bible' : 'styleTitleEn' },
    presentation: { defaults: () => ({ styleTitleEnSize: 100, styleTitleZhSize: 100 }) },
    textAppearanceFields: [['Size'], ['Font']], savesAutomatically: () => false,
    showTextFormatting() {}, scheduleAppearancePreview() {}
  })
  const start = source.indexOf("  get('reset-style-element').addEventListener")
  vm.runInContext(source.slice(start, source.indexOf('  function preview()', start)), context)
  reset()
  assert.equal(context.drafts.bible.styleTitleEnSize, 100)
  assert.equal(context.drafts.bible.styleTitleZhSize, 125)
  assert.equal(context.drafts.bible.bodyEn, 'Keep this')
})

test('overflow warns after successful projection for manual, editor and automated output without blocking', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const statuses = []
  const sent = []
  let fits = false
  let fail = false
  const context = vm.createContext({
    pendingOutput: null, queuedOutput: null, queuedLiveUpdate: null, pendingOutputOrder: null,
    liveType: 'hymnal', liveSlide: null, currentType: 'hymnal', drafts: { service: {} },
    revision: 0, storageError: '', hiddenSlides: new Set(),
    i18n: { slideLanguage: 'zh-Hant', primaryLanguage: 'en' },
    presentation: { slideForOutput: data => data },
    googleSlidesDeck: () => false, fitsProjector: () => fits,
    t: key => key, slideError() {}, outputStatus: key => statuses.push(key),
    updateGoogleSlidesButtons() {}, updateYouTubePanel() {},
    markLive: () => statuses.push(''),
    get: () => ({ setAttribute() {}, removeAttribute() {} }),
    window: { electronAPI: { sendVerse: async (data, options) => {
      sent.push({ data, options })
      return fail ? { ok: false, error: 'Projector failed' } : { ok: true }
    } } },
    console: { error() {} }
  })
  const start = source.indexOf('  async function broadcast(')
  vm.runInContext(source.slice(start, source.indexOf('  async function updateCurrentSlide(', start)), context)
  for (const options of [{}, { fromEditor: true }, { automated: true }]) {
    assert.equal((await context.broadcast({ type: 'hymnal', styleHeadingEnSize: 200 }, options)).ok, true)
    assert.equal(statuses.at(-1), 'output.overflowWarning')
    assert.equal(context.pendingOutput, null)
  }
  assert.equal(sent.length, 3)
  fits = true
  await context.broadcast({ type: 'hymnal' })
  assert.equal(statuses.at(-1), '')
  fits = false
  fail = true
  assert.equal((await context.broadcast({ type: 'hymnal' })).ok, false)
  assert.equal(statuses.at(-1), 'output.showFailed')
})

test('the editor still updates the live slide when its preview overflows', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const updates = []
  const context = vm.createContext({
    currentType: 'hymnal', liveType: 'hymnal', savesAutomatically: () => true,
    window: { electronAPI: { sendVerse() {} } },
    document: { querySelectorAll: () => [] }, preview: () => false,
    slideDraft: () => ({ type: 'hymnal', styleHeadingEnSize: 200 }),
    updateLiveDraft: data => updates.push(data)
  })
  const start = source.indexOf('  async function updateCurrentSlide(')
  vm.runInContext(source.slice(start, source.indexOf("  get('update-slide').addEventListener", start)), context)
  await context.updateCurrentSlide()
  assert.equal(updates.length, 1)
  assert.equal(updates[0].styleHeadingEnSize, 200)
})

test('editor toolbar toggles emphasis and preserves inherited alignment, spacing and Communion booleans', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  function node() {
    return { children: [], attrs: {}, value: '', classList: { add() {} }, appendChild(child) { this.children.push(child) },
      setAttribute(key, value) { this.attrs[key] = value },
      addEventListener(name, handler) { this[name] = handler } }
  }
  const changes = []
  const context = vm.createContext({
    document: { createElement: node }, t: key => key,
    lineIcon: () => node(), appearanceIcons: { Bold: [], Italic: [], Underline: [], LineSpacing: [] },
    updateAppearance: (type, key, input) => changes.push({
      type, key, value: input.type === 'checkbox' ? input.checked : input.value
    })
  })
  const start = source.indexOf('  function appearanceChoices(')
  vm.runInContext(source.slice(start, source.indexOf('  function showTextFormatting()', start)), context)
  for (const [suffix, value, count, selected] of [
    ['Align', 'center', 4, 2], ['LineSpacing', '1.5', 5, 3]
  ]) {
    const field = context.appearanceChoices('hymnal', `styleHeadingEn${suffix}`, suffix, suffix, value)
    const buttons = field.children[1].children
    assert.equal(buttons.length, count)
    assert.equal(buttons[selected].attrs['aria-pressed'], 'true')
    buttons[0].click()
    assert.equal(changes.at(-1).value, '')
    assert.equal(buttons.filter(b => b.attrs['aria-pressed'] === 'true').length, 1)
  }
  for (const [suffix, initial] of [['Bold', ''], ['Italic', 'false'], ['Underline', 'true']]) {
    const button = context.appearanceChoices('hymnal', `styleHeadingEn${suffix}`, suffix, suffix, initial)
    assert.equal(button.attrs['aria-label'], suffix)
    assert.equal(button.attrs['aria-pressed'], String(initial === 'true'))
    if (initial === '') assert.match(button.title, /appearance.slideDefault/)
    button.click()
    assert.equal(changes.at(-1).value, initial === 'true' ? 'false' : 'true')
    button.click()
    assert.equal(changes.at(-1).value, initial === 'true' ? 'true' : 'false')
  }
  const button = context.appearanceChoices('communion', 'breadBold', 'Bold', 'Bold', true, true)
  button.click()
  assert.equal(changes.at(-1).value, false)
  button.click()
  assert.equal(changes.at(-1).value, true)
})

test('editor expansion refreshes only a dirty draft preview', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  let expanded = false
  let refreshes = 0
  const slideToggle = {
    getAttribute: () => String(expanded),
    setAttribute: (name, value) => { if (name === 'aria-expanded') expanded = value === 'true' },
    addEventListener(name, callback) { this.click = callback }
  }
  const start = source.indexOf("  slideToggle.addEventListener('click'")
  const end = source.indexOf('  const editorSlideOrder', start)
  const context = vm.createContext({
    slideToggle,
    draftPreviewDirty: true,
    setSlideListExpanded: value => { expanded = value },
    scheduleDraftPreview() { refreshes++; context.draftPreviewDirty = true },
    save() {}
  })
  vm.runInContext(source.slice(start, end), context)
  slideToggle.click()
  assert.equal(refreshes, 1)
  context.draftPreviewDirty = false
  slideToggle.click()
  slideToggle.click()
  assert.equal(refreshes, 1)
})

test('drag reordering reuses final bounds and never queries or moves individual cards', () => {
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
  const preview = require('../src/tabs/slide-drag-preview').createSlideDragPreview({
    cards: () => cards, idFor: card => card.dataset.slide,
    scrollHost: () => ({ scrollTop: 0 }), reducedMotion: () => false,
    trailingCard: () => blank
  })
  preview.preview(cards.map(card => card.dataset.slide).reverse(), 'custom-1')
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
  const during = presentation.nextService(schedule, new Date(2026, 0, 3, 8, 5))
  assert.equal(during.name, 'Replacement')
  assert.equal(during.start.getDate(), 3)
  const next = presentation.nextService(schedule, start)
  assert.equal(next.name, 'Replacement')
  assert.equal(next.start.getTime(), new Date(2026, 0, 10, 8).getTime())
  const afterAll = presentation.nextService(schedule, new Date(2026, 0, 3 + 99 * 7, 9))
  assert.equal(afterAll.name, 'Weekly')
  assert.equal(afterAll.start.getTime(), new Date(2026, 0, 3 + 100 * 7, 10).getTime())
  schedule.splice(1, 1)
  assert.equal(presentation.nextService(schedule, start).name, 'Weekly')
  schedule[0].start = '09:30'
  const edited = presentation.nextService(schedule, start)
  assert.equal(edited.name, 'Weekly')
  assert.deepEqual([edited.start.getDate(), edited.start.getHours(), edited.start.getMinutes()], [3, 9, 30])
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
    const during = presentation.nextService(schedule, new Date(2026, month, day + 21, 8, 5))
    assert.equal(during.name, 'Past replacement')
    assert.equal(during.start.getTime(), new Date(2026, month, day + 21, 8).getTime())
    const result = presentation.nextService(schedule, new Date(2026, month, day + 21, 9))
    assert.equal(result.name, 'Weekly')
    assert.equal(result.start.getTime(), new Date(2026, month, day + 28, 10, 30).getTime())
    const following = presentation.nextService(schedule, new Date(2026, month, day + 26, 9))
    assert.equal(following.name, 'Weekly')
    assert.equal(following.start.getTime(), new Date(2026, month, day + 28, 10, 30).getTime())
    assert.equal(following.start.getHours(), 10)
    assert.equal(following.start.getMinutes(), 30)
  }
})

test('next-session lookup skips consecutive overrides when finding the next weekly occurrence', () => {
  const schedule = [{ name: 'Weekly', day: 6, start: '10:30' }]
  for (let week = 0; week < 100; week++) {
    const date = new Date(2026, 0, 3 + week * 7)
    schedule.push({ name: 'Replacement', start: '08:00',
      date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` })
  }
  const during = presentation.nextService(schedule, new Date(2026, 0, 3 + 99 * 7, 8, 5))
  assert.equal(during.name, 'Replacement')
  assert.equal(during.start.getTime(), new Date(2026, 0, 3 + 99 * 7, 8).getTime())
  const result = presentation.nextService(schedule, new Date(2026, 0, 3 + 99 * 7, 11))
  assert.equal(result.name, 'Weekly')
  assert.equal(result.start.getTime(), new Date(2026, 0, 3 + 100 * 7, 10, 30).getTime())
  assert.equal(presentation.nextService(schedule, new Date(2026, 0, 3 + 103 * 7, 11)).name, 'Weekly')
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
    createYouTubeProjector: () => ({ select() {}, command() {} }),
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
    window, document, console, setTimeout, clearTimeout, setInterval() {},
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
