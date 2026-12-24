const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { validateDeviceSettings } = require('../src/device-settings')
const { createSettingsStore } = require('../src/settings-store')

test('legacy Control4 preferences migrate without enabling profiles that only remember an address', () => {
  const old = { projectorDisplayId: null, projectorAspectRatio: 'auto' }
  assert.deepEqual(validateDeviceSettings(old), old)
  assert.deepEqual(validateDeviceSettings({ ...old, control4Enabled: true }),
    { ...old, integrations: { control4: { enabled: true } } })
  assert.throws(() => validateDeviceSettings({ ...old, control4Enabled: 'true' }), /control4/)
  const controller = { host: '192.168.1.20', port: 5020 }
  assert.deepEqual(validateDeviceSettings({ ...old, control4Controller: { ...controller, extra: 1 } }),
    { ...old, integrations: { control4: { enabled: false, endpoint: controller } } })
  for (const invalid of [null, { host: '', port: 5020 }, { host: 'a b', port: 5020 }, { host: '192.168.1.20', port: 0 }, { host: '192.168.1.20', port: '5020' }]) {
    assert.throws(() => validateDeviceSettings({ ...old, control4Controller: invalid }), /control4 address/)
    assert.throws(() => validateDeviceSettings({ ...old, integrations: { control4: { enabled: true, endpoint: invalid } } }), /control4 address/)
  }
})

test('saved Control4 presets accept supported actions and reject malformed or unsafe entries', () => {
  const base = {
    id: '123e4567-e89b-42d3-a456-426614174000',
    name: 'Movie night',
    controller: { host: '192.168.1.20', port: 5020 },
    steps: [{ type: 'roomOff', roomId: 22 }]
  }
  const settings = {
    projectorDisplayId: null,
    projectorAspectRatio: 'auto',
    integrations: { control4: { enabled: true, presets: [base] } }
  }
  assert.deepEqual(validateDeviceSettings(settings).integrations.control4.presets, [base])
  const invalid = [
    { ...base, steps: [{ type: 'execute', command: 'raw' }] },
    { ...base, steps: [{ type: 'setVolume', roomId: 22, level: 101 }] },
    { ...base, controller: { ...base.controller, extra: true } },
    { ...base, steps: [] },
    { ...base, id: 'not-a-uuid' }
  ]
  for (const preset of invalid) {
    assert.throws(() => validateDeviceSettings({
      ...settings,
      integrations: { control4: { enabled: true, presets: [preset] } }
    }), /presets/)
  }
})

test('Control4 enabled state and controller address persist even before presentation settings exist', () => {
  const originals = Object.fromEntries(['readFileSync', 'writeFileSync', 'renameSync', 'rmSync', 'mkdirSync']
    .map(name => [name, fs[name]]))
  const files = new Map()
  fs.readFileSync = file => {
    if (!files.has(file)) {
      const error = new Error('not found')
      error.code = 'ENOENT'
      throw error
    }
    return files.get(file)
  }
  fs.writeFileSync = (file, value) => files.set(file, value)
  fs.renameSync = (from, to) => { files.set(to, files.get(from)); files.delete(from) }
  fs.rmSync = file => files.delete(file)
  fs.mkdirSync = () => {}
  try {
    const directory = path.join(__dirname, 'control4-test-profile')
    const first = createSettingsStore(directory)
    assert.equal(first.load().device.integrations, undefined)
    first.updateIntegration('control4', { enabled: true })
    assert.equal(first.device.integrations.control4.enabled, true)
    const second = createSettingsStore(directory)
    assert.equal(second.load().device.integrations.control4.enabled, true)
    second.updateIntegration('control4', { endpoint: { host: '192.168.1.20', port: 5020 } })
    second.updateIntegration('control4', { enabled: false })
    const third = createSettingsStore(directory).load().device.integrations.control4
    assert.equal(third.enabled, false)
    assert.deepEqual(third.endpoint, { host: '192.168.1.20', port: 5020 })
    assert.throws(() => second.updateIntegration('control4', { enabled: 'false' }), /control4/)
  } finally {
    Object.assign(fs, originals)
  }
})
