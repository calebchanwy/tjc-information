const byId = id => document.getElementById(id)
const tokenKey = 'live-remote-token'
const errorMessage = byId('error')
const connectionError = byId('connection-error')
const blank = byId('blank')
const slides = byId('slides')
const liveStatus = byId('live-status')
const pdfControls = byId('pdf-controls')
const pdfPrev = byId('pdf-prev')
const pdfNext = byId('pdf-next')
const pdfPage = byId('pdf-page')
const googleControls = byId('google-controls')
const googleSlide = byId('google-slide')
const livePreview = byId('live-preview')
const previewStatus = byId('preview-status')
const youtubeFrame = byId('youtube-preview')
const youtubeControls = byId('youtube-controls')
const youtubeStatus = byId('youtube-status')
let youtubeState = null
let youtubeTarget = null
let youtubeMuted = false
let youtubeRate = 1
let youtubeLastSeek = 0
let youtubeCommand = null
let youtubePending = null
const youtubePlayer = window.createYouTubeProjector({
  window, setTimeout, clearTimeout,
  report: player => {
    if (!youtubeTarget || player.generation !== youtubeTarget.generation || !token || document.hidden) return
    youtubeState = player
    if (!player.ready) youtubeMuted = false
    if (player.ready && !player.error && !youtubeMuted) youtubeMuted = youtubePlayer.command('mute', player.generation)
    syncYouTube()
    updateYouTubePreviewStatus()
  }
})

function updateYouTubePreviewStatus() {
  if (!youtubeTarget) return
  previewStatus.textContent = youtubeState?.error === 153
    ? 'YouTube could not identify this remote page (error 153). Reload the remote using the desktop link and allow referrers for YouTube in your browser.'
    : youtubeState?.error ? `YouTube preview error: ${youtubeState.error}. Projector playback controls still work.`
      : !youtubeState?.ready ? 'Loading YouTube preview...' : ''
}

function releaseYouTube() {
  youtubePlayer.select(null, null, null)
  youtubeFrame.removeAttribute('src')
  youtubeFrame.hidden = true
  youtubeTarget = null
  youtubeState = null
  youtubeMuted = false
  youtubeRate = 1
  youtubeLastSeek = 0
  youtubeCommand = null
  youtubePending = null
}

function playerTime(player, rate = 1) {
  if (!Number.isFinite(player?.currentTime) || player.currentTime < 0 || !Number.isFinite(player.timestamp)) return null
  const elapsed = Math.max(0, Date.now() - player.timestamp)
  if (player.state === 1 && elapsed > 5000) return null
  return player.currentTime + (player.state === 1 ? elapsed / 1000 * rate : 0)
}

function syncYouTube(override = null) {
  const target = state?.live?.youtube
  const projector = target?.player
  if (!token || document.hidden || (!override && needsSnapshot) || !youtubeTarget ||
      target?.generation !== youtubeTarget.generation || !projector?.ready || projector.error ||
      (!override && projector.state === 3) || !youtubeState?.ready || youtubeState.error ||
      youtubeState.state === 3 || youtubeState.generation !== target.generation) return
  const now = Date.now()
  if (youtubePending && (now > youtubePending.until || projector.state === (youtubePending.action === 'play' ? 1 : 2))) youtubePending = null
  const action = override || youtubePending?.action || (projector.state === 1 ? 'play' : [0, 2].includes(projector.state) ? 'pause' : null)
  if (!action) return
  const time = playerTime(projector)
  const correction = window.youtubeSyncCorrection(time, playerTime(youtubeState, youtubeRate), action, youtubeRate, youtubePlayer.availableRates())
  if (correction.seek && now - youtubeLastSeek > 800 && youtubePlayer.command('seek', target.generation, time)) youtubeLastSeek = now
  if (correction.rate !== youtubeRate && youtubePlayer.command('rate', target.generation, correction.rate)) youtubeRate = correction.rate
  if (youtubeState.state === (action === 'play' ? 1 : 2) && (!youtubeCommand || youtubeCommand.action === action)) youtubeCommand = null
  else if (!youtubeCommand || youtubeCommand.action !== action || now > youtubeCommand.until) {
    if (youtubePlayer.command(action, target.generation)) youtubeCommand = { action, until: now + 2000 }
  }
}

function renderYouTube(ready) {
  const target = state?.live?.youtube
  youtubeControls.hidden = !target
  if (!target || !token || document.hidden) {
    if (youtubeTarget && !target) previewStatus.textContent = 'Loading live preview...'
    releaseYouTube()
    return
  }
  if (youtubeTarget?.generation !== target.generation || youtubeTarget.url !== target.url) {
    releaseYouTube()
    clearPreview()
    const url = new URL(target.url)
    url.searchParams.set('mute', '1')
    url.searchParams.set('controls', '0')
    url.searchParams.set('autoplay', '0')
    url.searchParams.set('cc_load_policy', '0')
    url.searchParams.set('enablejsapi', '1')
    url.searchParams.set('origin', window.location.origin)
    youtubeTarget = target
    youtubeFrame.src = url.href
    youtubeFrame.hidden = false
    youtubePlayer.select(youtubeFrame, url.href, target.generation)
  }
  const player = target.player
  const enabled = ready && player.ready && !player.error
  byId('youtube-play').disabled = !enabled || player.state === 1
  byId('youtube-pause').disabled = !enabled || ![1, 3].includes(player.state)
  youtubeStatus.textContent = player.error ? `Player error: ${player.error}` : !player.ready ? 'Waiting for projector...'
    : ({ 1: 'Playing', 2: 'Paused', 3: 'Buffering', 0: 'Ended' }[player.state] || 'Ready')
  syncYouTube()
  updateYouTubePreviewStatus()
}

let token = ''
let state
let sending = false
let revision = 0
let needsSnapshot = true
let pollTimer
let pollController
let previewController
let nextPollAt = 0
let slideList = ''
let previewURL = ''
let previewTag = ''
try {
  token = sessionStorage.getItem(tokenKey) || ''
} catch {
  // Storage may be blocked; pairing still works in this page.
}

function setToken(value) {
  token = value
  try {
    if (value) sessionStorage.setItem(tokenKey, value)
    else sessionStorage.removeItem(tokenKey)
  } catch {
    // Keep the session in page memory when storage is unavailable.
  }
  byId('pairing').hidden = Boolean(value)
  byId('remote').hidden = !value
}

async function api(path, { body, auth, signal, image = false, etag = '' } = {}) {
  let response
  try {
    response = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(auth && { Authorization: `Bearer ${auth}` }),
        ...(image && etag && { 'If-None-Match': etag })
      },
      body: body && JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error',
      signal
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('Cannot reach the desktop. Check that remote control is enabled and you are on the same network.')
  }
  if (image && response.status === 304 && etag) return { notModified: true }
  if (image && response.ok) {
    if (!response.headers.get('Content-Type')?.startsWith('image/jpeg')) {
      throw new Error('The desktop returned an invalid preview.')
    }
    const blob = await response.blob()
    if (!blob.size) throw new Error('The desktop returned an empty preview.')
    return { blob, etag: response.headers.get('ETag') || '' }
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    const error = new Error(data?.error || `The desktop returned an invalid response (HTTP ${response.status}).`)
    error.status = response.status
    throw error
  }
  return data
}

function render() {
  const live = state?.live
  const ready = Boolean(token && state && !state.busy && !sending && !needsSnapshot)
  const pdfReady = live?.type === 'pdf' && live.pdfPage > 0 && live.pdfPages >= live.pdfPage
  const title = live?.label || (state ? 'Nothing is live.' : 'Connecting to the desktop...')
  const status = `${title}${pdfReady ? ` (page ${live.pdfPage} of ${live.pdfPages})` : ''}${state?.busy ? ' Updating output...' : ''}`
  if (liveStatus.textContent !== status) liveStatus.textContent = status
  blank.disabled = !ready
  blank.setAttribute('aria-pressed', String(live?.type === 'blank'))

  const availableSlides = (state?.slides || []).filter(slide => slide.id !== 'blank')
  const list = JSON.stringify(availableSlides)
  if (list !== slideList) {
    slideList = list
    slides.replaceChildren(...availableSlides.map(({ id, label }) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.slide = id
      button.textContent = label
      return button
    }))
  }
  for (const button of slides.children) {
    if (button.disabled !== !ready) button.disabled = !ready
    const current = String(button.dataset.slide === live?.type)
    if (button.getAttribute('aria-current') !== current) button.setAttribute('aria-current', current)
  }

  pdfControls.hidden = !pdfReady
  pdfPrev.disabled = !ready || !pdfReady || live.pdfPage <= 1
  pdfNext.disabled = !ready || !pdfReady || live.pdfPage >= live.pdfPages
  if (pdfReady) pdfPage.max = live.pdfPages
  for (const field of byId('pdf-form').elements) field.disabled = !ready || !pdfReady
  googleControls.hidden = !live?.googleSlides
  for (const field of googleControls.querySelectorAll('button, input')) field.disabled = !ready || googleControls.hidden
  renderYouTube(ready)
}

function unpair(message) {
  setToken('')
  clearTimeout(pollTimer)
  pollController?.abort()
  state = undefined
  needsSnapshot = true
  connectionError.textContent = ''
  errorMessage.textContent = message
  clearPreview()
  releaseYouTube()
  render()
  byId('pair-code').focus()
}

function clearPreview() {
  previewController?.abort()
  previewController = null
  livePreview.hidden = true
  livePreview.removeAttribute('src')
  if (previewURL) URL.revokeObjectURL(previewURL)
  previewURL = ''
  previewTag = ''
  previewStatus.textContent = 'Loading live preview...'
}

async function refreshPreview(auth, startedAtRevision) {
  if (previewController) return
  const controller = new AbortController()
  previewController = controller
  try {
    const requestedURL = previewURL
    const requestedTag = requestedURL && previewTag
    const image = await api('/api/preview', { auth, signal: controller.signal, image: true, etag: requestedTag })
    if (controller.signal.aborted || auth !== token || revision !== startedAtRevision || sending || state?.live?.youtube) return
    if (image.notModified) {
      if (previewURL === requestedURL && previewTag === requestedTag) previewStatus.textContent = ''
      return
    }
    const previousURL = previewURL
    previewURL = URL.createObjectURL(image.blob)
    previewTag = image.etag
    livePreview.src = previewURL
    livePreview.hidden = false
    previewStatus.textContent = ''
    if (previousURL) URL.revokeObjectURL(previousURL)
  } catch (error) {
    if (controller.signal.aborted || auth !== token || revision !== startedAtRevision || state?.live?.youtube) return
    if (error.status === 401) unpair(error.message)
    else previewStatus.textContent = `Preview unavailable${previewURL ? ' — last image may be outdated' : ''}. ${error.message}`
  } finally {
    if (previewController === controller) previewController = null
  }
}

function schedulePoll() {
  clearTimeout(pollTimer)
  if (!token || document.hidden || pollController || sending) return
  pollTimer = setTimeout(poll, Math.max(0, nextPollAt - performance.now()))
}

async function poll() {
  if (!token || document.hidden || pollController || sending) return
  const controller = new AbortController()
  pollController = controller
  const auth = token
  const startedAtRevision = revision
  const requestedAt = Date.now()
  nextPollAt = performance.now() + (state?.live?.youtube ? 500 : 1000)
  try {
    const snapshot = await api('/api/state', { auth, signal: controller.signal })
    if (controller.signal.aborted || auth !== token || revision !== startedAtRevision || sending) return
    if (snapshot.live?.youtube && Number.isFinite(snapshot.serverTime)) {
      // Align clocks using the request midpoint; LAN round-trip uncertainty remains.
      const offset = (requestedAt + Date.now()) / 2 - snapshot.serverTime
      const player = snapshot.live.youtube.player
      if (Number.isFinite(player.timestamp)) player.timestamp += offset
    }
    state = snapshot
    needsSnapshot = false
    connectionError.textContent = ''
    render()
    pollController = null
    schedulePoll()
    if (!state.live?.youtube) await refreshPreview(auth, startedAtRevision)
  } catch (error) {
    if (controller.signal.aborted || auth !== token) return
    if (error.status === 401) unpair(error.message)
    else {
      connectionError.textContent = error.message
      needsSnapshot = true
      previewStatus.textContent = 'Disconnected — preview may be outdated.'
      render()
    }
  } finally {
    if (pollController === controller) {
      pollController = null
      schedulePoll()
    }
  }
}

async function command(body) {
  if (!token || !state || state.busy || sending || needsSnapshot) return
  const auth = token
  if (body.action === 'youtube') {
    youtubePending = { action: body.playback, until: Date.now() + 2500 }
    syncYouTube(body.playback)
  }
  sending = true
  needsSnapshot = true
  revision++
  pollController?.abort()
  previewController?.abort()
  previewController = null
  if (state?.live?.youtube) updateYouTubePreviewStatus()
  else previewStatus.textContent = 'Updating live preview...'
  errorMessage.textContent = ''
  render()
  try {
    await api('/api/command', { body, auth })
  } catch (error) {
    if (auth === token) {
      if (error.status === 401) unpair(error.message)
      else errorMessage.textContent = error.message
      if (body.action === 'youtube') {
        youtubePending = null
        youtubeCommand = { action: body.playback, until: 0 }
        syncYouTube(state?.live?.youtube?.player.state === 1 ? 'play' : 'pause')
      }
    }
  } finally {
    sending = false
    revision++
    nextPollAt = 0
    render()
    schedulePoll()
  }
}

byId('pair-form').addEventListener('submit', async event => {
  event.preventDefault()
  const button = byId('pair-button')
  if (button.disabled) return
  const input = byId('pair-code')
  button.disabled = true
  errorMessage.textContent = ''
  try {
    const { token: pairedToken } = await api('/api/pair', { body: { code: input.value } })
    input.value = ''
    setToken(pairedToken)
    schedulePoll()
  } catch (error) {
    errorMessage.textContent = error.message
  } finally {
    button.disabled = false
  }
})

blank.addEventListener('click', () => command({ action: 'show', slide: 'blank' }))
slides.addEventListener('click', event => {
  const slide = event.target.closest('button')?.dataset.slide
  if (slide) command({ action: 'show', slide })
})
pdfPrev.addEventListener('click', () => command({ action: 'pdf', page: state.live.pdfPage - 1 }))
pdfNext.addEventListener('click', () => command({ action: 'pdf', page: state.live.pdfPage + 1 }))
byId('pdf-form').addEventListener('submit', event => {
  event.preventDefault()
  command({ action: 'pdf', page: pdfPage.valueAsNumber })
})
byId('google-prev').addEventListener('click', () => command({ action: 'google', direction: 'previous' }))
byId('google-next').addEventListener('click', () => command({ action: 'google', direction: 'next' }))
for (const playback of ['play', 'pause']) {
  byId(`youtube-${playback}`).addEventListener('click', () => {
    if (state?.live?.youtube) command({ action: 'youtube', playback, generation: state.live.youtube.generation })
  })
}
byId('google-form').addEventListener('submit', event => {
  event.preventDefault()
  command({ action: 'google', direction: googleSlide.valueAsNumber })
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(pollTimer)
    pollController?.abort()
    previewController?.abort()
    previewController = null
    releaseYouTube()
    needsSnapshot = true
    previewStatus.textContent = 'Preview paused while this page is hidden.'
    render()
  } else {
    nextPollAt = 0
    schedulePoll()
  }
})
livePreview.addEventListener('error', () => {
  clearPreview()
  previewStatus.textContent = 'Unable to display the live preview. Retrying...'
})
window.addEventListener('pagehide', () => {
  clearTimeout(pollTimer)
  pollController?.abort()
  clearPreview()
  releaseYouTube()
})
window.addEventListener('pageshow', schedulePoll)
setToken(token)
schedulePoll()
