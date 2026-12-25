const net = require('node:net')
const { setTimeout: delay } = require('node:timers/promises')
const { createSoapConnection, DEFAULT_PORT } = require('./soap')
const { readProject, readSources, readRoomStatus, readVersion, readButtonProgram } = require('./project')

const SOURCE_KINDS = { video: 'SELECT_VIDEO_DEVICE', audio: 'SELECT_AUDIO_DEVICE' }
const VOLUME_STEPS = { up: 'PULSE_VOL_UP', down: 'PULSE_VOL_DOWN' }
// Measured on an OS 2.9 director: mute variables update within ~150 ms and pulsed
// volume within ~1.5 s. Other room commands update their variables before replying.
const SETTLE = { MUTE_ON: 300, MUTE_OFF: 300, PULSE_VOL_UP: 1500, PULSE_VOL_DOWN: 1500 }
// A room that a source turns on applies its turn-on volume ~1.5 s later, overwriting
// any volume set before then.
const POWER_ON_SETTLE = 2000

function validateAddress(address) {
  const { host, port = DEFAULT_PORT } = address ?? {}
  if (typeof host !== 'string' || !(net.isIP(host) || /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/.test(host))) {
    throw new Error('Enter the controller IP address or host name.')
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Enter a controller port between 1 and 65535.')
  return { host, port }
}

const number = (name, value) => ({ name, type: 'number', value })

// Keep every step, including discovery and settling delays, on its original Director.
function sessionConnection(address, createConnection, wait) {
  const controller = new AbortController()
  const { signal } = controller
  const connection = createConnection
    ? createConnection(address)
    : createSoapConnection({ ...address, onClose: error => controller.abort(error) })
  async function run(action) {
    signal.throwIfAborted()
    const result = await action()
    signal.throwIfAborted()
    return result
  }
  async function pause(ms) {
    if (wait) return wait(ms)
    try {
      await delay(ms, undefined, { signal })
    } catch (error) {
      if (error.name === 'AbortError') throw signal.reason
      throw error
    }
  }
  return {
    get isOpen() { return connection.isOpen },
    open: () => run(() => connection.open()),
    call: (...args) => run(() => connection.call(...args)),
    sendToDevice: (...args) => run(() => connection.sendToDevice(...args)),
    pause: ms => run(() => pause(ms)),
    close() {
      if (signal.aborted) return
      controller.abort(new Error('Control4 connection was cancelled.'))
      connection.close()
    }
  }
}

function createControl4({ createConnection, wait } = {}) {
  let session = null
  let connecting = null

  function active() {
    if (!session?.connection.isOpen) {
      session?.connection.close()
      session = null
      throw new Error('Control4 is not connected. Connect to the controller again.')
    }
    return session
  }

  function room(current, roomId) {
    const found = current.rooms.find(entry => entry.id === roomId)
    if (!found) throw new Error('That room is not in this Control4 project.')
    return found
  }

  async function status(current, roomId) {
    const state = readRoomStatus(await current.connection.call('GetVariablesByDevice', [number('iddevice', roomId)]))
    if (!state.discreteMute && state.volumeDeviceId) {
      // The OS 2.9 room MUTE_TOGGLE command has no effect. Use a real TV key
      // only when that TV is the room's current volume endpoint.
      const remote = current.remotes.find(entry => entry.roomId === roomId && entry.proxyId === state.volumeDeviceId)
      const toggle = remote?.keys.find(key => /^mute[ _]toggle$/i.test(key.name))
      if (toggle) state.muteKey = { remoteId: remote.id, keyId: toggle.id }
    }
    return state
  }

  async function sources(current, roomId) {
    const cached = current.sources.get(roomId)
    if (cached) return cached
    const video = readSources(await current.connection.sendToDevice(roomId, 'GET_WATCH_DEVICES'), current.names)
    const audio = readSources(await current.connection.sendToDevice(roomId, 'GET_LISTEN_DEVICES'), current.names)
    const result = { video, audio }
    current.sources.set(roomId, result)
    return result
  }

  async function connect(address) {
    const { host, port } = validateAddress(address)
    disconnect()
    const connection = sessionConnection({ host, port }, createConnection, wait)
    connecting = connection
    try {
      await connection.open()
      const version = readVersion(await connection.call('GetVersionInfo'))
      const project = readProject(await connection.call('GetItems', [number('filter', 0)], { timeout: 60000 }))
      if (connecting !== connection) throw new Error('Control4 connection was cancelled.')
      session = { connection, ...project, sources: new Map() }
      return {
        host, port, version,
        rooms: project.rooms,
        buttons: project.buttons,
        macros: project.macros
      }
    } catch (error) {
      connection.close()
      throw error
    } finally {
      if (connecting === connection) connecting = null
    }
  }

  async function getRoom(roomId) {
    const current = active()
    const found = room(current, roomId)
    const choices = await sources(current, roomId)
    const available = new Set([...choices.video, ...choices.audio].map(source => source.id))
    const remotes = current.remotes
      .filter(remote => remote.roomId ? remote.roomId === roomId : available.has(remote.id))
      .map(({ id, name, keys, roomId: owner }) => ({ id, name, keys, source: !owner }))
    return { ...found, ...choices, remotes, status: await status(current, roomId) }
  }

  function getRoomSources(roomId) {
    const current = active()
    room(current, roomId)
    return sources(current, roomId)
  }

  async function getRoomStatuses() {
    const current = active()
    const snapshot = []
    for (const { id } of current.rooms) snapshot.push({ id, status: await status(current, id) })
    return snapshot
  }

  async function pressKey({ roomId, remoteId, keyId }) {
    const current = active()
    room(current, roomId)
    const remote = current.remotes.find(entry => entry.id === remoteId)
    const key = remote?.keys.find(entry => entry.id === keyId)
    if (!key || (remote.roomId && remote.roomId !== roomId)) throw new Error('That remote key is not available in this room.')
    if (!remote.roomId) {
      // A player may be shared between rooms, or switched by another remote.
      const choices = await sources(current, roomId)
      const state = await status(current, roomId)
      if (!state.on || !['video', 'audio'].some(kind => state[`${kind}Id`] === remoteId && choices[kind].some(source => source.id === remoteId))) {
        throw new Error('That source is no longer active in this room. Refresh the room controls.')
      }
    }
    if (remote.ir) await current.connection.sendToDevice(remote.id, 'EMIT_CODE', [['ID', 'INTEGER', key.id]])
    else await current.connection.sendToDevice(remote.id, key.name)
    return status(current, roomId)
  }

  async function selectSource({ roomId, kind, sourceId }) {
    const current = active()
    room(current, roomId)
    if (!Object.hasOwn(SOURCE_KINDS, kind)) throw new Error('Unknown Control4 source type.')
    const choices = await sources(current, roomId)
    if (!choices[kind].some(source => source.id === sourceId)) {
      throw new Error('That source is not available in this room.')
    }
    const wasOn = (await status(current, roomId)).on
    await current.connection.sendToDevice(roomId, SOURCE_KINDS[kind], [['deviceid', 'INT', sourceId]])
    if (!wasOn) await current.connection.pause(POWER_ON_SETTLE)
    return status(current, roomId)
  }

  async function roomCommand(roomId, command, params = []) {
    const current = active()
    room(current, roomId)
    await current.connection.sendToDevice(roomId, command, params)
    if (SETTLE[command]) await current.connection.pause(SETTLE[command])
    return status(current, roomId)
  }

  function roomOff(roomId) {
    return roomCommand(roomId, 'ROOM_OFF')
  }

  function setMuted({ roomId, muted }) {
    if (typeof muted !== 'boolean') throw new Error('Choose whether to mute the room.')
    return roomCommand(roomId, muted ? 'MUTE_ON' : 'MUTE_OFF')
  }

  function setVolume({ roomId, level }) {
    if (!Number.isInteger(level) || level < 0 || level > 100) throw new Error('Choose a volume from 0 to 100.')
    return roomCommand(roomId, 'SET_VOLUME_LEVEL', [['LEVEL', 'INT', level]])
  }

  function stepVolume({ roomId, direction }) {
    if (!Object.hasOwn(VOLUME_STEPS, direction)) throw new Error('Choose whether to turn the volume up or down.')
    return roomCommand(roomId, VOLUME_STEPS[direction])
  }

  async function pressButton(buttonId) {
    const current = active()
    if (!current.buttons.some(button => button.id === buttonId)) throw new Error('That button is not in this Control4 project.')
    const program = readButtonProgram(await current.connection.call('GetCodeItems', [
      number('iddevice', current.buttonsAgentId), number('idevent', buttonId)
    ]))
    if (!program.length) throw new Error('This Control4 button has no programmed actions.')
    for (const step of program) {
      if (step.delay !== undefined) await current.connection.pause(step.delay)
      else await current.connection.call('SendToDevice', [number('iddevice', step.deviceId), { name: 'data', type: 'xml', value: step.data }])
    }
    return { steps: program.length }
  }

  async function runMacro(macroId) {
    const current = active()
    if (!current.macros.some(macro => macro.id === macroId)) throw new Error('That macro is not in this Control4 project.')
    await current.connection.sendToDevice(current.macrosAgentId, 'EXECUTE_MACRO', [['id', 'INTEGER', macroId]])
  }

  function disconnect() {
    connecting?.close()
    connecting = null
    session?.connection.close()
    session = null
  }

  return {
    get connected() { return Boolean(session?.connection.isOpen) },
    connect, disconnect, getRoom, getRoomSources, getRoomStatuses, selectSource, pressKey, pressButton, runMacro, roomOff, setMuted, setVolume, stepVolume
  }
}

module.exports = { createControl4, validateAddress }
