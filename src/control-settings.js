// Load before localisation and the editors initialise. Old releases saved
// three separate values; leave them intact after the first successful import.
window.controlSettings = (() => {
  const api = window.electronAPI
  const draftsKey = 'tjc-presentation-drafts-v1'
  const panelsKey = 'tjc-slide-panels-v1'
  const languageKey = 'tjc-control-center-language'
  const queue = window.createSettingsSaveQueue(async controls => {
    if (api?.saveSettings) return api.saveSettings(controls)
    localStorage.setItem(draftsKey, JSON.stringify(controls))
    localStorage.setItem(panelsKey, JSON.stringify(controls.panels))
    localStorage.setItem(languageKey, controls.language)
    return { ok: true }
  })
  let profile
  try {
    profile = api?.loadSettings?.() ?? { ok: true }
    if (!profile.ok) throw new Error('Cannot read saved settings')
    if (!profile.controls) {
      const drafts = localStorage.getItem(draftsKey)
      const panels = localStorage.getItem(panelsKey)
      const controls = {
        ...(drafts === null ? { drafts: {} } : JSON.parse(drafts)),
        panels: panels === null ? {} : JSON.parse(panels),
        language: localStorage.getItem(languageKey)
      }
      if (!controls.drafts || typeof controls.drafts !== 'object' || Array.isArray(controls.drafts)) {
        throw new Error('Invalid saved slide drafts')
      }
      profile = { ...profile, controls: api?.loadSettings ? window.clearSessionData(controls) : controls, needsMigration: true }
    }
  } catch (error) {
    console.error('Unable to load Control Center settings', error)
    return { ok: false }
  }
  return {
    ...profile,
    save(controls) {
      return queue.enqueue(structuredClone(controls))
    },
    // The caller owns an isolated snapshot and must not mutate it after enqueueing.
    saveSnapshot(snapshot) {
      return queue.enqueue(snapshot)
    },
    flush(controls) {
      if (api?.saveSettings) {
        if (!api.flushSettings?.(controls)) throw new Error('Unable to write settings')
      } else {
        localStorage.setItem(draftsKey, JSON.stringify(controls))
        localStorage.setItem(panelsKey, JSON.stringify(controls.panels))
        localStorage.setItem(languageKey, controls.language)
      }
      queue.cancelPending()
      return true
    }
  }
})()
