const test = require('node:test')
const assert = require('node:assert/strict')
const { createYouTubeProjector } = require('../src/youtube-projector')

function harness() {
  const listeners = {}
  const reports = []
  const timers = new Map()
  let nextTimer = 0
  const window = { addEventListener: (name, callback) => { listeners[name] = callback } }
  const player = createYouTubeProjector({
    window, report: state => reports.push(state),
    setTimeout: callback => { timers.set(++nextTimer, callback); return nextTimer },
    clearTimeout: id => timers.delete(id)
  })
  function frame() {
    const sent = []
    const events = {}
    return {
      sent, events,
      contentWindow: { postMessage: (data, origin) => sent.push({ data: JSON.parse(data), origin }) },
      addEventListener: (event, callback) => { events[event] = callback }
    }
  }
  function message(frame, payload, origin = 'https://www.youtube.com', source = frame.contentWindow) {
    listeners.message({ origin, source, data: typeof payload === 'string' ? payload : JSON.stringify(payload) })
  }
  return { player, reports, timers, frame, message }
}

test('only the selected YouTube iframe can report readiness, state and errors', () => {
  const h = harness()
  const first = h.frame()
  h.player.select(first, 'https://www.youtube.com/embed/abcdefghijk', 1)
  assert.equal(first.sent[0].data.event, 'listening')
  assert.ok(first.sent.every(item => item.origin === 'https://www.youtube.com'))
  assert.ok(first.sent.every(item => item.data.channel === 'widget' && item.data.id === 'projector-youtube'))
  assert.equal(h.player.command('play', 1), false)
  const initial = h.reports.length
  h.message(first, { event: 'onReady' }, 'https://evil.example')
  h.message(first, { event: 'onReady' }, 'https://www.youtube.com', {})
  h.message(first, 'not json')
  h.message(first, { event: 'onStateChange', info: '1' })
  assert.equal(h.reports.length, initial)
  h.message(first, { event: 'onReady' })
  assert.equal(h.reports.at(-1).ready, true)
  assert.equal(h.player.command('play', 1), true)
  assert.equal(first.sent.at(-1).data.func, 'playVideo')
  assert.equal(first.sent.at(-1).data.channel, 'widget')
  assert.equal(first.sent.at(-1).data.id, 'projector-youtube')
  h.message(first, { event: 'infoDelivery', info: { playerState: 1 } })
  assert.equal(h.reports.at(-1).state, 1)
  assert.equal(h.player.command('pause', 1), true)
  assert.equal(first.sent.at(-1).data.func, 'pauseVideo')
  assert.equal(first.sent.at(-1).data.channel, 'widget')
  assert.equal(first.sent.at(-1).data.id, 'projector-youtube')
  h.message(first, { event: 'onError', info: 101 })
  assert.equal(h.reports.at(-1).error, 101)
  assert.equal(h.player.command('play', 1), false)
  assert.equal(h.player.command('arbitrary', 1), false)
  const second = h.frame()
  h.player.select(second, 'https://www.youtube-nocookie.com/embed/abcdefghijk', 2)
  const count = h.reports.length
  h.message(first, { event: 'onReady' })
  assert.equal(h.reports.length, count)
  h.message(second, { event: 'onReady' }, 'https://www.youtube-nocookie.com')
  assert.equal(h.player.command('play', 1), false)
  assert.equal(h.player.command('play', 2), true)
  h.player.select(null, null, 3)
  assert.equal(h.player.command('pause', 2), false)
})

test('player reuse retains state; loading and readiness timeout are explicit', () => {
  const h = harness()
  const frame = h.frame()
  h.player.select(frame, 'https://www.youtube.com/embed/abcdefghijk', 4)
  h.message(frame, { event: 'onReady' })
  h.message(frame, { event: 'onStateChange', info: 2 })
  const sent = frame.sent.length
  h.player.select(frame, 'https://www.youtube.com/embed/abcdefghijk', 5)
  assert.equal(frame.sent.length, sent)
  assert.deepEqual(h.reports.at(-1), { generation: 5, ready: true, state: 2, error: null, currentTime: null, timestamp: null })
  frame.events.load()
  assert.equal(h.reports.at(-1).ready, false)
  for (let i = 0; i < 20; i++) {
    const [id, callback] = h.timers.entries().next().value
    h.timers.delete(id)
    callback()
  }
  assert.equal(h.reports.at(-1).error, 'timeout')
  h.message(frame, { event: 'onReady' })
  assert.equal(h.reports.at(-1).error, null)
  assert.equal(h.reports.at(-1).ready, true)
})

test('initial delivery and already-initialized replies recover a handshake after frame load', () => {
  const h = harness()
  const frame = h.frame()
  h.player.select(frame, 'https://www.youtube.com/embed/abcdefghijk', 1)
  h.message(frame, { event: 'initialDelivery', info: { apiInterface: ['playVideo', 'pauseVideo'], playerState: 5 } })
  assert.deepEqual(h.reports.at(-1), { generation: 1, ready: true, state: 5, error: null, currentTime: null, timestamp: null })
  frame.events.load()
  assert.equal(h.reports.at(-1).ready, false)
  h.message(frame, { event: 'alreadyInitialized', info: null })
  assert.equal(h.reports.at(-1).ready, true)
  assert.equal(h.player.command('play', 1), true)
  h.message(frame, { event: 'onStateChange', info: 1 })
  assert.equal(h.player.command('pause', 1), true)
  h.message(frame, { event: 'onError', info: 101 })
  h.message(frame, { event: 'alreadyInitialized', info: null })
  assert.equal(h.player.command('play', 1), false)
})

test('time-only deliveries are reported independently and commands are constrained', () => {
  const h = harness()
  const frame = h.frame()
  h.player.select(frame, 'https://www.youtube.com/embed/abcdefghijk', 2)
  h.message(frame, { event: 'onReady' })
  h.message(frame, { event: 'infoDelivery', info: { currentTime: 42.25 } })
  assert.equal(h.reports.at(-1).state, -1)
  assert.equal(h.reports.at(-1).currentTime, 42.25)
  assert.ok(Number.isFinite(h.reports.at(-1).timestamp))
  assert.equal(h.player.command('mute', 2), true)
  assert.equal(frame.sent.at(-1).data.func, 'mute')
  assert.equal(h.player.command('seek', 2, 42.25), true)
  assert.deepEqual(frame.sent.at(-1).data.args, [42.25, true])
  assert.equal(h.player.command('seek', 2, Infinity), false)
  assert.equal(h.player.command('seek', 1, 5), false)
  assert.ok(frame.sent.every(item => item.data.channel === 'widget' && item.data.id === 'projector-youtube'))
})

test('state changes extrapolate elapsed time only while playing', () => {
  const originalNow = Date.now
  let now = 100000
  Date.now = () => now
  try {
    const h = harness()
    const frame = h.frame()
    h.player.select(frame, 'https://www.youtube.com/embed/abcdefghijk', 1)
    h.message(frame, { event: 'onReady' })
    h.message(frame, { event: 'infoDelivery', info: { currentTime: 20, playerState: 1 } })
    now += 2000
    h.message(frame, { event: 'onStateChange', info: 2 })
    assert.equal(h.reports.at(-1).currentTime, 22)
    now += 5000
    h.message(frame, { event: 'onStateChange', info: 1 })
    assert.equal(h.reports.at(-1).currentTime, 22)
    assert.equal(h.reports.at(-1).timestamp, now)
    now += 1000
    h.message(frame, { event: 'infoDelivery', info: { currentTime: 24 } })
    assert.equal(h.reports.at(-1).currentTime, 24)
    assert.equal(h.reports.at(-1).state, 1)
  } finally {
    Date.now = originalNow
  }
})

test('speed corrections accept only rates advertised by the selected player', () => {
  const h = harness()
  const frame = h.frame()
  h.player.select(frame, 'https://www.youtube.com/embed/abcdefghijk', 1)
  h.message(frame, { event: 'onReady' })
  assert.equal(h.player.command('rate', 1, 1.25), false)
  h.message(frame, { event: 'infoDelivery', info: { availablePlaybackRates: [0.75, 1, 1.25], currentTime: 1 } })
  assert.deepEqual(h.player.availableRates(), [0.75, 1, 1.25])
  assert.equal(h.player.command('rate', 1, 1.25), true)
  assert.deepEqual(frame.sent.at(-1).data.args, [1.25])
  assert.equal(frame.sent.at(-1).data.func, 'setPlaybackRate')
  assert.equal(h.player.command('rate', 1, 2), false)
})
