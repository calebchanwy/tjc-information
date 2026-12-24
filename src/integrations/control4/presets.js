const MAX_PRESETS = 50
const MAX_PRESET_STEPS = 30
const MAX_PRESET_NAME = 80

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOnlyKeys(value, keys) {
  return record(value) && Object.keys(value).every(key => keys.includes(key))
}

function validId(value) {
  return Number.isSafeInteger(value) && value > 0
}

function validStep(step) {
  if (!record(step) || typeof step.type !== 'string') return false
  switch (step.type) {
    case 'selectSource':
      return hasOnlyKeys(step, ['type', 'roomId', 'kind', 'sourceId']) &&
        validId(step.roomId) && ['video', 'audio'].includes(step.kind) && validId(step.sourceId)
    case 'setVolume':
      return hasOnlyKeys(step, ['type', 'roomId', 'level']) &&
        validId(step.roomId) && Number.isInteger(step.level) && step.level >= 0 && step.level <= 100
    case 'setMuted':
      return hasOnlyKeys(step, ['type', 'roomId', 'muted']) && validId(step.roomId) && typeof step.muted === 'boolean'
    case 'roomOff':
      return hasOnlyKeys(step, ['type', 'roomId']) && validId(step.roomId)
    case 'pressButton':
      return hasOnlyKeys(step, ['type', 'buttonId']) && validId(step.buttonId)
    case 'runMacro':
      return hasOnlyKeys(step, ['type', 'macroId']) && validId(step.macroId)
    default:
      return false
  }
}

function validPresets(presets, validEndpoint) {
  if (!Array.isArray(presets) || presets.length > MAX_PRESETS) return false
  const ids = new Set()
  return presets.every(preset => {
    if (!hasOnlyKeys(preset, ['id', 'name', 'controller', 'steps']) ||
        typeof preset.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(preset.id) ||
        ids.has(preset.id) || typeof preset.name !== 'string' || !preset.name.trim() ||
        preset.name.length > MAX_PRESET_NAME || [...preset.name].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
        !hasOnlyKeys(preset.controller, ['host', 'port']) || !validEndpoint(preset.controller) || !Array.isArray(preset.steps) ||
        preset.steps.length < 1 || preset.steps.length > MAX_PRESET_STEPS || !preset.steps.every(validStep)) return false
    ids.add(preset.id)
    return true
  })
}

function validatePresetDraft(value) {
  if (!hasOnlyKeys(value, ['name', 'steps']) ||
      typeof value.name !== 'string' || !value.name.trim() ||
      value.name.length > MAX_PRESET_NAME || [...value.name].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
      !Array.isArray(value.steps) || value.steps.length < 1 ||
      value.steps.length > MAX_PRESET_STEPS || !value.steps.every(validStep)) {
    throw new Error('Invalid Control4 preset.')
  }
  return { name: value.name.trim(), steps: value.steps }
}

module.exports = { MAX_PRESETS, MAX_PRESET_STEPS, validPresets, validatePresetDraft }
