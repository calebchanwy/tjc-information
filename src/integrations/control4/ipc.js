function createControl4IPC({ ipcMain, isAdminFrame, backend, getEnabled, setEnabled, getController, setController }) {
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
  register('connect', value => {
    object(value, ['host', 'port'])
    const host = text(value.host, 'controller address', 253)
    if (!Number.isInteger(value.port) || value.port < 1 || value.port > 65535) throw new Error('Invalid controller port.')
    return { host, port: value.port }
  }, async address => {
    const session = await backend.connect(address)
    try {
      await setController({ host: session.host, port: session.port })
    } catch (error) {
      console.error('Unable to remember the Control4 controller address', error)
    }
    return session
  })
  register('saved-controller', noInput, () => getController() ?? null)
  register('get-room', id, roomId => backend.getRoom(roomId))
  register('get-room-statuses', noInput, () => backend.getRoomStatuses())
  register('select-source', value => {
    object(value, ['roomId', 'kind', 'sourceId'])
    if (value.kind !== 'video' && value.kind !== 'audio') throw new Error('Invalid Control4 source type.')
    return { roomId: id(value.roomId), kind: value.kind, sourceId: id(value.sourceId) }
  }, options => backend.selectSource(options))
  register('press-button', id, buttonId => backend.pressButton(buttonId))
  register('run-macro', id, macroId => backend.runMacro(macroId))
  register('press-key', value => {
    object(value, ['roomId', 'remoteId', 'keyId'])
    return { roomId: id(value.roomId), remoteId: id(value.remoteId), keyId: id(value.keyId) }
  }, options => backend.pressKey(options))
  register('room-off', id, roomId => backend.roomOff(roomId))
  register('set-muted', value => {
    object(value, ['roomId', 'muted'])
    if (typeof value.muted !== 'boolean') throw new Error('Invalid Control4 mute state.')
    return { roomId: id(value.roomId), muted: value.muted }
  }, options => backend.setMuted(options))
  register('set-volume', value => {
    object(value, ['roomId', 'level'])
    if (!Number.isInteger(value.level) || value.level < 0 || value.level > 100) throw new Error('Invalid Control4 volume.')
    return { roomId: id(value.roomId), level: value.level }
  }, options => backend.setVolume(options))
  register('step-volume', value => {
    object(value, ['roomId', 'direction'])
    if (value.direction !== 'up' && value.direction !== 'down') throw new Error('Invalid Control4 volume direction.')
    return { roomId: id(value.roomId), direction: value.direction }
  }, options => backend.stepVolume(options))
  register('disconnect', noInput, () => backend.disconnect(), false)
}

module.exports = { createControl4IPC }
