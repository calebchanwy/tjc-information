function createControl4IPC({ ipcMain, isAdminFrame, backend, credentials, getEnabled, setEnabled }) {
  let queue = Promise.resolve()

  function register(channel, validate, action, requiresEnabled = true) {
    ipcMain.handle(`control4:${channel}`, (event, value) => {
      if (!isAdminFrame(event)) throw new Error('Only the Control Center can use Control4.')
      const input = validate(value)
      const result = queue.then(async () => {
        if (!isAdminFrame(event)) throw new Error('Control Center is no longer available.')
        if (requiresEnabled && !await getEnabled()) throw new Error('Control4 is disabled.')
        return action(input)
      })
      queue = result.catch(() => {})
      return result
    })
  }

  function noInput(value) {
    if (value !== undefined) throw new Error('Unexpected Control4 argument.')
  }

  function text(value, label, max) {
    if (typeof value !== 'string' || value.length === 0 || value.length > max ||
        [...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
      throw new Error(`Invalid ${label}.`)
    }
    return value
  }

  function id(value) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid Control4 item ID.')
    return value
  }

  function object(value, keys) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).some(key => !keys.includes(key))) throw new Error('Invalid Control4 request.')
    return value
  }

  register('get-enabled', noInput, () => getEnabled(), false)
  register('set-enabled', value => {
    if (typeof value !== 'boolean') throw new Error('Invalid Control4 enabled state.')
    return value
  }, async enabled => {
    if (!enabled) await backend.disconnect()
    await setEnabled(enabled)
    return enabled
  }, false)
  register('inspect-certificate', value => text(value, 'director host', 253), host => backend.inspectCertificate(host))
  register('saved-account', noInput, async () => {
    const saved = await credentials.load()
    return saved ? { username: saved.username } : null
  })
  register('forget-account', noInput, () => credentials.forget())
  register('connect', value => {
    object(value, ['host', 'username', 'password', 'fingerprint', 'remember', 'useSaved'])
    const host = text(value.host, 'director host', 253)
    const username = text(value.username, 'username', 320)
    if (value.remember !== undefined && typeof value.remember !== 'boolean') throw new Error('Invalid remember setting.')
    if (value.useSaved !== undefined && typeof value.useSaved !== 'boolean') throw new Error('Invalid saved account setting.')
    if (value.useSaved && (value.password !== '' || !value.remember)) throw new Error('Invalid saved account request.')
    const password = value.useSaved ? '' : text(value.password, 'password', 1024)
    const fingerprint = text(value.fingerprint, 'certificate fingerprint', 95)
    if (!/^(?:[a-fA-F0-9]{2}:){31}[a-fA-F0-9]{2}$|^[a-fA-F0-9]{64}$/.test(fingerprint)) {
      throw new Error('Invalid certificate fingerprint.')
    }
    return { host, username, password, fingerprint, remember: value.remember === true, useSaved: value.useSaved === true }
  }, async options => {
    let password = options.password
    if (options.useSaved) {
      const saved = await credentials.load()
      if (!saved || saved.username !== options.username) throw new Error('No saved credentials match this account.')
      password = saved.password
    } else if (options.remember) {
      await credentials.save({ username: options.username, password })
    }
    return backend.connect({ host: options.host, username: options.username, password, fingerprint: options.fingerprint })
  })
  register('activate-scene', id, sceneId => backend.activateScene(sceneId))
  register('get-room-sources', id, roomId => backend.getRoomSources(roomId))
  register('set-room-sources', value => {
    object(value, ['roomId', 'audioId', 'videoId'])
    const roomId = id(value.roomId)
    const audioId = value.audioId === undefined ? undefined : id(value.audioId)
    const videoId = value.videoId === undefined ? undefined : id(value.videoId)
    if (audioId === undefined && videoId === undefined) throw new Error('Select at least one source.')
    return { roomId, audioId, videoId }
  }, options => backend.setRoomSources(options))
  register('disconnect', noInput, () => backend.disconnect(), false)
}

module.exports = { createControl4IPC }
