function createRemoteControlBridge({ getAdminWindow, isAdminFrame, timeout = 15000 }) {
  const pending = new Map()
  let nextId = 0
  function request(action, command) {
    const admin = getAdminWindow()
    if (!admin || admin.isDestroyed()) return Promise.reject(new Error('Control Center is closed.'))
    if (pending.size >= 16) return Promise.reject(new Error('Control Center is busy. Try again.'))
    return new Promise((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('Control Center did not respond. Try again.'))
      }, timeout)
      pending.set(id, { resolve, reject, timer, admin })
      try {
        admin.webContents.send('remote:request', { id, action, command })
      } catch (error) {
        clearTimeout(timer)
        pending.delete(id)
        reject(error)
      }
    })
  }
  function reply(event, id, result) {
    if (!isAdminFrame(event)) return { ok: false, error: 'Only the Control Center can respond.' }
    const entry = pending.get(id)
    if (!entry || entry.admin !== getAdminWindow()) return { ok: false, error: 'Remote request has expired.' }
    clearTimeout(entry.timer)
    pending.delete(id)
    if (!result?.ok) entry.reject(new Error(result?.error || 'Remote command failed.'))
    else entry.resolve(result.data)
    return { ok: true }
  }
  function close() {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(new Error('Remote control was disabled.'))
    }
    pending.clear()
  }
  return { request, reply, close }
}

function registerRemoteControl({ ipcMain, getAdminWindow, isAdminFrame, getPreview, getYouTube, controlYouTube }) {
  const bridge = createRemoteControlBridge({ getAdminWindow, isAdminFrame })
  const denied = { ok: false, error: 'Only the Control Center can manage remote control.' }
  let server
  let lifecycle = Promise.resolve()

  function start() {
    // Status checks and disabling must not load networking or QR generation.
    server ??= require('./server').createRemoteControlServer({
      getPreview,
      async getState() {
        const state = await bridge.request('state')
        const youtube = getYouTube(state.live?.type)
        if (youtube) state.live.youtube = youtube
        return state
      },
      execute: command => command.action === 'youtube' ? controlYouTube(command) : bridge.request('command', command)
    })
    return server.start()
  }
  function stop() {
    return server?.stop() ?? { enabled: false }
  }

  ipcMain.handle('remote:status', event => isAdminFrame(event)
    ? { ok: true, ...(server?.status() ?? { enabled: false }) } : denied)
  ipcMain.handle('remote:reply', (event, id, result) => bridge.reply(event, id, result))
  ipcMain.handle('remote:set-enabled', async (event, enabled) => {
    if (!isAdminFrame(event) || typeof enabled !== 'boolean') return denied
    const operation = lifecycle.then(() => {
      if (!isAdminFrame(event)) throw new Error('Control Center is closed.')
      if (!enabled) bridge.close()
      return enabled ? start() : stop()
    })
    lifecycle = operation.catch(error => console.error('Unable to change remote control state', error))
    try { return { ok: true, ...await operation } }
    catch (error) { return { ok: false, error: error.message } }
  })
  return {
    shutdown() {
      bridge.close()
      lifecycle = lifecycle.then(stop).catch(error => console.error('Unable to stop remote control', error))
      return lifecycle
    }
  }
}

module.exports = { createRemoteControlBridge, registerRemoteControl }
