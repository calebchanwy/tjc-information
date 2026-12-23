const { parseXML, serializeXML, children, child, childText, textOf, descendants } = require('./control4-xml')

const ITEM_ROOM = '8'
const ITEM_AGENT = '9'
const CUSTOM_BUTTONS_AGENT = 'control4_agent_custombuttons'
const DELAY_DEVICE = 100000
const MAX_DELAY = 5 * 60 * 1000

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

// GetItems (filter 0) → visible rooms, item names and the Custom Buttons agent's buttons.
function readProject(root) {
  const names = new Map()
  const rooms = []
  let buttonsAgent = null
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
    } else if (type === ITEM_AGENT && controlOf(item) === CUSTOM_BUTTONS_AGENT) {
      buttonsAgent = { id, state: stateOf(item) }
    }
  }
  const buttons = []
  for (const screen of buttonsAgent?.state ? children(buttonsAgent.state, 'screen') : []) {
    const roomId = positiveId(screen.attributes.roomid)
    const group = {
      screen: childText(screen, 'name') || '',
      room: roomId ? names.get(roomId) ?? `#${roomId}` : null
    }
    for (const button of children(child(screen, 'buttons') ?? screen, 'button')) {
      const id = positiveId(childText(button, 'id'))
      if (id) buttons.push({ id, name: childText(button, 'name') || `#${id}`, ...group })
    }
  }
  return { rooms, buttons, buttonsAgentId: buttonsAgent?.id ?? null, names }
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
