const manifest = require('./manifest.json')
const { randomUUID } = require('node:crypto')
const { MAX_PRESETS, validatePresetDraft } = require('../../control4-presets')
const { PRESET_ID, sourceValue, parseSourceValue } = require('../../control4-automation')

function createIntegration({ getSettings, saveSettings, backend }) {
  const actions = {}
  let automationDevice
  let currentEndpoint = null
  function controller() {
    return backend ??= require('./backend').createControl4()
  }
  function register(name, validate, action) {
    actions[name] = value => action(validate(value))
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

  function presetsForCurrentController() {
    return (getSettings()?.presets ?? []).filter(preset =>
      preset.controller.host === currentEndpoint.host && preset.controller.port === currentEndpoint.port)
  }

  function updatePresetChoices() {
    if (!automationDevice) return
    automationDevice.choices = [
      ...automationDevice.choices.filter(choice => choice.method !== 'runPreset'),
      ...presetsForCurrentController().map(preset => ({ method: 'runPreset', value: preset.id, name: preset.name }))
    ]
  }

  register('connect', value => {
    object(value, ['host', 'port'])
    const host = text(value.host, 'controller address', 253)
    if (!Number.isInteger(value.port) || value.port < 1 || value.port > 65535) throw new Error('Invalid controller port.')
    return { host, port: value.port }
  }, async address => {
    automationDevice = null
    currentEndpoint = null
    const session = await controller().connect(address)
    try {
      const sourceChoices = []
      for (const room of session.rooms ?? []) {
        const sources = await controller().getRoomSources(room.id)
        for (const kind of ['video', 'audio']) {
          for (const source of sources[kind]) {
            sourceChoices.push({
              method: 'selectSource', value: sourceValue({ roomId: room.id, kind, sourceId: source.id }),
              name: `${room.name} / ${source.name}`
            })
          }
        }
      }
      currentEndpoint = { host: session.host, port: session.port }
      const endpoint = `${session.host}:${session.port}`
      automationDevice = {
        id: endpoint, name: endpoint,
        choices: [
          ...(session.buttons ?? []).map(button => ({
            method: 'pressButton', value: button.id, name: [button.room, button.screen, button.name].filter(Boolean).join(' / ')
          })),
          ...(session.macros ?? []).map(macro => ({ method: 'runMacro', value: macro.id, name: macro.name })),
          ...sourceChoices
        ]
      }
      updatePresetChoices()
    } catch (error) {
      currentEndpoint = null
      automationDevice = null
      await controller().disconnect()
      throw new Error(`Unable to discover Control4 room sources: ${error.message}`)
    }
    try {
      saveSettings({ endpoint: { host: session.host, port: session.port } })
    } catch (error) {
      console.error('Unable to remember the Control4 controller address', error)
    }
    return session
  })
  register('getSavedController', noInput, () => getSettings()?.endpoint ?? null)
  register('getRoom', id, roomId => controller().getRoom(roomId))
  register('getRoomSources', id, roomId => controller().getRoomSources(roomId))
  register('getPresets', noInput, () => {
    if (!currentEndpoint || !controller().connected) throw new Error('Connect to a Control4 controller before opening presets.')
    return presetsForCurrentController()
  })
  register('savePreset', validatePresetDraft, preset => {
    if (!currentEndpoint || !controller().connected) throw new Error('Connect to a Control4 controller before saving a preset.')
    const presets = getSettings()?.presets ?? []
    if (presets.length >= MAX_PRESETS) throw new Error(`You can save up to ${MAX_PRESETS} Control4 presets.`)
    const next = [...presets, { id: randomUUID(), ...preset, controller: currentEndpoint }]
    saveSettings({ presets: next })
    updatePresetChoices()
    return presetsForCurrentController()
  })
  register('deletePreset', value => text(value, 'preset ID', 36), presetId => {
    if (!currentEndpoint || !controller().connected) throw new Error('Connect to a Control4 controller before editing presets.')
    const presets = getSettings()?.presets ?? []
    const match = presets.find(preset => preset.id === presetId &&
      preset.controller.host === currentEndpoint.host && preset.controller.port === currentEndpoint.port)
    if (!match) throw new Error('That preset is not saved for this controller.')
    const next = presets.filter(preset => preset.id !== presetId)
    saveSettings({ presets: next })
    updatePresetChoices()
    return presetsForCurrentController()
  })
  register('getRoomStatuses', noInput, () => controller().getRoomStatuses())
  register('selectSource', value => {
    if (typeof value === 'string') return parseSourceValue(value)
    object(value, ['roomId', 'kind', 'sourceId'])
    if (value.kind !== 'video' && value.kind !== 'audio') throw new Error('Invalid Control4 source type.')
    return { roomId: id(value.roomId), kind: value.kind, sourceId: id(value.sourceId) }
  }, options => controller().selectSource(options))
  register('pressButton', id, buttonId => controller().pressButton(buttonId))
  register('runMacro', id, macroId => controller().runMacro(macroId))
  register('pressKey', value => {
    object(value, ['roomId', 'remoteId', 'keyId'])
    return { roomId: id(value.roomId), remoteId: id(value.remoteId), keyId: id(value.keyId) }
  }, options => controller().pressKey(options))
  register('roomOff', id, roomId => controller().roomOff(roomId))
  register('setMuted', value => {
    object(value, ['roomId', 'muted'])
    if (typeof value.muted !== 'boolean') throw new Error('Invalid Control4 mute state.')
    return { roomId: id(value.roomId), muted: value.muted }
  }, options => controller().setMuted(options))
  register('setVolume', value => {
    object(value, ['roomId', 'level'])
    if (!Number.isInteger(value.level) || value.level < 0 || value.level > 100) throw new Error('Invalid Control4 volume.')
    return { roomId: id(value.roomId), level: value.level }
  }, options => controller().setVolume(options))
  register('stepVolume', value => {
    object(value, ['roomId', 'direction'])
    if (value.direction !== 'up' && value.direction !== 'down') throw new Error('Invalid Control4 volume direction.')
    return { roomId: id(value.roomId), direction: value.direction }
  }, options => controller().stepVolume(options))
  register('runPreset', value => {
    if (typeof value !== 'string' || !PRESET_ID.test(value)) throw new Error('Invalid Control4 preset ID.')
    return value
  }, async presetId => {
    if (!currentEndpoint || !controller().connected) throw new Error('Connect to a Control4 controller before running a preset.')
    const preset = presetsForCurrentController().find(entry => entry.id === presetId)
    if (!preset) throw new Error('That preset is not saved for this controller.')
    const device = automationDevice
    for (const [index, step] of preset.steps.entries()) {
      try {
        if (!controller().connected || automationDevice !== device) throw new Error('Control4 connection was cancelled.')
        switch (step.type) {
          case 'selectSource':
            await actions.selectSource({ roomId: step.roomId, kind: step.kind, sourceId: step.sourceId })
            break
          case 'setVolume':
            await actions.setVolume({ roomId: step.roomId, level: step.level })
            break
          case 'setMuted':
            await actions.setMuted({ roomId: step.roomId, muted: step.muted })
            break
          case 'roomOff':
            await actions.roomOff(step.roomId)
            break
          case 'pressButton':
            await actions.pressButton(step.buttonId)
            break
          case 'runMacro':
            await actions.runMacro(step.macroId)
            break
          default:
            throw new Error('Unsupported preset action.')
        }
      } catch (error) {
        throw new Error(`Step ${index + 1} of ${preset.steps.length} failed. Earlier actions may already have changed the system. ${error.message}`)
      }
    }
  })
  return {
    actions,
    automationValue(method, value) {
      return method === 'selectSource' && typeof value !== 'string' ? sourceValue(value) : value
    },
    get connected() { return backend?.connected === true },
    get automationDevice() { return this.connected ? automationDevice : null },
    reconnect(id) {
      const saved = getSettings()?.endpoint
      if (saved && `${saved.host}:${saved.port}` === id) return actions.connect(saved)
    },
    disconnect() {
      automationDevice = null
      currentEndpoint = null
      return backend?.disconnect()
    }
  }
}

module.exports = { manifest, createIntegration }
