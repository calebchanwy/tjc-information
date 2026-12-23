const { parseXML, serializeXML, children, child, childText, textOf, descendants } = require('./control4-xml')

const ITEM_DRIVER = '6'
const ITEM_PROXY = '7'
const ITEM_ROOM = '8'
const ITEM_AGENT = '9'
const CUSTOM_BUTTONS_AGENT = 'control4_agent_custombuttons'
const MACROS_AGENT = 'control4_agent_macros'
const DELAY_DEVICE = 100000
const MAX_DELAY = 5 * 60 * 1000
const AV_PROXIES = new Set(['tv', 'projector', 'avswitch', 'receiver', 'tuner', 'dvd', 'cd', 'cable', 'satellite', 'media_player'])
const SOURCE_KEYS = new Set([
  'ON', 'OFF', 'INPUT_TOGGLE',
  'PLAY', 'PAUSE', 'STOP', 'SKIP_FWD', 'SKIP_REV', 'SCAN_FWD', 'SCAN_REV', 'FAST_FWD', 'FAST_REV', 'OPEN_CLOSE',
  'MENU', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ENTER', 'SELECT', 'CANCEL', 'BACK', 'HOME', 'GUIDE', 'INFO', 'RECALL',
  'PULSE_CH_UP', 'PULSE_CH_DOWN', 'CHANNEL_UP', 'CHANNEL_DOWN', 'DASH', 'HYPHEN', 'STAR', 'POUND'
])

function positiveId(text) {
  const value = Number(text)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

// Room and agent state arrives as escaped XML text, but accept it already nested too.
function stateOf(item) {
  const state = child(item, 'state')
  if (!state) return null
  const nested = children(state)[0]
  if (nested) return nested
  const text = textOf(state).trim()
  if (!text) return null
  try {
    return parseXML(text)
  } catch {
    return null
  }
}

function controlOf(item) {
  const data = child(item, 'devicedata')
  return data ? childText(data, 'control') : undefined
}

function namedKeys(data, allowed) {
  const commands = data && child(data, 'commands')
  if (!commands) return []
  const keys = []
  for (const command of children(commands, 'command')) {
    const name = childText(command, 'name')
    if (name && !child(command, 'params') && allowed(name)) keys.push({ id: keys.length + 1, name })
  }
  return keys
}

function readRemotes(room, roomId) {
  const remotes = []
  for (const device of children(child(room, 'subitems') ?? room, 'item')) {
    const id = positiveId(childText(device, 'id'))
    const data = child(device, 'devicedata')
    if (!id || !data) continue
    const proxies = childText(device, 'type') === ITEM_DRIVER ? children(child(device, 'subitems') ?? device, 'item') : [device]
    const av = proxies.filter(item => childText(item, 'type') === ITEM_PROXY && AV_PROXIES.has(controlOf(item)))
    if (!av.length) continue
    const name = childText(av[0], 'name') || childText(device, 'name') || `#${id}`
    const config = child(data, 'config')
    const ir = config && child(config, 'irsection')
    if (ir) {
      // Passive inputs also use CD/DVD proxies. Their empty IR tables override
      // the generic proxy's apparent transport controls.
      const keys = []
      const codes = child(ir, 'ircodes')
      for (const code of codes ? children(codes, 'ircode') : []) {
        const keyId = positiveId(childText(code, 'id'))
        const label = childText(code, 'name')
        if (keyId && label && childText(code, 'pattern')) keys.push({ id: keyId, name: label })
      }
      if (keys.length) remotes.push({ id, name, keys, roomId, ir: true, proxyId: positiveId(childText(av[0], 'id')) })
      continue
    }
    if (av.some(item => controlOf(item) === 'receiver')) {
      const keys = namedKeys(config, key => /^(?:SCENE [\w /-]+|(?:HDMI OUT \d+|ENHANCER|PURE DIRECT|CINEMA DSP 3D) (?:ON|OFF))$/.test(key))
      if (keys.length) remotes.push({ id, name, keys, roomId })
    }
    for (const proxy of av) {
      const proxyId = positiveId(childText(proxy, 'id'))
      const keys = namedKeys(child(proxy, 'devicedata'), key => SOURCE_KEYS.has(key) || /^NUMBER_\d$/.test(key))
      if (proxyId && keys.length) remotes.push({ id: proxyId, name: childText(proxy, 'name') || name, keys, roomId: null })
    }
  }
  return remotes
}

// GetItems (filter 0) → visible rooms, AV remotes and programmed actions.
function readProject(root) {
  const names = new Map()
  const rooms = []
  const remotes = []
  let buttonsAgent = null
  let macrosAgent = null
  for (const item of descendants(root, 'item')) {
    const id = positiveId(childText(item, 'id'))
    if (!id) continue
    const name = childText(item, 'name') || `#${id}`
    names.set(id, name)
    const type = childText(item, 'type')
    if (type === ITEM_ROOM) {
      const state = stateOf(item)
      if (state && childText(state, 'RoomHidden') === 'True') continue
      rooms.push({ id, name })
      remotes.push(...readRemotes(item, id))
    } else if (type === ITEM_AGENT) {
      const control = controlOf(item)
      if (control === CUSTOM_BUTTONS_AGENT) buttonsAgent = { id, state: stateOf(item) }
      if (control === MACROS_AGENT) macrosAgent = { id, state: stateOf(item) }
    }
  }
  const buttons = []
  for (const screen of buttonsAgent?.state ? children(buttonsAgent.state, 'screen') : []) {
    const roomId = positiveId(screen.attributes.roomid)
    const group = {
      screen: childText(screen, 'name') || '',
      roomId,
      room: roomId ? names.get(roomId) ?? `#${roomId}` : null
    }
    for (const button of children(child(screen, 'buttons') ?? screen, 'button')) {
      const id = positiveId(childText(button, 'id'))
      if (id) buttons.push({ id, name: childText(button, 'name') || `#${id}`, ...group })
    }
  }
  const macros = []
  for (const macro of macrosAgent?.state ? descendants(macrosAgent.state, 'macro') : []) {
    const id = positiveId(childText(macro, 'id'))
    const name = childText(macro, 'name')
    if (id && name) macros.push({ id, name })
  }
  return { rooms, remotes, buttons, buttonsAgentId: buttonsAgent?.id ?? null, macros, macrosAgentId: macrosAgent?.id ?? null, names }
}

// GET_WATCH_DEVICES / GET_LISTEN_DEVICES → the sources a room offers, as Navigator lists them.
// Director pseudo-devices without a project item are left out.
function readSources(reply, names) {
  const sources = []
  for (const source of descendants(reply, 'source')) {
    const id = positiveId(childText(source, 'id'))
    if (id && names.has(id) && !sources.some(entry => entry.id === id)) sources.push({ id, name: names.get(id) })
  }
  return sources
}

function readRoomStatus(reply) {
  const values = {}
  for (const variable of descendants(reply, 'variable')) values[variable.attributes.name] = textOf(variable).trim()
  // A relative-only output on OS 2.9 reports -1, not a volume of zero.
  const volume = values.CURRENT_VOLUME ? Number(values.CURRENT_VOLUME) : null
  return {
    on: values.POWER_STATE === '1',
    videoId: positiveId(values.CURRENT_VIDEO_DEVICE),
    audioId: positiveId(values.CURRENT_AUDIO_DEVICE),
    volumeDeviceId: positiveId(values.CURRENT_VOLUME_DEVICE_ID),
    volume: Number.isFinite(volume) && volume >= 0 && volume <= 100 ? volume : null,
    muted: values.IS_MUTED === '1',
    discreteVolume: values.HAS_DISCRETE_VOLUME === '1',
    discreteMute: values.HAS_DISCRETE_MUTE === '1',
    linked: ['VOLUME_IS_LINKED', 'MUTE_IS_LINKED', 'ROOMOFF_IS_LINKED', 'SELECTIONS_LINKED'].some(key => values[key] === '1')
  }
}

function readVersion(reply) {
  for (const version of descendants(reply, 'version')) {
    if (version.attributes.name === 'Director') return version.attributes.version ?? null
  }
  return null
}

// GetCodeItems for a custom button → the steps to replay. Only plain device commands and
// delays are supported; conditionals, loops or anything unrecognised refuse the whole button
// rather than run part of it.
function readButtonProgram(reply) {
  const root = child(child(reply, 'codeitems') ?? reply, 'codeitem')
  if (!root) return []
  const steps = []
  for (const item of children(child(root, 'subitems') ?? { children: [] }, 'codeitem')) {
    const command = child(child(item, 'cmdcond') ?? { children: [] }, 'devicecommand')
    const device = positiveId(childText(item, 'device'))
    const nested = child(item, 'subitems')
    if (childText(item, 'type') !== '1' || !command || !device || (nested && children(nested, 'codeitem').length)) {
      throw new Error('This button uses programming that this app cannot run. Use a Control4 touch screen or app instead.')
    }
    const name = childText(command, 'command')
    if (device === DELAY_DEVICE) {
      const param = [...descendants(command, 'param')].find(entry => childText(entry, 'name') === 'time')
      const time = Number(param ? textOf(child(param, 'value') ?? param).trim() : NaN)
      if (name !== 'DELAY' || !Number.isSafeInteger(time) || time < 0 || time > MAX_DELAY) {
        throw new Error('This button uses a delay that this app cannot run.')
      }
      steps.push({ delay: time })
    } else {
      steps.push({ deviceId: device, command: name, data: serializeXML(command) })
    }
  }
  return steps
}

module.exports = { readProject, readSources, readRoomStatus, readVersion, readButtonProgram }
