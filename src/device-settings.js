const fs = require('node:fs')
const path = require('node:path')
const { projectorRatios } = require('./presentation')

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
  }
  if (Object.keys(entries).length) device.integrations = entries
  return device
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

module.exports = { readDeviceSettings, validateDeviceSettings, selectDisplay }
