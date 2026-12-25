const fs = require('node:fs')
const path = require('node:path')
const { projectorRatios, slides, isCustomSlide } = require('./presentation')
const { validPresets } = require('./control4-presets')
const { validControl4AutomationValue } = require('./control4-automation')

function readDeviceSettings(directory) {
  let contents
  try {
    contents = fs.readFileSync(path.join(directory, 'device-settings.json'), 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return { projectorDisplayId: null, projectorAspectRatio: 'auto' }
    throw error
  }
  return validateDeviceSettings(JSON.parse(contents))
}

function validateDeviceSettings(settings) {
  if (!settings || (settings.projectorDisplayId !== null && !Number.isInteger(settings.projectorDisplayId))) {
    throw new Error('Invalid saved projector monitor setting.')
  }
  const { projectorDisplayId, projectorAspectRatio = 'auto' } = settings
  if (!projectorRatios.includes(projectorAspectRatio)) throw new Error('Invalid saved projector aspect ratio.')
  const device = { projectorDisplayId, projectorAspectRatio }
  const { integrations = {}, control4Enabled, control4Controller } = settings
  if (!record(integrations)) throw new Error('Invalid saved integrations.')
  const entries = { ...integrations }
  // Migrate pre-edition profiles even when opening them in Standard.
  if (!Object.hasOwn(entries, 'control4') && (control4Enabled !== undefined || control4Controller !== undefined)) {
    entries.control4 = { enabled: control4Enabled === undefined ? false : control4Enabled }
    if (control4Controller !== undefined) entries.control4.endpoint = control4Controller
  }
  for (const [id, options] of Object.entries(entries)) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || !record(options) || typeof options.enabled !== 'boolean') {
      throw new Error(`Invalid saved integration settings for ${id}.`)
    }
    if (options.endpoint !== undefined) {
      if (!validEndpoint(options.endpoint)) throw new Error(`Invalid saved ${id} address.`)
      const { host, port } = options.endpoint
      entries[id] = { ...options, endpoint: { host, port } }
    }
    if (options.presets !== undefined) {
      if (id !== 'control4' || !validPresets(options.presets, validEndpoint)) {
        throw new Error(`Invalid saved ${id} presets.`)
      }
      entries[id] = { ...entries[id], presets: options.presets }
    }
  }
  if (Object.keys(entries).length) device.integrations = entries
  if (settings.automations !== undefined) {
    if (!validAutomations(settings.automations)) throw new Error('Invalid saved automations.')
    device.automations = settings.automations
  }
  return device
}

function validAutomations(rules) {
  if (!Array.isArray(rules)) return false
  const ids = new Set()
  const destinations = new Set()
  for (const rule of rules) {
    if (!record(rule)) return false
    const { id, trigger, action, enabled } = rule
    if (typeof id !== 'string' || !id || ids.has(id) || typeof enabled !== 'boolean' ||
        !validAutomationTarget(trigger) || !validAutomationTarget(action) || trigger.provider === action.provider) return false
    const { provider, deviceId, deviceName, method, value, name } = trigger
    const binding = JSON.stringify([provider, deviceId, deviceName, method, value, name, action.provider])
    if (destinations.has(binding)) return false
    ids.add(id)
    destinations.add(binding)
  }
  return true
}

function validAutomationTarget(target) {
  if (!record(target)) return false
  const { provider, value, method, name, deviceId, deviceName } = target
  if (provider === 'projector') {
    return Object.keys(target).length === 2 &&
      (value === 'blank' || slides.some(slide => slide.id === value) || isCustomSlide(value))
  }
  return Object.keys(target).length === 6 && typeof provider === 'string' && /^[a-z][a-z0-9-]*$/.test(provider) &&
    typeof method === 'string' && method.length > 0 &&
    ((Number.isSafeInteger(value) && value > 0) || (provider === 'control4' && validControl4AutomationValue(method, value))) &&
    typeof name === 'string' &&
    typeof deviceId === 'string' && deviceId.length > 0 && typeof deviceName === 'string'
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validEndpoint(endpoint) {
  const { host, port } = endpoint ?? {}
  return typeof host === 'string' && host.length > 0 && host.length <= 253 && [...host].every(char => char > ' ' && char !== '\x7f') &&
    Number.isInteger(port) && port >= 1 && port <= 65535
}

function selectDisplay(displays, savedId) {
  return displays.find(display => display.id === savedId) || displays[1] || displays[0]
}

module.exports = { readDeviceSettings, validateDeviceSettings, validAutomationTarget, selectDisplay }
