const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { readDeviceSettings, validateDeviceSettings } = require('./device-settings')
const { slides, isCustomSlide, validServiceSchedule, optionalSlides } = require('./presentation')
const { resolveLanguage } = require('./i18n/i18n')

const format = 'tjc-information/1'
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const slideId = id => slides.some(slide => slide.id === id) || isCustomSlide(id)

function validateControls(controls) {
  if (!record(controls)) throw new Error('Missing Control Center settings')
  const { drafts, shared, settings, hiddenSlides, language, panels, currentType } = controls
  if (!record(drafts) || !Object.entries(drafts).every(([id, draft]) => slideId(id) && record(draft)) ||
      !slideId(currentType) || !Array.isArray(hiddenSlides) || !hiddenSlides.every(id => optionalSlides.includes(id)) ||
      !record(shared) || !['englishTitle', 'chineseTitle', 'service'].every(key => typeof shared[key] === 'string') ||
      typeof shared.showReminder !== 'boolean') throw new Error('Invalid saved slides')
  if (!record(settings) || !['autofill', 'enter', 'scheduleEnabled'].every(key => typeof settings[key] === 'boolean') ||
      !['maxHymns', 'maxHymnal', 'maxCommunion'].every(key => Number.isSafeInteger(settings[key]) && settings[key] >= 1) ||
      !validServiceSchedule(settings.serviceSchedule)) throw new Error('Invalid presentation settings')
  if (language !== resolveLanguage(language) || typeof panels?.editorExpanded !== 'boolean' ||
      typeof panels.sidebarCollapsed !== 'boolean' || !['auto', '16/9', '4/3', '16/10', '21/9'].includes(panels.previewShape)) {
    throw new Error('Invalid Control Center preferences')
  }
}

function validateBackup(data) {
  if (data?.format !== format) throw new Error('Unsupported settings backup')
  validateControls(data.controls)
  return { format, controls: data.controls, device: validateDeviceSettings(data.device) }
}

function readBackup(file) {
  return validateBackup(JSON.parse(fs.readFileSync(file, 'utf8')))
}

function legacyBackup(directory, { drafts, panels }) {
  const saved = JSON.parse(drafts)
  if (!record(saved?.settings)) throw new Error('No saved slides in the previous profile')
  return validateBackup({
    format,
    device: readDeviceSettings(directory),
    controls: {
      ...saved,
      settings: { serviceSchedule: [], scheduleEnabled: true, ...saved.settings },
      language: 'en',
      panels: { editorExpanded: false, sidebarCollapsed: true, previewShape: 'auto', ...JSON.parse(panels) }
    }
  })
}

function writeJSON(file, data) {
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(temporary, JSON.stringify(data), { mode: 0o600, flag: 'wx', flush: true })
    fs.renameSync(temporary, file)
  } finally {
    fs.rmSync(temporary, { force: true })
  }
}

function createSettingsStore(directory) {
  const file = path.join(directory, 'profile.json')
  let current
  return {
    get controls() { return current?.controls },
    load() {
      try {
        current = readBackup(file)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        current = { format, controls: null, device: readDeviceSettings(directory) }
      }
      return current
    },
    save(controls, device = current?.device) {
      if (!current) throw new Error('Settings could not be loaded')
      validateControls(controls)
      const next = { format, controls, device: validateDeviceSettings(device) }
      fs.mkdirSync(directory, { recursive: true })
      writeJSON(file, next)
      current = next
    },
    saveDevice(device) {
      this.save(current?.controls, device)
    },
    exportTo(destination) {
      if (!current?.controls) throw new Error('No saved settings available')
      writeJSON(destination, current)
    },
    restore(backup) {
      const next = validateBackup(backup)
      fs.mkdirSync(directory, { recursive: true })
      if (fs.existsSync(file)) fs.copyFileSync(file, path.join(directory, 'before-restore.json'))
      writeJSON(file, next)
      current = next
    }
  }
}

module.exports = { createSettingsStore, readBackup, legacyBackup }
