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
    button.disabled = !ready
    button.setAttribute('aria-current', String(button.dataset.slide === live?.type))
  }

  pdfControls.hidden = !pdfReady
  pdfPrev.disabled = !ready || !pdfReady || live.pdfPage <= 1
  pdfNext.disabled = !ready || !pdfReady || live.pdfPage >= live.pdfPages
  if (pdfReady) pdfPage.max = live.pdfPages
  for (const field of byId('pdf-form').elements) field.disabled = !ready || !pdfReady
  googleControls.hidden = !live?.googleSlides
  for (const field of googleControls.querySelectorAll('button, input')) field.disabled = !ready || googleControls.hidden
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
    if (controller.signal.aborted || auth !== token || revision !== startedAtRevision || sending) return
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
    if (controller.signal.aborted || auth !== token || revision !== startedAtRevision) return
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
  nextPollAt = performance.now() + 1000
  try {
    const snapshot = await api('/api/state', { auth, signal: controller.signal })
    if (controller.signal.aborted || auth !== token || revision !== startedAtRevision || sending) return
    state = snapshot
    needsSnapshot = false
    connectionError.textContent = ''
    render()
    pollController = null
    schedulePoll()
    await refreshPreview(auth, startedAtRevision)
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
  sending = true
  needsSnapshot = true
  revision++
  pollController?.abort()
  previewController?.abort()
  previewController = null
  previewStatus.textContent = 'Updating live preview...'
  errorMessage.textContent = ''
  render()
  try {
    await api('/api/command', { body, auth })
  } catch (error) {
    if (auth === token) {
      if (error.status === 401) unpair(error.message)
      else errorMessage.textContent = error.message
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
})
window.addEventListener('pageshow', schedulePoll)
setToken(token)
schedulePoll()
