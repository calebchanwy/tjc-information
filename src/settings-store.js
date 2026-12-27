const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { readDeviceSettings, validateDeviceSettings } = require('./device-settings')
const { slides, isCustomSlide, isSavedSlide, validServiceSchedule, optionalSlides } = require('./presentation')
const { resolveLanguage } = require('./i18n/i18n')
const { clearSessionData } = require('./session-data')

const format = 'tjc-information/1'
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const slideId = id => slides.some(slide => slide.id === id) || isCustomSlide(id)

function validateControls(controls) {
  if (!record(controls)) throw new Error('Missing Control Center settings')
  const { drafts, shared, settings, hiddenSlides, language, slideLanguage, panels, currentType, outputOrder, editorOrder } = controls
  if (controls.primaryLanguage !== undefined || controls.secondaryLanguage !== undefined) {
    const pair = require('./i18n/i18n').resolveProjectorLanguages(controls.primaryLanguage, controls.secondaryLanguage)
    if (pair.primary !== controls.primaryLanguage || pair.secondary !== controls.secondaryLanguage) throw new Error('Invalid projector languages')
  }
  if (!record(drafts) || !Object.entries(drafts).every(([id, draft]) => slideId(id) && record(draft)) ||
      !slideId(currentType) || !Array.isArray(hiddenSlides) || !hiddenSlides.every(id => optionalSlides.includes(id)) ||
      !record(shared) || !['englishTitle', 'chineseTitle', 'service'].every(key => typeof shared[key] === 'string') ||
      typeof shared.showReminder !== 'boolean') throw new Error('Invalid saved slides')
  for (const [order, name] of [[outputOrder, 'projector output'], [editorOrder, 'editor slide']]) {
    if (order !== undefined && (!Array.isArray(order) ||
        order.some(id => !slideId(id) || !isSavedSlide(id, drafts)) ||
        new Set(order).size !== order.length)) throw new Error(`Invalid ${name} order`)
  }
  if (!record(settings) || !['autofill', 'scheduleEnabled'].every(key => typeof settings[key] === 'boolean') ||
      !['maxHymns', 'maxHymnal', 'maxCommunion'].every(key => Number.isSafeInteger(settings[key]) && settings[key] >= 1) ||
      !['undefined', 'boolean'].includes(typeof settings.showHymnTitles) ||
      !['undefined', 'boolean'].includes(typeof settings.matchHymnTitleSize) ||
      !['undefined', 'boolean'].includes(typeof settings.autoFitTitles) ||
      !validServiceSchedule(settings.serviceSchedule)) throw new Error('Invalid presentation settings')
  if (language !== resolveLanguage(language) || ![undefined, 'zh-Hant', 'zh-Hans'].includes(slideLanguage) ||
      typeof panels?.editorExpanded !== 'boolean' ||
      typeof panels.sidebarCollapsed !== 'boolean' || !['auto', '16/9', '4/3', '16/10', '21/9'].includes(panels.previewShape)) {
    throw new Error('Invalid Control Center preferences')
  }
}

function validateBackup(data, allowEmptyControls = false) {
  if (data?.format !== format) throw new Error('Unsupported settings backup')
  if (!allowEmptyControls || data.controls !== null) validateControls(data.controls)
  return { format, controls: data.controls, device: validateDeviceSettings(data.device) }
}

// Deleted custom slide numbers can be reused, including after a switch to Standard.
function deviceForSlides(device, { drafts }) {
  if (!device.automations?.length) return device
  const retained = target => isSavedSlide(target.value, drafts)
  const automations = device.automations.filter(rule => retained(rule.trigger) && retained(rule.action))
  return automations.length === device.automations.length ? device : { ...device, automations }
}

function readBackup(file, allowEmptyControls = false) {
  return validateBackup(JSON.parse(fs.readFileSync(file, 'utf8')), allowEmptyControls)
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

async function writeJSONAsync(file, data, shouldCommit) {
  const temporary = `${file}.${randomUUID()}.tmp`
  let handle
  let temporaryExists = true
  try {
    await fs.promises.mkdir(path.dirname(file), { recursive: true })
    handle = await fs.promises.open(temporary, 'wx', 0o600)
    await handle.writeFile(JSON.stringify(data))
    await handle.sync()
    await handle.close()
    handle = null
    if (shouldCommit()) {
      fs.renameSync(temporary, file)
      temporaryExists = false
    }
  } finally {
    if (handle) await handle.close()
    if (temporaryExists) await fs.promises.rm(temporary, { force: true })
  }
}

function createSettingsStore(directory) {
  const file = path.join(directory, 'profile.json')
  let current
  let desired
  // Synchronous flushes invalidate asynchronous snapshots that have not reached the queue yet.
  let writeVersion = 0
  let writes = Promise.resolve()
  function persist(next) {
    if (!current) throw new Error('Settings could not be loaded')
    const previousVersion = writeVersion
    writeVersion++
    try {
      fs.mkdirSync(directory, { recursive: true })
      writeJSON(file, next)
      current = next
      desired = next
    } catch (error) {
      writeVersion = previousVersion
      throw error
    }
  }
  function enqueueWrite(next) {
    const version = ++writeVersion
    desired = next
    const operation = writes.then(async () => {
      if (!current) throw new Error('Settings could not be loaded')
      if (version === writeVersion) {
        await writeJSONAsync(file, next, () => version === writeVersion)
        if (version === writeVersion) {
          current = next
          desired = next
        }
      }
      return true
    })
    // A later integration update must not flush a rejected snapshot.
    writes = operation.catch(() => {
      if (version === writeVersion) desired = current
    })
    return operation
  }
  return {
    get controls() { return current?.controls },
    get device() { return desired?.device ?? current?.device },
    load() {
      try {
        current = readBackup(file, true)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        current = { format, controls: null, device: readDeviceSettings(directory) }
      }
      desired = current
      return current
    },
    save(controls, device = desired?.device ?? current?.device) {
      if (!current) throw new Error('Settings could not be loaded')
      validateControls(controls)
      const next = { format, controls, device: deviceForSlides(validateDeviceSettings(device), controls) }
      persist(next)
    },
    saveAsync(controls) {
      if (!current) throw new Error('Settings could not be loaded')
      validateControls(controls)
      return enqueueWrite({ format, controls, device: deviceForSlides(this.device, controls) })
    },
    clearSession() {
      if (!current) throw new Error('Settings could not be loaded')
      const controls = desired?.controls ?? current.controls
      if (!controls) return
      this.save(clearSessionData(controls))
    },
    saveDevice(device) {
      this.save(desired?.controls ?? current?.controls, { ...this.device, ...device })
    },
    saveDeviceAsync(device) {
      if (!current) throw new Error('Settings could not be loaded')
      const validated = validateDeviceSettings({ ...this.device, ...device })
      return enqueueWrite({ format, controls: desired?.controls ?? current.controls, device: validated })
    },
    updateIntegration(id, changes) {
      if (!current) throw new Error('Settings could not be loaded')
      if (typeof id !== 'string' || !record(changes)) throw new Error('Invalid integration settings.')
      const integrations = this.device.integrations ?? {}
      const options = { enabled: false, ...integrations[id], ...changes }
      const device = validateDeviceSettings({ ...this.device, integrations: { ...integrations, [id]: options } })
      persist({ format, controls: desired?.controls ?? current.controls, device })
    },
    exportTo(destination) {
      if (!current?.controls) throw new Error('No saved settings available')
      writeJSON(destination, current)
    },
    // Removes every saved file so the next launch starts from the app defaults.
    reset() {
      // Invalidates writes that are still waiting in the queue.
      writeVersion++
      let names = []
      try {
        names = fs.readdirSync(directory)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      for (const name of names) {
        if (['profile.json', 'device-settings.json', 'before-restore.json'].includes(name) ||
            (name.startsWith('profile.json.') && name.endsWith('.tmp'))) {
          fs.rmSync(path.join(directory, name), { force: true })
        }
      }
      current = { format, controls: null, device: { projectorDisplayId: null, projectorAspectRatio: 'auto' } }
      desired = current
    },
    restore(backup) {
      const next = validateBackup(backup)
      fs.mkdirSync(directory, { recursive: true })
      if (fs.existsSync(file)) fs.copyFileSync(file, path.join(directory, 'before-restore.json'))
      const previousVersion = writeVersion
      writeVersion++
      try {
        writeJSON(file, next)
        current = next
        desired = next
      } catch (error) {
        writeVersion = previousVersion
        throw error
      }
    }
  }
}

module.exports = { createSettingsStore, readBackup }
