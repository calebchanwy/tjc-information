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
  return { projectorDisplayId, projectorAspectRatio }
}

function selectDisplay(displays, savedId) {
  return displays.find(display => display.id === savedId) || displays[1] || displays[0]
}

module.exports = { readDeviceSettings, validateDeviceSettings, selectDisplay }
