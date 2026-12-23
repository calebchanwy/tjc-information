const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { validateDeviceSettings } = require('../src/device-settings')
const { createSettingsStore } = require('../src/settings-store')

test('Control4 settings validate the enabled flag and controller address and preserves older device settings', () => {
  const old = { projectorDisplayId: null, projectorAspectRatio: 'auto' }
  assert.deepEqual(validateDeviceSettings(old), old)
  assert.deepEqual(validateDeviceSettings({ ...old, control4Enabled: true }), { ...old, control4Enabled: true })
  assert.throws(() => validateDeviceSettings({ ...old, control4Enabled: 'true' }), /Control4/)
  const controller = { host: '192.168.1.20', port: 5020 }
  assert.deepEqual(validateDeviceSettings({ ...old, control4Controller: { ...controller, extra: 1 } }),
    { ...old, control4Controller: controller })
  for (const invalid of [null, { host: '', port: 5020 }, { host: 'a b', port: 5020 }, { host: '192.168.1.20', port: 0 }, { host: '192.168.1.20', port: '5020' }]) {
    assert.throws(() => validateDeviceSettings({ ...old, control4Controller: invalid }), /Control4 controller/)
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
    assert.equal(first.load().device.control4Enabled, undefined)
    first.setControl4Enabled(true)
    assert.equal(first.device.control4Enabled, true)
    const second = createSettingsStore(directory)
    assert.equal(second.load().device.control4Enabled, true)
    second.setControl4Enabled(false)
    second.setControl4Controller({ host: '192.168.1.20', port: 5020 })
    const third = createSettingsStore(directory).load().device
    assert.equal(third.control4Enabled, false)
    assert.deepEqual(third.control4Controller, { host: '192.168.1.20', port: 5020 })
    assert.throws(() => second.setControl4Enabled('false'), /Control4/)
  } finally {
    Object.assign(fs, originals)
  }
})
