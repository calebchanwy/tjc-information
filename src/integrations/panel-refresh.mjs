export function createPanelRefresh({ tab, ready, read, render, onError }, root = window) {
  let timer
  let reading = false
  let nextDelay

  function canRead() {
    return !root.document.hidden && tab.getAttribute('aria-pressed') === 'true' && ready()
  }
  function schedule(delay = 8000) {
    root.clearTimeout(timer)
    // A tab change or command invalidates the read without starting a second one.
    if (reading) nextDelay = delay
    else if (canRead()) timer = root.setTimeout(poll, delay)
  }
  async function poll() {
    if (!canRead()) return
    reading = true
    nextDelay = undefined
    const current = () => nextDelay === undefined && canRead()
    try {
      const snapshot = await read()
      if (current()) render(snapshot)
    } catch (error) {
      if (current()) {
        const retry = await onError(error, current)
        if (!retry && nextDelay === undefined) return
      }
    } finally {
      reading = false
    }
    schedule(nextDelay)
  }
  root.document.addEventListener('admin-tab-change', () => schedule(0))
  root.document.addEventListener('visibilitychange', () => schedule(0))
  return schedule
}
