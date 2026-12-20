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

module.exports = { createRemoteControlBridge }
