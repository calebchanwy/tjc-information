const http = require('node:http')
const os = require('node:os')
const { isIPv4 } = require('node:net')
const { createHash, randomInt, randomBytes, timingSafeEqual } = require('node:crypto')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')

const BODY_LIMIT = 4096
const SESSION_LIMIT = 8
const SESSION_AGE = 12 * 60 * 60 * 1000
const QUEUE_LIMIT = 8
const endpoints = new Map([
  ['/', ['remote/index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['remote/index.html', 'text/html; charset=utf-8']],
  ['/remote.js', ['remote/remote.js', 'text/javascript; charset=utf-8']],
  ['/youtube-projector.js', ['youtube-projector.js', 'text/javascript; charset=utf-8']],
  ['/remote.css', ['remote/remote.css', 'text/css; charset=utf-8']]
])

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function isLanPeer(address) {
  if (!isIPv4(address)) return false
  const [a, b] = address.split('.').map(Number)
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

function rateLimiter(windowMs, globalLimit, keyLimit) {
  let resetAt = 0
  let total = 0
  const counts = new Map()
  return key => {
    const now = performance.now()
    if (now >= resetAt) {
      resetAt = now + windowMs
      total = 0
      counts.clear()
    }
    const count = counts.get(key) || 0
    if (count >= keyLimit || total >= globalLimit) return Math.ceil((resetAt - now) / 1000)
    counts.set(key, count + 1)
    total++
    return 0
  }
}

function enforceRate(res, retryAfter, message) {
  if (!retryAfter) return
  res.setHeader('Retry-After', retryAfter)
  throw new RequestError(429, message)
}

async function readJson(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) {
    throw new RequestError(415, 'Expected application/json.')
  }
  if (Number(req.headers['content-length']) > BODY_LIMIT) {
    throw new RequestError(413, 'Request body exceeds 4 KB.')
  }
  const bytes = await new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('error', () => reject(new RequestError(400, 'Request body was interrupted.')))
    req.on('data', chunk => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        req.pause()
        reject(new RequestError(413, 'Request body exceeds 4 KB.'))
      } else {
        chunks.push(chunk)
      }
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
  })
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new RequestError(400, 'Invalid JSON body.')
  }
}

const isRecord = value => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const isSlideId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value)
const isPositiveInteger = value => Number.isSafeInteger(value) && value > 0
// The wall clock covers sleep; the monotonic clock covers backward clock adjustments.
const sessionExpired = session => !session || Date.now() >= session.wall || performance.now() >= session.monotonic

function validateCommand(body) {
  if (isRecord(body) && Object.keys(body).length === 3 && body.action === 'youtube' &&
      ['play', 'pause'].includes(body.playback) && Number.isSafeInteger(body.generation) && body.generation >= 0) {
    return { action: 'youtube', playback: body.playback, generation: body.generation }
  }
  if (isRecord(body) && Object.keys(body).length === 2) {
    if (body.action === 'show' && isSlideId(body.slide)) return { action: 'show', slide: body.slide }
    if (body.action === 'pdf' && isPositiveInteger(body.page)) return { action: 'pdf', page: body.page }
    if (body.action === 'google' &&
        (body.direction === 'previous' || body.direction === 'next' || isPositiveInteger(body.direction))) {
      return { action: 'google', direction: body.direction }
    }
  }
  throw new RequestError(400, 'Invalid remote command.')
}

function projectState(state) {
  const live = state.live
  const youtube = live?.youtube
  const url = youtube && URL.canParse(youtube.url) ? new URL(youtube.url) : null
  const player = youtube?.player
  const validYouTube = url?.protocol === 'https:' &&
    ['www.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname) && /^\/embed\/[\w-]{11}$/.test(url.pathname) &&
    Number.isSafeInteger(youtube.generation) && youtube.generation >= 0 && typeof player?.ready === 'boolean' &&
    [-1, 0, 1, 2, 3, 5].includes(player.state) && [null, 'timeout', 2, 5, 100, 101, 150, 153].includes(player.error)
  return {
    slides: state.slides.map(({ id, label }) => ({ id, label })),
    live: live ? {
      type: live.type,
      label: live.label,
      ...(isPositiveInteger(live.pdfPage) && { pdfPage: live.pdfPage }),
      ...(isPositiveInteger(live.pdfPages) && { pdfPages: live.pdfPages }),
      googleSlides: live.googleSlides === true,
      ...(validYouTube && { youtube: {
        url: url.href, generation: youtube.generation,
        player: { ready: player.ready, state: player.state, error: player.error,
          currentTime: Number.isFinite(player.currentTime) && player.currentTime >= 0 ? player.currentTime : null,
          timestamp: Number.isFinite(player.timestamp) && player.timestamp >= 0 ? player.timestamp : null }
      } })
    } : null,
    busy: state.busy === true,
    ...(validYouTube && { serverTime: Date.now() })
  }
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

function createRemoteControlServer({ getState, getPreview, execute, logger = console }) {
  let active
  let lifecycle = Promise.resolve()
  let commandTail = Promise.resolve()
  let queued = 0

  function serialize(operation) {
    const next = lifecycle.then(operation)
    lifecycle = next.catch(() => {})
    return next
  }

  function status() {
    return active ? {
      enabled: true, urls: [...active.urls], code: active.code,
      qrCodes: active.qrCodes.map(item => ({ ...item }))
    } : { enabled: false }
  }

  function requireSession(context, token) {
    if (active !== context || sessionExpired(context.sessions.get(token))) {
      context.sessions.delete(token)
      throw new RequestError(401, 'Pairing required. Enter the code from the desktop.')
    }
  }

  async function handle(context, req, res) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src blob:; connect-src 'self'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    if (active !== context) throw new RequestError(503, 'Remote control is disabled.')
    const peer = req.socket.remoteAddress
    if (!isLanPeer(peer)) throw new RequestError(403, 'Remote control is available only on the local network.')

    const host = req.headers.host
    if (!context.hosts.has(host) && host !== `${req.socket.localAddress}:${context.port}`) {
      throw new RequestError(403, 'Invalid Host.')
    }
    const isPair = req.url === '/api/pair'
    const isCommand = req.url === '/api/command'
    const isState = req.url === '/api/state'
    const isPreview = req.url === '/api/preview'
    const asset = endpoints.get(req.url)
    if (!asset && !isPair && !isCommand && !isState && !isPreview) throw new RequestError(404, 'Not found.')
    const method = isPair || isCommand ? 'POST' : 'GET'
    if (req.method !== method) {
      res.setHeader('Allow', method)
      throw new RequestError(405, 'Method not allowed.')
    }
    if (method === 'POST' && req.headers.origin !== `http://${host}`) {
      throw new RequestError(403, 'A same-origin request is required.')
    }

    if (asset) {
      const [name, type] = asset
      const data = await readFile(join(__dirname, name))
      res.writeHead(200, { 'Content-Type': type })
      res.end(data)
      return
    }
    if (isPair) {
      enforceRate(res, context.pairRate(peer), 'Too many pairing attempts. Try again shortly.')
      const body = await readJson(req)
      if (!isRecord(body) || Object.keys(body).length !== 1 || typeof body.code !== 'string' || body.code.length !== 6 ||
          !/^[0-9]{6}$/.test(body.code)) {
        throw new RequestError(400, 'Enter a six-digit pairing code.')
      }
      if (!timingSafeEqual(Buffer.from(body.code), Buffer.from(context.code))) {
        throw new RequestError(401, 'Incorrect pairing code.')
      }
      if (active !== context) throw new RequestError(503, 'Remote control is disabled.')
      for (const [token, session] of context.sessions) {
        if (sessionExpired(session)) context.sessions.delete(token)
      }
      if (context.sessions.size >= SESSION_LIMIT) {
        throw new RequestError(429, 'Too many paired sessions. Restart remote control on the desktop to clear them.')
      }
      const token = randomBytes(32).toString('base64url')
      context.sessions.set(token, { wall: Date.now() + SESSION_AGE, monotonic: performance.now() + SESSION_AGE })
      return sendJson(res, 200, { token })
    }

    const token = /^Bearer ([\w-]{43})$/i.exec(req.headers.authorization || '')?.[1]
    requireSession(context, token)
    if (isPreview) {
      enforceRate(res, context.previewRate(token), 'Too many preview requests. Try again shortly.')
      if (!getPreview) throw new RequestError(503, 'Live preview is unavailable.')
      let image = context.preview
      if (!context.preview || performance.now() - context.previewAt >= 750) {
        context.previewRequest ??= Promise.resolve().then(getPreview).then(image => {
          if (!Buffer.isBuffer(image) || !image.length) throw new Error('Projector returned an empty preview.')
          context.preview = image
          context.previewTag = `"${createHash('sha256').update(image).digest('base64url')}"`
          context.previewAt = performance.now()
          return image
        }).finally(() => { context.previewRequest = null })
        image = await context.previewRequest
      }
      requireSession(context, token)
      const etag = context.previewTag
      const matches = (req.headers['if-none-match'] || '').split(',')
        .some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag)
      if (matches) {
        res.writeHead(304, { ETag: etag })
        res.end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', ETag: etag })
      res.end(image)
      return
    }
    if (isState) {
      // Share a concurrent snapshot rather than flooding the desktop with identical IPC requests.
      context.stateRequest ??= Promise.resolve().then(getState).then(projectState)
        .finally(() => { context.stateRequest = null })
      return sendJson(res, 200, await context.stateRequest)
    }
    enforceRate(res, context.commandRate(token), 'Too many commands. Try again shortly.')
    const command = validateCommand(await readJson(req))
    requireSession(context, token)
    if (queued >= QUEUE_LIMIT) throw new RequestError(429, 'The command queue is full. Try again shortly.')
    queued++
    const operation = commandTail.then(() => {
      // Recheck the listener instance as well as the token: stop revokes all queued work,
      // including work that reaches the front after a new listener has started.
      requireSession(context, token)
      if (!res.destroyed) return execute(command)
      throw new RequestError(408, 'Command request was closed before execution.')
    }).finally(() => { queued-- })
    commandTail = operation.catch(() => {})
    const result = await operation
    context.preview = null
    if (result?.ok !== true) {
      throw new RequestError(409, typeof result?.error === 'string' && result.error
        ? result.error.slice(0, 512) : 'The desktop rejected the command.')
    }
    sendJson(res, 200, { ok: true })
  }

  function start() {
    return serialize(async () => {
      if (active) return status()
      const addresses = [...new Set(Object.values(os.networkInterfaces()).flat()
        .filter(entry => entry && (entry.family === 'IPv4' || entry.family === 4) &&
          !entry.internal && isIPv4(entry.address))
        .map(entry => entry.address))]
      const QRCode = require('qrcode')
      const context = {
        code: String(randomInt(1000000)).padStart(6, '0'),
        sessions: new Map(),
        previewRate: rateLimiter(10000, 120, 20),
        pairRate: rateLimiter(60000, 30, 10),
        commandRate: rateLimiter(10000, 40, 12)
      }
      const server = http.createServer({
        requestTimeout: 15000, headersTimeout: 5000, connectionsCheckingInterval: 1000
      }, (req, res) => {
        handle(context, req, res).catch(error => {
          if (!(error instanceof RequestError)) logger.error('Remote control request failed', error)
          if (res.destroyed) return
          if (!req.complete || error.status === 413) res.setHeader('Connection', 'close')
          if (error instanceof RequestError) sendJson(res, error.status, { ok: false, error: error.message })
          else sendJson(res, 500, { ok: false, error: 'Remote control could not reach the desktop. Try again.' })
        })
      })
      server.maxConnections = 64
      server.setTimeout(30000)
      context.server = server
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '0.0.0.0', () => {
          server.removeListener('error', reject)
          resolve()
        })
      })
      server.on('error', error => logger.error('Remote control server failed', error))
      context.port = server.address().port
      context.urls = addresses.map(address => `http://${address}:${context.port}`)
      try {
        context.qrCodes = await Promise.all(context.urls.map(async url => ({
          url, image: await QRCode.toDataURL(url, { width: 240, margin: 4, errorCorrectionLevel: 'M' })
        })))
      } catch (error) {
        await new Promise(resolve => server.close(resolve))
        throw error
      }
      context.hosts = new Set([...addresses, 'localhost', '127.0.0.1'].map(address => `${address}:${context.port}`))
      active = context
      return status()
    })
  }

  function stop() {
    return serialize(async () => {
      if (!active) return status()
      const { server, sessions } = active
      active = undefined
      sessions.clear()
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve())
        server.closeAllConnections()
      })
      return status()
    })
  }

  return { start, stop, status }
}

module.exports = { createRemoteControlServer }
