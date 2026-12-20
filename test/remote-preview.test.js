const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function fixture(fetch) {
  const elements = new Map()
  let decodeRequests = 0
  const get = id => {
    if (!elements.has(id)) {
      const element = {
        hidden: false, textContent: '', children: [], elements: [], listeners: {},
        addEventListener(name, listener) { this.listeners[name] = listener },
        removeAttribute(name) {
          if (id === 'live-preview' && name === 'src') this.previewSrc = undefined
          else delete this[name]
        },
        setAttribute() {}, replaceChildren(...children) { this.children = children },
        querySelectorAll() { return [] }, focus() {}
      }
      if (id === 'live-preview') Object.defineProperty(element, 'src', {
        get() { return this.previewSrc },
        set(value) { this.previewSrc = value; decodeRequests++ }
      })
      elements.set(id, element)
    }
    return elements.get(id)
  }
  const revoked = []
  let images = 0
  const events = {}
  const context = vm.createContext({
    document: {
      hidden: false, getElementById: get, createElement: () => ({ dataset: {} }),
      addEventListener: (name, handler) => { events[name] = handler }
    },
    window: { addEventListener: (name, handler) => { events[name] = handler } },
    sessionStorage: { getItem: () => 'paired-token', setItem() {}, removeItem() {} },
    URL: {
      createObjectURL: () => `blob:preview-${++images}`,
      revokeObjectURL: url => revoked.push(url)
    },
    fetch, AbortController, performance,
    setTimeout: () => 1, clearTimeout() {}
  })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/remote/remote.js'), 'utf8'), context)
  return { context, get, revoked, events, decodeRequests: () => decodeRequests }
}

const snapshot = { slides: [], live: { type: 'blank', label: 'Blank screen' }, busy: false }
const json = (data, status = 200) => ({ ok: status === 200, status, json: async () => data })
const jpeg = () => ({
  ok: true, headers: { get: () => 'image/jpeg' },
  blob: async () => new Blob(['jpeg'], { type: 'image/jpeg' })
})

test('remote polls authenticated projector images, replaces URLs, and clears them when disconnected', async () => {
  const requests = []
  const { context, get, revoked } = fixture(async (url, options) => {
    requests.push([url, options])
    return url === '/api/state' ? json(snapshot) : jpeg()
  })
  await context.poll()
  assert.equal(get('live-status').textContent, 'Blank screen')
  assert.equal(get('live-preview').src, 'blob:preview-1')
  assert.equal(get('live-preview').hidden, false)
  assert.equal(get('preview-status').textContent, '')
  assert.equal(requests[1][0], '/api/preview')
  assert.ok(requests[1][1].headers.Authorization.endsWith('paired-token'))
  assert.equal(requests[1][1].credentials, 'omit')
  await context.poll()
  assert.equal(get('live-preview').src, 'blob:preview-2')
  assert.deepEqual(revoked, ['blob:preview-1'])
  context.unpair('Pair again')
  assert.equal(get('live-preview').hidden, true)
  assert.equal(get('live-preview').src, undefined)
  assert.deepEqual(revoked, ['blob:preview-1', 'blob:preview-2'])
})

test('preview failures preserve controls and flag stale images; expired sessions unpair', async () => {
  let preview = jpeg()
  const { context, get } = fixture(async url => url === '/api/state' ? json(snapshot) : preview)
  await context.poll()
  preview = json({ error: 'Projector unavailable' }, 500)
  await context.poll()
  assert.equal(get('blank').disabled, false)
  assert.equal(get('live-preview').src, 'blob:preview-1')
  assert.match(get('preview-status').textContent, /outdated.*Projector unavailable/)
  preview = json({ error: 'Pairing required' }, 401)
  await context.poll()
  assert.equal(get('remote').hidden, true)
  assert.equal(get('live-preview').hidden, true)
  assert.equal(get('error').textContent, 'Pairing required')
})

test('commands abort obsolete previews and fetch fresh output; hidden pages stop polling', async () => {
  let release
  let previewRequests = 0
  const { context, get, events, revoked } = fixture(async url => {
    if (url === '/api/state') return json(snapshot)
    if (url === '/api/command') return json({ ok: true })
    previewRequests++
    if (previewRequests === 1) return new Promise(resolve => { release = () => resolve(jpeg()) })
    return jpeg()
  })
  const pending = context.poll()
  while (!release) await new Promise(resolve => setImmediate(resolve))
  await context.command({ action: 'show', slide: 'blank' })
  release()
  await pending
  assert.equal(get('live-preview').src, undefined)
  await context.poll()
  assert.equal(get('live-preview').src, 'blob:preview-1')
  context.document.hidden = true
  events.visibilitychange()
  await context.poll()
  assert.equal(previewRequests, 2)
  assert.match(get('preview-status').textContent, /paused/)
  context.document.hidden = false
  events.visibilitychange()
  await context.poll()
  assert.equal(previewRequests, 3)
  events.pagehide()
  assert.equal(get('live-preview').hidden, true)
  assert.deepEqual(revoked, ['blob:preview-1', 'blob:preview-2'])
})

test('invalid images report an error without disabling slide controls', async () => {
  const { context, get } = fixture(async url => url === '/api/state' ? json(snapshot) : {
    ok: true, headers: { get: () => 'text/html' }
  })

  await context.poll()
  assert.match(get('preview-status').textContent, /invalid preview/)
  assert.equal(get('blank').disabled, false)
})

test('slow image downloads do not block state polling or duplicate preview requests', async () => {
    let states = 0
    let previews = 0
    let release
    const { context, get } = fixture(async url => {
      if (url === '/api/state') { states++; return json(snapshot) }
      previews++
      return new Promise(resolve => { release = () => resolve(jpeg()) })
    })
    const first = context.poll()
    while (!release) await new Promise(resolve => setImmediate(resolve))
    await context.poll()
    assert.equal(states, 2)
    assert.equal(previews, 1)
    assert.equal(get('blank').disabled, false)
    release()
    await first
    assert.equal(get('live-preview').src, 'blob:preview-1')
})

test('three unconditional unchanged previews request three image decodes', async () => {
  let blobs = 0
  const { context, decodeRequests } = fixture(async url => {
    if (url === '/api/state') return json(snapshot)
    return {
      ok: true, status: 200,
      headers: { get: name => name === 'Content-Type' ? 'image/jpeg' : null },
      blob: async () => { blobs++; return new Blob(['jpeg'], { type: 'image/jpeg' }) }
    }
  })
  await context.poll()
  await context.poll()
  await context.poll()
  assert.equal(blobs, 3)
  assert.equal(decodeRequests(), 3)
})

test('unchanged previews retain the blob without decoding, and reset validators on cleanup', async () => {
  let decodes = 0
  let previews = 0
  const validators = []
  const { context, get, events, revoked, decodeRequests } = fixture(async (url, options) => {
    if (url === '/api/state') return json(snapshot)
    validators.push(options.headers['If-None-Match'])
    previews++
    if (previews === 2 || previews === 3) {
      return { ok: false, status: 304, blob: async () => { throw new Error('Unexpected decode') } }
    }
    return {
      ok: true, status: 200,
      headers: { get: name => name === 'Content-Type' ? 'image/jpeg' : '"tag"' },
      blob: async () => { decodes++; return new Blob(['jpeg'], { type: 'image/jpeg' }) }
    }
  })
  await context.poll()
  await context.poll()
  await context.poll()
  assert.equal(decodes, 1)
  assert.equal(decodeRequests(), 1)
  assert.equal(previews, 3)
  assert.deepEqual(validators, [undefined, '"tag"', '"tag"'])
  assert.equal(get('live-preview').src, 'blob:preview-1')
  assert.deepEqual(revoked, [])
  assert.equal(get('preview-status').textContent, '')
  events.pagehide()
  await context.poll()
  assert.equal(validators[3], undefined)
  assert.equal(decodes, 2)
  assert.deepEqual(revoked, ['blob:preview-1'])
  get('live-preview').listeners.error()
  await context.poll()
  assert.equal(validators[4], undefined)
  assert.equal(decodes, 3)
})

test('obsolete conditional results cannot clear paused or newer preview status', async () => {
  let release
  let previews = 0
  const { context, get, events } = fixture(async url => {
    if (url === '/api/state') return json(snapshot)
    if (++previews === 1) return {
      ok: true, status: 200,
      headers: { get: name => name === 'Content-Type' ? 'image/jpeg' : '"tag"' },
      blob: async () => new Blob(['jpeg'], { type: 'image/jpeg' })
    }
    return new Promise(resolve => { release = () => resolve({ ok: false, status: 304 }) })
  })
  await context.poll()
  const pending = context.poll()
  while (!release) await new Promise(resolve => setImmediate(resolve))
  context.document.hidden = true
  events.visibilitychange()
  release()
  await pending
  assert.equal(get('live-preview').src, 'blob:preview-1')
  assert.match(get('preview-status').textContent, /paused/)
})

test('a late 304 cannot hide an image decode failure', async () => {
  let release
  let previews = 0
  const { context, get } = fixture(async url => {
    if (url === '/api/state') return json(snapshot)
    if (++previews === 2) {
      return new Promise(resolve => { release = () => resolve({ ok: false, status: 304 }) })
    }
    return {
      ok: true, status: 200,
      headers: { get: name => name === 'Content-Type' ? 'image/jpeg' : '"tag"' },
      blob: async () => new Blob(['jpeg'], { type: 'image/jpeg' })
    }
  })
  await context.poll()
  const pending = context.poll()
  while (!release) await new Promise(resolve => setImmediate(resolve))
  get('live-preview').listeners.error()
  release()
  await pending
  assert.equal(get('live-preview').hidden, true)
  assert.match(get('preview-status').textContent, /Unable to display/)
  await context.poll()
  assert.equal(get('live-preview').src, 'blob:preview-2')
})
