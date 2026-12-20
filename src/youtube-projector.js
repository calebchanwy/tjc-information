(function (root) {
  function youtubeSyncCorrection(projectedTime, previewTime, action, rate, rates) {
    const drift = projectedTime !== null && previewTime !== null ? projectedTime - previewTime : null
    const candidates = rates.filter(value => drift > 0 ? value > 1 && value <= 1.25 : value < 1 && value >= 0.75)
    const threshold = action === 'pause' ? 0.15 : candidates.length ? 0.6 : 0.25
    const seek = projectedTime !== null && (drift === null || Math.abs(drift) > threshold)
    let targetRate = 1
    if (action === 'play' && !seek && drift !== null && Math.abs(drift) > (rate === 1 ? 0.2 : 0.08) && candidates.length) {
      targetRate = candidates.sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))[0]
    }
    return { seek, rate: targetRate }
  }
  function createYouTubeProjector({ window, report, setTimeout, clearTimeout }) {
    let frame = null
    let origin = ''
    let generation = null
    let ready = false
    let state = -1
    let error = null
    let currentTime = null
    let timestamp = null
    let timer = null
    let attempts = 0
    let playbackRates = [1]
    let playbackRate = 1
    const observedFrames = new WeakSet()
    const playerId = 'projector-youtube'

    function publish() {
      if (frame && Number.isSafeInteger(generation)) report({ generation, ready, state, error, currentTime, timestamp })
    }
    function post(message) {
      // YouTube routes iframe API messages through the widget channel.
      frame.contentWindow.postMessage(JSON.stringify({ ...message, id: playerId, channel: 'widget' }), origin)
    }
    function listen() {
      if (!frame || ready) return
      if (attempts++ >= 20 && error !== 'timeout') {
        error = 'timeout'
        publish()
      }
      post({ event: 'listening' })
      for (const name of ['onReady', 'onStateChange', 'onError']) {
        post({ event: 'command', func: 'addEventListener', args: [name] })
      }
      timer = setTimeout(listen, error === 'timeout' ? 2000 : 500)
    }
    function reset() {
      clearTimeout(timer)
      ready = false
      state = -1
      error = null
      currentTime = null
      timestamp = null
      attempts = 0
      playbackRates = [1]
      playbackRate = 1
      publish()
      listen()
    }
    function select(nextFrame, url, nextGeneration) {
      const changed = frame !== nextFrame
      if (changed) clearTimeout(timer)
      frame = nextFrame
      generation = nextGeneration
      origin = frame ? new URL(url).origin : ''
      if (!frame) return
      if (changed) {
        if (!observedFrames.has(frame)) {
          const selected = frame
          observedFrames.add(frame)
          frame.addEventListener('load', () => { if (frame === selected) reset() })
        }
        reset()
      } else publish()
    }
    window.addEventListener('message', event => {
      if (!frame || event.source !== frame.contentWindow || event.origin !== origin || typeof event.data !== 'string') return
      let message
      try { message = JSON.parse(event.data) } catch { return }
      if (!message || typeof message !== 'object') return
      if (Array.isArray(message.info?.availablePlaybackRates)) {
        playbackRates = message.info.availablePlaybackRates.filter(rate => Number.isFinite(rate) && rate > 0)
      }
      const initialized = message.event === 'initialDelivery' && Array.isArray(message.info?.apiInterface) &&
        ['playVideo', 'pauseVideo'].every(name => message.info.apiInterface.includes(name))
      if (message.event === 'onReady' || message.event === 'alreadyInitialized' || initialized) {
        clearTimeout(timer)
        ready = true
        if (error === 'timeout') error = null
      }
      if (message.event === 'onStateChange' || message.event === 'infoDelivery' || initialized) {
        const value = message.event === 'onStateChange' ? message.info : message.info?.playerState
        const time = message.event === 'onStateChange' ? null : message.info?.currentTime
        if (!initialized && ![-1, 0, 1, 2, 3, 5].includes(value) &&
            !(Number.isFinite(time) && time >= 0)) return
        const now = Date.now()
        if (Number.isFinite(time) && time >= 0) {
          currentTime = time
          timestamp = now
        } else if ([-1, 0, 1, 2, 3, 5].includes(value) && value !== state && currentTime !== null) {
          if (state === 1) currentTime += Math.max(0, now - timestamp) / 1000 * playbackRate
          timestamp = now
        }
        if ([-1, 0, 1, 2, 3, 5].includes(value)) state = value
      } else if (message.event === 'onError' && [2, 5, 100, 101, 150, 153].includes(message.info)) {
        error = message.info
      } else if (!['onReady', 'alreadyInitialized'].includes(message.event)) {
        return
      }
      publish()
    })
    function command(action, expectedGeneration, value) {
      if (!frame || generation !== expectedGeneration || !ready || error ||
          !['play', 'pause', 'mute', 'seek', 'rate'].includes(action) ||
          (action === 'rate' && !playbackRates.includes(value)) ||
          (action === 'seek' && (!Number.isFinite(value) || value < 0))) return false
      const func = { play: 'playVideo', pause: 'pauseVideo', mute: 'mute', seek: 'seekTo', rate: 'setPlaybackRate' }[action]
      post({ event: 'command', func, args: action === 'seek' ? [value, true] : action === 'rate' ? [value] : [] })
      if (action === 'rate') playbackRate = value
      return true
    }
    return { select, command, availableRates: () => playbackRates.slice() }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createYouTubeProjector, youtubeSyncCorrection }
  else {
    root.createYouTubeProjector = createYouTubeProjector
    root.youtubeSyncCorrection = youtubeSyncCorrection
  }
})(typeof window !== 'undefined' ? window : globalThis)
