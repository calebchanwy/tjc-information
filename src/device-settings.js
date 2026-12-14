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
  const settings = JSON.parse(contents)
  if (!settings || (settings.projectorDisplayId !== null && !Number.isInteger(settings.projectorDisplayId))) {
    throw new Error('Invalid saved projector monitor setting.')
  }
  const { projectorDisplayId, projectorAspectRatio = 'auto' } = settings
  if (!projectorRatios.includes(projectorAspectRatio)) throw new Error('Invalid saved projector aspect ratio.')
  return { projectorDisplayId, projectorAspectRatio }
}

function writeDeviceSettings(directory, settings) {
  fs.mkdirSync(directory, { recursive: true })
  const temporary = path.join(directory, 'device-settings.json.tmp')
  try {
    fs.writeFileSync(temporary, JSON.stringify(settings, null, 2), { mode: 0o600 })
    fs.renameSync(temporary, path.join(directory, 'device-settings.json'))
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
}

function selectDisplay(displays, savedId) {
  return displays.find(display => display.id === savedId) || displays[1] || displays[0]
}

module.exports = { readDeviceSettings, writeDeviceSettings, selectDisplay }
