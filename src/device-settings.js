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
  if (settings.control4Enabled !== undefined && typeof settings.control4Enabled !== 'boolean') {
    throw new Error('Invalid saved Control4 enabled setting.')
  }
  return {
    projectorDisplayId, projectorAspectRatio,
    ...(settings.control4Enabled === undefined ? {} : { control4Enabled: settings.control4Enabled })
  }
}

function selectDisplay(displays, savedId) {
  return displays.find(display => display.id === savedId) || displays[1] || displays[0]
}

module.exports = { readDeviceSettings, validateDeviceSettings, selectDisplay }
