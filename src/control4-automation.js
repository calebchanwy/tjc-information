const PRESET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function sourceValue({ roomId, kind, sourceId }) {
  if (!Number.isSafeInteger(roomId) || roomId <= 0 ||
      !Number.isSafeInteger(sourceId) || sourceId <= 0 || !['video', 'audio'].includes(kind)) {
    throw new Error('Invalid Control4 source.')
  }
  return `${kind}:${roomId}:${sourceId}`
}

function parseSourceValue(value) {
  if (typeof value !== 'string') throw new Error('Invalid Control4 source.')
  const match = /^(video|audio):([1-9]\d*):([1-9]\d*)$/.exec(value)
  if (!match) throw new Error('Invalid Control4 source.')
  const source = { kind: match[1], roomId: Number(match[2]), sourceId: Number(match[3]) }
  if (sourceValue(source) !== value) throw new Error('Invalid Control4 source.')
  return source
}

function validControl4AutomationValue(method, value) {
  if (method === 'runPreset') return typeof value === 'string' && PRESET_ID.test(value)
  if (method !== 'selectSource') return false
  try {
    parseSourceValue(value)
    return true
  } catch {
    return false
  }
}

module.exports = { PRESET_ID, sourceValue, parseSourceValue, validControl4AutomationValue }
