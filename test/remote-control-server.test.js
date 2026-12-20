const assert = require('node:assert/strict')
const http = require('node:http')
const os = require('node:os')
const { test } = require('node:test')
const { createRemoteControlServer } = require('../src/remote-control-server')

const state = {
  slides: [{ id: 'custom-1', label: 'Custom slide', draft: 'private draft' }],
  live: { type: 'pdf', label: 'PDF document', pdfPage: 1, pdfPages: 4, googleSlides: false, pdfPath: '/private/file.pdf' },
  busy: false,
  filename: 'file.pdf'
}

function fixture(t, callbacks = {}) {
  t.mock.method(os, 'networkInterfaces', () => ({
    lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    lan: [
      { address: '192.168.10.20', family: 'IPv4', internal: false },
      { address: '192.168.10.20', family: 'IPv4', internal: false },
      { address: 'fe80::1', family: 'IPv6', internal: false }
    ]
  }))
  const server = createRemoteControlServer({
    getState: async () => state,
    execute: async () => ({ ok: true }),
    ...callbacks
  })
  t.after(() => server.stop())
  return server
}

function request(started, path, { method = 'GET', headers = {}, body, token, chunks } = {}) {
  const { port } = new URL(started.urls[0])
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1', port, path, method, agent: false,
      headers: {
        ...(method === 'POST' && { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...headers
      }
    }, res => {
      res.setEncoding('utf8')
      let text = ''
      res.on('data', data => { text += data })
      res.on('error', reject)
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: res.headers['content-type']?.startsWith('application/json') ? JSON.parse(text) : text
      }))
    })
    req.on('error', reject)
    req.setTimeout(3000, () => req.destroy(new Error('HTTP test request timed out')))
    if (chunks) for (const chunk of chunks) req.write(chunk)
    req.end(body === undefined || typeof body === 'string' ? body : JSON.stringify(body))
  })
}

const pair = (started, code = started.code) => request(started, '/api/pair', { method: 'POST', body: { code } })
const command = (started, token, body) => request(started, '/api/command', { method: 'POST', token, body })

async function pairedToken(started) {
  const result = await pair(started)
  assert.equal(result.status, 200)
  return result.body.token
}

test('YouTube state and commands are paired, allowlisted and generation scoped', async t => {
  const calls = []
  const server = fixture(t, {
    getState: async () => ({ ...state, live: { type: 'custom-1', label: 'Video', youtube: {
      url: 'https://www.youtube.com/embed/abcdefghijk', generation: 3, secret: 'omit',
      player: { ready: true, state: 1, error: null, currentTime: 12, timestamp: 1234, secret: 'omit' }
    } } }),
    execute: async body => { calls.push(body); return { ok: true } }
  })
  const started = await server.start()
  assert.equal((await command(started, '', { action: 'youtube', playback: 'pause', generation: 3 })).status, 401)
  const token = await pairedToken(started)
  const result = await request(started, '/api/state', { token })
  assert.equal(result.body.live.youtube.generation, 3)
  assert.equal(result.body.live.youtube.player.currentTime, 12)
  assert.equal(result.body.live.youtube.secret, undefined)
  assert.equal(result.body.live.youtube.player.secret, undefined)
  assert.ok(Number.isFinite(result.body.serverTime))
  for (const body of [
    { action: 'youtube', playback: 'seek', generation: 3 },
    { action: 'youtube', playback: 'play' },
    { action: 'youtube', playback: 'play', generation: -1 },
    { action: 'youtube', playback: 'play', generation: 3, url: 'arbitrary' }
  ]) assert.equal((await command(started, token, body)).status, 400)
  assert.equal((await command(started, token, { action: 'youtube', playback: 'pause', generation: 3 })).status, 200)
  assert.deepEqual(calls, [{ action: 'youtube', playback: 'pause', generation: 3 }])
  const script = await request(started, '/youtube-projector.js')
  assert.equal(script.status, 200)
  assert.equal(script.headers['referrer-policy'], 'strict-origin-when-cross-origin')
  assert.match(script.body, /youtubeSyncCorrection/)
  assert.match(script.headers['content-security-policy'], /frame-src https:\/\/www.youtube.com https:\/\/www.youtube-nocookie.com;/)
})

test('listener is opt-in, lists LAN IPv4 URLs, and closes and invalidates sessions on stop', async t => {
  const server = fixture(t)
  assert.deepEqual(server.status(), { enabled: false })
  assert.deepEqual(await server.stop(), { enabled: false })
  const started = await server.start()
  assert.match(started.urls[0], /^http:\/\/192\.168\.10\.20:[1-9]\d*$/)
  assert.equal(started.urls.length, 1)
  assert.equal(started.qrCodes.length, 1)
  assert.equal(started.qrCodes[0].url, started.urls[0])
  assert.match(started.qrCodes[0].image, /^data:image\/png;base64,/)
  const expectedQR = await require('qrcode').toDataURL(started.urls[0], {
    width: 240, margin: 4, errorCorrectionLevel: 'M'
  })
  assert.equal(started.qrCodes[0].image, expectedQR)
  assert.match(started.code, /^\d{6}$/)
  assert.deepEqual(server.status(), started)
  assert.deepEqual(await server.start(), started)
  const oldToken = await pairedToken(started)
  assert.deepEqual(await server.stop(), { enabled: false })
  assert.deepEqual(server.status(), { enabled: false })
  await assert.rejects(request(started, '/'), { code: 'ECONNREFUSED' })
  const restarted = await server.start()
  assert.match(restarted.code, /^\d{6}$/)
  assert.equal((await request(restarted, '/api/state', { token: oldToken })).status, 401)
})

test('pairing grants a bearer token; state omits draft and file fields', async t => {
  const server = fixture(t)
  const started = await server.start()
  const wrongCode = started.code === '000000' ? '000001' : '000000'
  assert.equal((await pair(started, wrongCode)).status, 401)
  assert.equal((await pair(started, 123456)).status, 400)
  assert.equal((await request(started, '/api/state')).status, 401)
  assert.equal((await command(started, '', { action: 'show', slide: 'blank' })).status, 401)
  const result = await pair(started)
  assert.equal(result.status, 200)
  assert.equal(result.headers['set-cookie'], undefined)
  assert.equal(result.headers['cache-control'], 'no-store')
  const { token } = result.body
  assert.equal(Buffer.from(token, 'base64url').length, 32)
  assert.equal((await request(started, `/api/state?token=${token}`)).status, 404)
  assert.equal((await request(started, '/api/state', { headers: { Cookie: `token=${token}` } })).status, 401)
  const snapshot = await request(started, '/api/state', { token })
  assert.equal(snapshot.status, 200)
  assert.deepEqual(snapshot.body, {
    slides: [{ id: 'custom-1', label: 'Custom slide' }],
    live: { type: 'pdf', label: 'PDF document', pdfPage: 1, pdfPages: 4, googleSlides: false },
    busy: false
  })
})

test('QR generation is local, encodes addresses only, and failures leave remote disabled', async t => {
  const qr = require('qrcode')
  const server = fixture(t)
  const encoded = []
  t.mock.method(qr, 'toDataURL', async (url, options) => {
    encoded.push(url)
    assert.equal(new URL(url).pathname, '/')
    assert.equal(new URL(url).search, '')
    assert.equal(options.margin, 4)
    throw new Error('QR generation failed')
  })
  await assert.rejects(server.start(), /QR generation failed/)
  assert.deepEqual(server.status(), { enabled: false })
  assert.equal(encoded.length, 1)
})

test('live preview requires pairing, shares captures, expires cache and refreshes after commands', async t => {
  let captures = 0
  let finish
  const server = fixture(t, {
    getPreview: () => {
      captures++
      return new Promise(resolve => { finish = () => resolve(Buffer.from(`jpeg-${captures}`)) })
    }
  })
  const started = await server.start()
  assert.equal((await request(started, '/api/preview')).status, 401)
  assert.equal(captures, 0)
  const token = await pairedToken(started)
  const pending = [request(started, '/api/preview', { token }), request(started, '/api/preview', { token })]
  while (!finish) await new Promise(resolve => setImmediate(resolve))
  finish()
  for (const preview of await Promise.all(pending)) {
    assert.equal(preview.status, 200)
    assert.equal(preview.body, 'jpeg-1')
    assert.equal(preview.headers['content-type'], 'image/jpeg')
    assert.equal(preview.headers['cache-control'], 'no-store')
    assert.match(preview.headers['content-security-policy'], /img-src blob:/)
  }
  assert.equal(captures, 1)
  assert.equal((await request(started, '/api/preview', { token })).body, 'jpeg-1')
  assert.equal(captures, 1)
  await new Promise(resolve => setTimeout(resolve, 800))
  finish = null
  const refreshed = request(started, '/api/preview', { token })
  while (!finish) await new Promise(resolve => setImmediate(resolve))
  finish()
  assert.equal((await refreshed).body, 'jpeg-2')
  await command(started, token, { action: 'show', slide: 'blank' })
  finish = null
  const changed = request(started, '/api/preview', { token })
  while (!finish) await new Promise(resolve => setImmediate(resolve))
  finish()
  assert.equal((await changed).body, 'jpeg-3')
  await server.stop()
  const restarted = await server.start()
  assert.equal((await request(restarted, '/api/preview', { token })).status, 401)
})

test('conditional previews retain capture cadence, transfer no unchanged JPEG bytes, and enforce access and limits', async t => {
  let captures = 0
  let fail = false
  let image = Buffer.from('unchanged-jpeg')
  const server = fixture(t, {
    getPreview: async () => {
      captures++
      if (fail) throw new Error('Capture failed')
      return image
    },
    logger: { error() {} }
  })
  const started = await server.start()
  const token = await pairedToken(started)
  const first = await request(started, '/api/preview', { token })
  const etag = first.headers.etag
  assert.equal(first.status, 200)
  assert.match(etag, /^"[^"]+"$/)
  const baselineSecond = await request(started, '/api/preview', { token })
  const baselineThird = await request(started, '/api/preview', { token })
  assert.equal(baselineSecond.status, 200)
  assert.equal(baselineThird.status, 200)
  assert.equal([first, baselineSecond, baselineThird].reduce((sum, item) => sum + Buffer.byteLength(item.body), 0), 42)
  assert.equal((await request(started, '/api/preview', { headers: { 'If-None-Match': etag } })).status, 401)
  assert.equal((await request(started, '/api/preview', {
    token, headers: { Host: 'attacker.example', 'If-None-Match': etag }
  })).status, 403)
  const second = await request(started, '/api/preview', { token, headers: { 'If-None-Match': `W/${etag}` } })
  assert.equal(second.status, 304)
  assert.equal(second.body, '')
  assert.equal(second.headers.etag, etag)
  assert.equal(second.headers['cache-control'], 'no-store')
  await new Promise(resolve => setTimeout(resolve, 800))
  const third = await request(started, '/api/preview', { token, headers: { 'If-None-Match': `"other", ${etag}` } })
  assert.equal(third.status, 304)
  assert.equal(captures, 2)
  assert.equal(Buffer.byteLength(first.body) + Buffer.byteLength(second.body) + Buffer.byteLength(third.body), 14)
  image = Buffer.from('changed-jpeg')
  await command(started, token, { action: 'show', slide: 'blank' })
  const changed = await request(started, '/api/preview', { token, headers: { 'If-None-Match': etag } })
  assert.equal(changed.status, 200)
  assert.equal(changed.body, 'changed-jpeg')
  assert.notEqual(changed.headers.etag, etag)
  fail = true
  await command(started, token, { action: 'show', slide: 'blank' })
  assert.equal((await request(started, '/api/preview', {
    token, headers: { 'If-None-Match': changed.headers.etag }
  })).status, 500)
  let response
  for (let i = 0; i < 20; i++) {
    response = await request(started, '/api/preview', { token, headers: { 'If-None-Match': '*' } })
    if (response.status === 429) break
  }
  assert.equal(response.status, 429)
})

test('preview errors are explicit, retryable, and do not prevent live controls', async t => {
  let fail = true
  const server = fixture(t, {
    getPreview: async () => {
      if (fail) throw new Error('Projector closed')
      return Buffer.from('jpeg')
    },
    logger: { error() {} }
  })
  const started = await server.start()
  const token = await pairedToken(started)
  assert.equal((await request(started, '/api/preview', { token })).status, 500)
  assert.equal((await command(started, token, { action: 'show', slide: 'blank' })).status, 200)
  fail = false
  assert.equal((await request(started, '/api/preview', { token })).body, 'jpeg')
  for (let index = 0; index < 19; index++) await request(started, '/api/preview', { token })
  assert.equal((await request(started, '/api/preview', { token })).status, 429)
})

test('rejects mismatched Host and mutation Origin; serves only the named assets', async t => {
  const server = fixture(t, { getState: async () => ({ slides: [], live: null, busy: false }) })
  const started = await server.start()
  assert.equal((await request(started, '/api/status')).status, 404)
  assert.equal((await request(started, '/api/state')).status, 401)
  const { host, port } = new URL(started.urls[0])
  for (const allowedHost of [host, `localhost:${port}`, `127.0.0.1:${port}`]) {
    const page = await request(started, '/', { headers: { Host: allowedHost } })
    assert.equal(page.status, 200)
    assert.match(page.body, /Live Remote/)
    assert.ok(!page.body.includes(started.code))
    assert.match(page.headers['content-security-policy'], /script-src 'self'/)
    assert.match(page.headers['content-security-policy'], /connect-src 'self'/)
    assert.equal(page.headers['access-control-allow-origin'], undefined)
  }
  for (const deniedHost of [`external.example:${port}`, '127.0.0.1:0', `localhost.:${port}`]) {
    assert.equal((await request(started, '/', { headers: { Host: deniedHost } })).status, 403)
  }
  for (const path of ['/index.html', '/remote.js', '/remote.css']) {
    assert.equal((await request(started, path)).status, 200)
  }
  for (const path of ['/remote/', '/node_modules/', '/../package.json', '/%69ndex.html']) {
    assert.equal((await request(started, path)).status, 404)
  }
  for (const origin of ['', 'null', `http://${host}`, `https://127.0.0.1:${port}`, `http://external.example:${port}`]) {
    const reply = await request(started, '/api/pair', { method: 'POST', headers: { Origin: origin }, body: { code: started.code } })
    assert.equal(reply.status, 403)
    assert.equal(reply.headers['access-control-allow-origin'], undefined)
  }
  const token = await pairedToken(started)
  assert.equal((await request(started, '/api/command', {
    method: 'POST', token, headers: { Origin: 'null' }, body: { action: 'show', slide: 'blank' }
  })).status, 403)
  assert.equal((await request(started, '/api/pair', { method: 'OPTIONS' })).status, 405)
  assert.deepEqual((await request(started, '/api/state', { token })).body, { slides: [], live: null, busy: false })
})

test('enforces JSON body limits and strict command shapes without invoking the desktop', async t => {
  const executed = []
  const server = fixture(t, { execute: async val => { executed.push(val); return { ok: true } } })
  const started = await server.start()
  const token = await pairedToken(started)
  const prefix = '{"action":"show","slide":"blank"}'
  const padding = ' '.repeat(4096 - prefix.length)
  for (const options of [{ headers: { 'Content-Length': 4097 }, body: prefix + padding + ' ' },
    { chunks: [prefix, padding, ' '] }]) {
    assert.equal((await request(started, '/api/command', { method: 'POST', token, ...options })).status, 413)
  }
  assert.equal((await request(started, '/api/command', {
    method: 'POST', token, headers: { 'Content-Type': 'text/plain' }, body: prefix
  })).status, 415)
  for (const bad of ['{', 'null', [], { action: 'show', slide: '../blank' }, { action: 'show', slide: 'blank', extra: true },
    { action: 'pdf', page: 0 }, { action: 'pdf', page: 9007199254740992 },
    { action: 'google', direction: '2' }, { action: 'unknown', slide: 'blank' }]) {
    assert.equal((await command(started, token, bad)).status, 400)
  }
  assert.deepEqual(executed, [])
  assert.equal((await command(started, token, prefix + padding)).status, 429)
  const anotherToken = await pairedToken(started)
  assert.equal((await command(started, anotherToken, prefix + padding)).status, 200)
  for (const valid of [{ action: 'show', slide: 'custom-1' }, { action: 'pdf', page: 4 },
    { action: 'google', direction: 'previous' }, { action: 'google', direction: 'next' }, { action: 'google', direction: 3 }]) {
    assert.deepEqual((await command(started, anotherToken, valid)).body, { ok: true })
    assert.deepEqual(executed.at(-1), valid)
  }
})

test('pairing rate recovers and sessions are bounded and expire after twelve hours', async t => {
  let now = 100
  let wall = 100
  t.mock.method(performance, 'now', () => now)
  t.mock.method(Date, 'now', () => wall)
  const server = fixture(t)
  const started = await server.start()
  const tokens = []
  for (let i = 0; i < 8; i++) tokens.push(await pairedToken(started))
  assert.equal(new Set(tokens).size, 8)
  assert.match((await pair(started)).body.error, /too many paired sessions/i)
  assert.equal((await pair(started)).status, 429)
  const limited = await pair(started)
  assert.equal(limited.status, 429)
  assert.equal(limited.headers['retry-after'], '60')
  now += 60_000
  assert.match((await pair(started)).body.error, /too many paired sessions/i)
  now = 100 + 12 * 60 * 60 * 1000 - 1
  assert.equal((await request(started, '/api/state', { token: tokens[0] })).status, 200)
  now++
  assert.equal((await request(started, '/api/state', { token: tokens[0] })).status, 401)
  const newToken = await pairedToken(started)
  wall += 12 * 60 * 60 * 1000
  assert.equal((await request(started, '/api/state', { token: newToken })).status, 401)
})

test('command limits apply across sessions and reset; desktop rejections are explicit', async t => {
  let now = 100
  t.mock.method(performance, 'now', () => now)
  const server = fixture(t, { execute: async () => ({ ok: false, error: 'Output is busy.' }) })
  const started = await server.start()
  const tokens = await Promise.all(Array.from({ length: 5 }, () => pairedToken(started)))
  const show = token => command(started, token, { action: 'show', slide: 'blank' })
  for (const token of tokens.slice(0, 3)) {
    for (let i = 0; i < 12; i++) {
      const result = await show(token)
      assert.equal(result.status, 409)
      assert.deepEqual(result.body, { ok: false, error: 'Output is busy.' })
    }
    const limited = await show(token)
    assert.equal(limited.status, 429)
    assert.equal(limited.headers['retry-after'], '10')
  }
  for (let i = 0; i < 4; i++) assert.equal((await show(tokens[3])).status, 409)
  assert.equal((await show(tokens[4])).status, 429)
  now += 10_000
  assert.equal((await show(tokens[4])).status, 409)
})

test('command queue caps pending work and never executes commands in parallel', { timeout: 5000 }, async t => {
  const firstStarted = Promise.withResolvers()
  const release = Promise.withResolvers()
  const overflow = Promise.withResolvers()
  const executed = []
  let rejected = 0
  let inFlight = 0
  let maxInFlight = 0
  const server = fixture(t, {
    execute: async ({ page }) => {
      executed.push(page)
      maxInFlight = Math.max(maxInFlight, ++inFlight)
      firstStarted.resolve()
      await release.promise
      inFlight--
      return { ok: true }
    }
  })
  const started = await server.start()
  const token = await pairedToken(started)
  const go = page => command(started, token, { action: 'pdf', page })
  const first = go(1)
  await firstStarted.promise
  const concurrent = Array.from({ length: 9 }, (_, i) => go(i + 2).then(result => {
    if (result.status === 429 && ++rejected === 2) overflow.resolve()
    return result.status
  }))
  const results = Promise.all(concurrent)
  try {
    await Promise.race([overflow.promise, results])
    assert.deepEqual(executed, [1])
  } finally {
    release.resolve()
  }
  assert.equal((await first).status, 200)
  assert.deepEqual((await results).sort(), [200, 200, 200, 200, 200, 200, 200, 429, 429])
  assert.equal(maxInFlight, 1)
})

test('stopping revokes queued commands even when a new listener starts before the in-flight command finishes', { timeout: 5000 }, async t => {
  const firstStarted = Promise.withResolvers()
  const release = Promise.withResolvers()
  const queueFull = Promise.withResolvers()
  const executed = []
  const server = fixture(t, {
    execute: async ({ page }) => {
      executed.push(page)
      if (page === 1) {
        firstStarted.resolve()
        await release.promise
      }
      return { ok: true }
    }
  })
  const started = await server.start()
  const oldToken = await pairedToken(started)
  const go = (listener, token, page) => command(listener, token, { action: 'pdf', page })
  const first = go(started, oldToken, 1).catch(error => error.code)
  await firstStarted.promise
  const stoppedRequests = Promise.all(Array.from({ length: 8 }, (_, i) =>
    go(started, oldToken, i + 2).then(result => {
      if (result.status === 429) queueFull.resolve()
      return result.status
    }, error => error.code)))
  let restarted, newToken
  try {
    await Promise.race([queueFull.promise, stoppedRequests])
    assert.deepEqual(executed, [1])
    assert.deepEqual(await server.stop(), { enabled: false })
    restarted = await server.start()
    assert.equal((await go(restarted, oldToken, 10)).status, 401)
    newToken = await pairedToken(restarted)
  } finally {
    release.resolve()
  }
  assert.equal(await first, 'ECONNRESET')
  const oldResults = await stoppedRequests
  assert.equal(oldResults.filter(result => result === 429).length, 1)
  assert.ok(oldResults.every(result => result === 429 || result === 'ECONNRESET'))
  assert.equal((await go(restarted, newToken, 11)).status, 200)
  assert.deepEqual(executed, [1, 11])
})
