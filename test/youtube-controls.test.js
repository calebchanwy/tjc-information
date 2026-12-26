const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const presentation = require('../src/presentation')

function harness() {
  const elements = new Map()
  const timers = new Map()
  let nextTimer = 0
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      hidden: false, disabled: false, listeners: {}, attributes: {},
      addEventListener(name, callback) { this.listeners[name] = callback },
      after(node) { node.placedAfter = this },
      removeAttribute(name) { delete this.attributes[name] },
      hasAttribute(name) { return name in this.attributes },
      set src(value) { this.attributes.src = value },
      get src() { return this.attributes.src },
      closest: () => ({ classList: { contains: () => false } })
    })
    return elements.get(id)
  }
  const url = 'https://youtu.be/abcdefghijk'
  const commands = []
  const previewCommands = []
  let now = 100000
  let reportPreview
  const api = {
    getYouTubeState: async () => ({ ok: true, generation: 1,
      player: { ready: true, state: 1, error: null, currentTime: 10, timestamp: now } }),
    getYouTubePreview: () => { throw new Error('capture must not be used') },
    controlYouTube: async (...args) => {
      commands.push(args)
      return { ok: true, generation: 1, player: { ready: true, state: 1, error: null, currentTime: 10, timestamp: now } }
    }
  }
  const youtubePreview = {
    availableRates: () => [0.75, 1, 1.25],
    select: (...args) => { youtubePreview.selection = args },
    command: (...args) => { previewCommands.push(args); return true }
  }
  const context = vm.createContext({
    get, presentation, document: { hidden: false }, window: { electronAPI: api, youtubeSyncCorrection: require('../src/youtube-projector').youtubeSyncCorrection },
    i18n: { setText: (node, key, params) => { node.text = key; node.params = params } },
    t: key => key, liveSlide: { type: 'announcements', embedWebsite: true, websiteUrl: url },
    liveType: 'announcements', pendingOutput: null,
    youtubeEditorSlide: null, youtubeRevision: 0, youtubeTimer: null, youtubeReading: false,
    youtubeBusy: false, youtubePlayer: null, youtubePreview, youtubePreviewState: null, youtubePreviewMuted: false, youtubePreviewGeneration: null,
    youtubeGeneration: null, youtubePendingAction: null, youtubePreviewCommand: null, youtubeLastSeek: 0, youtubePreviewRate: 1, youtubeLastPush: null,
    URL, Date: { now: () => now },
    setTimeout: (callback, delay) => { timers.set(++nextTimer, { callback, delay }); return nextTimer },
    clearTimeout: id => timers.delete(id)
  })
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  vm.runInContext(source.slice(source.indexOf('  function youtubeTarget()'),
    source.indexOf('  function googleSlidesPreviewStatus(')), context)
  reportPreview = state => {
    context.youtubePreviewState = state
    if (!state.ready) context.youtubePreviewMuted = false
    if (state.ready && !state.error && !context.youtubePreviewMuted) {
      context.youtubePreviewMuted = youtubePreview.command('mute', state.generation)
    }
    context.updateYouTubePreviewStatus()
    context.syncYouTubePreview()
  }
  return { context, get, timers, api, commands, previewCommands, url, reportPreview, advance: ms => { now += ms } }
}

test('YouTube controls follow the live slide independently of editor selection', async () => {
  const h = harness()
  h.context.selectYouTubeEditor({ type: 'requests', embedWebsite: true, websiteUrl: h.url })
  assert.equal(h.get('youtube-controls').hidden, false)
  h.context.updateYouTubePanel()
  assert.equal(h.get('youtube-controls').placedAfter, h.get('editor-slide-picker'))
  assert.equal(h.get('youtube-status').text, 'youtube.waiting')
  assert.equal(h.timers.size, 1)
  await h.context.controlYouTube('pause')
  assert.equal(h.commands.length, 0)
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  await h.context.refreshYouTubePreview()
  const url = new URL(h.get('youtube-preview').src)
  assert.equal(url.searchParams.get('mute'), '1')
  assert.equal(url.searchParams.get('controls'), '0')
  assert.equal(url.searchParams.get('autoplay'), '0')
  h.reportPreview({ generation: 1, ready: true, state: 2, error: null, currentTime: 5, timestamp: 100000 })
  assert.deepEqual(h.previewCommands, [['mute', 1], ['seek', 1, 10], ['play', 1]])
  assert.equal(h.get('youtube-preview').hidden, false)
  assert.equal(h.get('youtube-status').text, 'youtube.state1')
  assert.equal(h.get('youtube-play').disabled, true)
  assert.equal(h.get('youtube-pause').disabled, false)
  h.context.selectYouTubeEditor({ type: 'bible' })
  assert.equal(h.get('youtube-controls').hidden, false)
  assert.equal(h.get('youtube-preview').hidden, false)
  await h.context.controlYouTube('pause')
  assert.deepEqual(h.commands[0], ['announcements', h.url, 'pause', 1])
  assert.deepEqual(h.previewCommands.at(-1), ['pause', 1])
  assert.equal([...h.timers.values()].at(-1).delay, 0)
  h.context.document.hidden = true
  h.context.scheduleYouTubePreview()
  assert.equal(h.timers.size, 0)
  assert.equal(h.get('youtube-preview').src, undefined)
  assert.equal(h.context.youtubePreview.selection[0], null)
})

test('YouTube preview rejects obsolete state and exposes errors without controlling another slide', async () => {
  const h = harness()
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  let resolve
  h.api.getYouTubeState = () => new Promise(done => { resolve = done })
  const pending = h.context.refreshYouTubePreview()
  h.context.liveType = 'blank'
  h.context.liveSlide = { type: 'blank' }
  h.context.selectYouTubeEditor({ type: 'requests', embedWebsite: true, websiteUrl: h.url })
  resolve({ ok: true, generation: 1, player: { ready: true, state: 1, error: null } })
  await pending
  assert.equal(h.get('youtube-preview').src, undefined)
  assert.equal(h.get('youtube-status').text, 'youtube.notLive')
  assert.equal(h.get('youtube-pause').disabled, true)
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  h.context.liveType = 'announcements'
  h.context.liveSlide = { type: 'announcements', embedWebsite: true, websiteUrl: h.url }
  h.api.getYouTubeState = async () => ({ ok: false, error: 'state failed' })
  await h.context.refreshYouTubePreview()
  assert.equal(h.get('youtube-status').text, 'youtube.previewError')
  assert.equal(h.get('youtube-status').params.error, 'state failed')
  h.api.getYouTubeState = async () => ({ ok: true, generation: 1,
    player: { ready: true, state: 2, error: 101 } })
  await h.context.refreshYouTubePreview()
  assert.equal(h.get('youtube-status').text, 'youtube.playerError')
  assert.equal(h.get('youtube-play').disabled, true)
  h.api.getYouTubeState = async () => ({ ok: true, generation: 1,
    player: { ready: true, state: 2, error: null } })
  await h.context.refreshYouTubePreview()
  h.api.controlYouTube = async () => ({ ok: false, error: 'rejected' })
  await h.context.controlYouTube('play')
  assert.equal(h.get('youtube-error').text, 'youtube.commandError')
  assert.equal(h.get('youtube-error').params.error, 'rejected')
})

test('a live YouTube slide exposes controls without ever being selected for editing', async () => {
  const h = harness()
  h.context.updateYouTubePanel(true)
  assert.equal(h.get('youtube-controls').hidden, false)
  await h.context.refreshYouTubePreview()
  await h.context.controlYouTube('pause')
  assert.deepEqual(h.commands[0], ['announcements', h.url, 'pause', 1])
  h.context.liveType = 'blank'
  h.context.liveSlide = { type: 'blank' }
  h.context.updateYouTubePanel(true)
  assert.equal(h.get('youtube-controls').hidden, true)
  assert.equal(h.get('youtube-preview').src, undefined)
  assert.equal(h.get('youtube-pause').disabled, true)
})

test('preview corrects significant drift without loops or unnecessary seeks', async () => {
  const h = harness()
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  await h.context.refreshYouTubePreview()
  h.reportPreview({ generation: 1, ready: true, state: 1, error: null, currentTime: 9.5, timestamp: 100000 })
  assert.deepEqual(h.previewCommands, [['mute', 1], ['rate', 1, 1.25]])
  h.advance(2000)
  h.reportPreview({ generation: 1, ready: true, state: 1, error: null, currentTime: 9, timestamp: 102000 })
  assert.deepEqual(h.previewCommands.slice(-2), [['seek', 1, 12], ['rate', 1, 1]])
  const count = h.previewCommands.length
  await h.context.refreshYouTubePreview()
  assert.equal(h.previewCommands.filter(command => command[0] === 'seek').length, 1)
  assert.ok(h.previewCommands.length <= count + 1)
  assert.equal(h.commands.length, 0)
  h.context.liveType = 'blank'
  h.context.scheduleYouTubePreview()
  assert.equal(h.get('youtube-preview').src, undefined)
})

test('paused time stays aligned and a stale command cannot drive a hidden preview', async () => {
  const h = harness()
  h.api.getYouTubeState = async () => ({ ok: true, generation: 1,
    player: { ready: true, state: 2, error: null, currentTime: 50, timestamp: 1 } })
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  await h.context.refreshYouTubePreview()
  h.reportPreview({ generation: 1, ready: true, state: 2, error: null, currentTime: 48, timestamp: 1 })
  assert.deepEqual(h.previewCommands.at(-1), ['seek', 1, 50])
  let resolve
  h.api.controlYouTube = () => new Promise(done => { resolve = done })
  const pending = h.context.controlYouTube('play')
  h.context.document.hidden = true
  h.context.scheduleYouTubePreview()
  const count = h.previewCommands.length
  resolve({ ok: true, generation: 1 })
  await pending
  assert.equal(h.previewCommands.length, count)
  assert.equal(h.get('youtube-preview').src, undefined)
})

test('playback dispatch does not wait for projector acknowledgement and rejection restores authority', async () => {
  const h = harness()
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  await h.context.refreshYouTubePreview()
  h.reportPreview({ generation: 1, ready: true, state: 1, error: null, currentTime: 10, timestamp: 100000 })
  let resolve
  h.api.controlYouTube = () => new Promise(done => { resolve = done })
  const pending = h.context.controlYouTube('pause')
  assert.deepEqual(h.previewCommands.at(-1), ['pause', 1])
  resolve({ ok: false, error: 'rejected' })
  await pending
  assert.equal(h.context.youtubePendingAction, null)
  assert.deepEqual(h.previewCommands.at(-1), ['play', 1])
  assert.equal(h.get('youtube-error').text, 'youtube.commandError')
})

test('fresh pushed state corrects drift, rejects older snapshots and recovers after buffering', async () => {
  const h = harness()
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  await h.context.refreshYouTubePreview()
  h.reportPreview({ generation: 1, ready: true, state: 3, error: null, currentTime: 9, timestamp: 100000 })
  h.advance(1000)
  h.context.acceptYouTubeState({ generation: 1, player: { ready: true, state: 1, error: null, currentTime: 20, timestamp: 101000 } })
  assert.equal(h.previewCommands.filter(command => command[0] === 'seek').length, 0)
  h.reportPreview({ generation: 1, ready: true, state: 1, error: null, currentTime: 9, timestamp: 101000 })
  assert.deepEqual(h.previewCommands.at(-1), ['seek', 1, 20])
  h.context.acceptYouTubeState({ generation: 1, player: { ready: true, state: 2, error: null, currentTime: 10, timestamp: 100000 } })
  assert.equal(h.context.youtubePlayer.currentTime, 20)
})

test('small drift uses supported speed correction and returns to normal within hysteresis', async () => {
  const h = harness()
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  await h.context.refreshYouTubePreview()
  h.reportPreview({ generation: 1, ready: true, state: 1, error: null, currentTime: 9.7, timestamp: 100000 })
  assert.deepEqual(h.previewCommands.at(-1), ['rate', 1, 1.25])
  h.reportPreview({ generation: 1, ready: true, state: 1, error: null, currentTime: 9.95, timestamp: 100000 })
  assert.deepEqual(h.previewCommands.at(-1), ['rate', 1, 1])
  assert.equal(h.previewCommands.some(command => command[0] === 'seek'), false)
  h.context.youtubePreview.availableRates = () => [1]
  h.reportPreview({ generation: 1, ready: true, state: 1, error: null, currentTime: 9.7, timestamp: 100000 })
  assert.deepEqual(h.previewCommands.at(-1), ['seek', 1, 10])
})

test('fresh push updates reduce recovery polling without eliminating fallback', async () => {
  const h = harness()
  h.context.selectYouTubeEditor({ type: 'announcements', embedWebsite: true, websiteUrl: h.url })
  h.context.youtubeLastPush = 100000
  await h.context.refreshYouTubePreview()
  assert.equal([...h.timers.values()].at(-1).delay, 2000)
  h.advance(2500)
  await h.context.refreshYouTubePreview()
  assert.equal([...h.timers.values()].at(-1).delay, 500)
})

test('editor keeps other previews working', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const renders = []
  const moves = []
  let slide = { type: 'announcements', embedWebsite: true, websiteUrl: 'https://youtu.be/abcdefghijk' }
  const canvas = { replaceChildren() {} }
  const elements = {
    'preview-slide': canvas,
    'draft-preview': { hidden: false, after: () => moves.push('back'), getClientRects: () => [{}] },
    'editor-slide-picker': { after: () => moves.push('forward') },
    'google-slides-controls': {}, 'layout-warning': {}
  }
  const context = vm.createContext({
    presentation: { ...presentation, render: (node, data) => renders.push(data), fit: () => true },
    currentType: 'announcements', drafts: {}, slideDraft: () => slide, get: id => elements[id],
    googleSlidesDeck: data => presentation.googleSlidesEmbedURL(data.websiteUrl),
    selectYouTubeEditor() {}, googlePanelMoved: false, draftPreviewDirty: false, i18n: { setText() {} }
  })
  vm.runInContext(source.slice(source.indexOf('  function preview()'), source.indexOf('  function configureWebsite()')), context)
  context.preview()
  assert.equal(elements['draft-preview'].hidden, true)
  assert.equal(renders.length, 0)
  slide = { ...slide, websiteUrl: 'https://docs.google.com/presentation/d/e/example/pub' }
  context.preview()
  assert.equal(renders.length, 0)
  assert.deepEqual(moves, ['forward'])
  slide = { ...slide, websiteUrl: 'https://example.org/' }
  context.preview()
  assert.equal(elements['draft-preview'].hidden, false)
  assert.equal(renders.length, 1)
  assert.deepEqual(moves, ['forward', 'back'])
})
