const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const settings = require('../src/device-settings')

test('device monitor preference persists across reads and leaves no temporary file', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tjc-monitor-test-'))
  try {
    assert.equal(settings.readDeviceSettings(directory).projectorDisplayId, null)
    settings.writeDeviceSettings(directory, { projectorDisplayId: 12345 })
    assert.equal(settings.readDeviceSettings(directory).projectorDisplayId, 12345)
    assert.equal(settings.readDeviceSettings(directory).projectorAspectRatio, 'auto')
    settings.writeDeviceSettings(directory, { projectorDisplayId: 67890, projectorAspectRatio: '4/3' })
    assert.equal(settings.readDeviceSettings(directory).projectorDisplayId, 67890)
    assert.equal(settings.readDeviceSettings(directory).projectorAspectRatio, '4/3')
    assert.deepEqual(fs.readdirSync(directory), ['device-settings.json'])
    fs.writeFileSync(path.join(directory, 'device-settings.json'), '{"projectorDisplayId":"bad"}')
    assert.throws(() => settings.readDeviceSettings(directory), /Invalid saved/)
    fs.writeFileSync(path.join(directory, 'device-settings.json'), '{')
    assert.throws(() => settings.readDeviceSettings(directory), SyntaxError)
  } finally {
    fs.unlinkSync(path.join(directory, 'device-settings.json'))
    fs.rmdirSync(directory)
  }
})

test('startup matches the saved monitor by ID, not its position in the display list', () => {
  const primary = { id: 1 }
  const projector = { id: 2 }
  assert.equal(settings.selectDisplay([primary, projector], 2), projector)
  assert.equal(settings.selectDisplay([projector, primary], 2), projector)
  assert.equal(settings.selectDisplay([primary, projector], 99), projector)
  assert.equal(settings.selectDisplay([primary], 99), primary)
  assert.equal(settings.selectDisplay([primary, projector], null), projector)
})
