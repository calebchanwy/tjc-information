const assert = require('node:assert/strict')
const test = require('node:test')
const { createIntegration } = require('../src/integrations/obsbot/ipc')
const { createDriver } = require('../src/integrations/obsbot/usb')

const tiny = {
  controls: {
    pan: { min: -468000, max: 468000, step: 3600, value: 0 },
    tilt: { min: -324000, max: 324000, step: 3600, value: 0 },
    zoom: { min: 0, max: 100, step: 1, value: 35 },
    autoFocus: { min: 0, max: 1, step: 1, value: 1 },
    focus: { min: 0, max: 100, step: 1, value: 50 }
  },
  tracking: 0, asleep: false, hdr: false, presets: [1, 3]
}
const meet = { controls: { zoom: { min: 100, max: 300, step: 10, value: 150 } } }

function setup(write = () => true) {
  const calls = []
  const settings = {}
  let selected
  const integration = createIntegration({
    getSettings: () => settings,
    saveSettings: changes => Object.assign(settings, changes),
    createDriver: () => ({
      running: true,
      close() { this.running = false },
      async request(action, ...args) {
        calls.push([action, ...args])
        if (action === 'list') return [{ name: 'OBSBOT Tiny 2 Lite', key: 'usb-1' }, { name: 'OBSBOT Meet', key: 'usb-2' }]
        if (action === 'open') selected = args[0] === 0 ? tiny : meet
        if (action === 'read' || action === 'open') return structuredClone(selected)
        return write(action, ...args)
      }
    })
  })
  const { actions: api } = integration
  async function connect(index = 0) {
    const cameras = await api.listCameras()
    return api.connect(cameras[index].id)
  }
  return { integration, api, calls, settings, connect }
}

test('discovery owns a single helper even while it is being built, and closing cancels startup', async () => {
  const build = Promise.withResolvers()
  const driver = createDriver(() => build.promise)
  const discovery = driver.request('list')
  const second = driver.request('list')
  await driver.close()
  build.resolve('must-not-launch')
  await Promise.all([
    assert.rejects(discovery, /disconnected/),
    assert.rejects(second, /already pending/)
  ])
  assert.equal(driver.running, false)
})

test('OBSBOT selects an enumerated USB camera and sends bounded absolute moves rather than an open-ended slew', async () => {
  const { integration, api, calls, connect } = setup()
  assert.equal(integration.connected, false)
  await assert.rejects(api.connect('/dev/video0'), /USB list/)
  assert.deepEqual(calls, [])
  const state = await connect()
  assert.equal(state.name, 'OBSBOT Tiny 2 Lite')
  await api.move({ direction: 'left', steps: 5 })
  await api.move({ direction: 'up', steps: 1 })
  await api.move({ direction: 'center', steps: 5 })
  assert.deepEqual(calls.slice(2), [['aim', 18000, 0], ['aim', 18000, 3600], ['aim', 0, 0]])
  for (let i = 0; i < 10; ++i) await api.move({ direction: 'down', steps: 10 })
  assert.deepEqual(calls.at(-1), ['aim', 0, -324000])
  await api.setZoom(80)
  await api.recallPreset(3)
  assert.deepEqual(calls.slice(-3), [['zoom', 80], ['preset', 3], ['read']])
  const count = calls.length
  await assert.rejects(api.recallPreset(2), /not available/)
  await assert.rejects(api.setZoom(101), /Invalid/)
  await assert.rejects(api.setZoom('0\nsleep 1'), /Invalid/)
  await assert.rejects(api.move({ direction: 'constructor', steps: 1 }), /Invalid/)
  await assert.rejects(api.move({ direction: 'left', steps: 999 }), /Invalid/)
  assert.equal(calls.length, count)
  await integration.disconnect()
  await assert.rejects(api.recallPreset(1), /Connect/)
})

test('camera-specific features respect the driver ranges, sleep, tracking and focus mode', async () => {
  const { integration, api, calls, connect } = setup()
  await connect()
  assert.throws(() => api.setFocus(20), /auto focus/)
  await api.setHDR(true)
  await api.setTracking(2)
  await assert.rejects(api.move({ direction: 'right', steps: 1 }), /tracking/)
  await api.setSleep(true)
  await assert.rejects(api.setTracking(0), /Wake/)
  await api.setSleep(false)
  assert.deepEqual(calls.slice(2), [['hdr', 1], ['tracking', 2], ['sleep', 1], ['sleep', 0]])
  await integration.disconnect()
  const state = await connect(1)
  assert.equal(state.name, 'OBSBOT Meet')
  const count = calls.length
  await assert.rejects(api.move({ direction: 'left', steps: 1 }), /unsupported/)
  await assert.rejects(api.setZoom(155), /unsupported/)
  await assert.rejects(api.setTracking(1), /unsupported/)
  await assert.rejects(api.recallPreset(1), /not available/)
  await assert.rejects(api.setSleep(true), /Invalid/)
  assert.equal(calls.length, count)
  await api.setZoom(160)
  assert.deepEqual(calls.at(-1), ['zoom', 160])
})

test('a rejected USB write cannot report a new position or leave the camera connected', async () => {
  const { api, integration, connect } = setup(() => false)
  await connect()
  await assert.rejects(api.setZoom(41), /response/)
  assert.equal(integration.connected, false)
  await assert.rejects(api.refresh(), /Connect/)
})

test('camera presets replace the previous framing before the next manual nudge', async () => {
  const { api, calls, connect } = setup()
  await connect()
  await api.move({ direction: 'right', steps: 10 })
  await api.setZoom(90)
  const after = await api.recallPreset(1)
  assert.equal(after.controls.zoom.value, 35)
  await api.move({ direction: 'left', steps: 1 })
  assert.deepEqual(calls.at(-1), ['aim', 3600, 0])
})

test('local views use fresh framing, stay scoped to the camera and validate a whole backup before moving', async () => {
  const { integration, api, calls, settings, connect } = setup()
  await connect()
  await api.setZoom(100)
  const saved = await api.saveView({ slot: 2, name: ' Pulpit ' })
  assert.deepEqual(saved.views, [null, 'Pulpit', null])
  await integration.disconnect()
  assert.deepEqual((await connect(1)).views, [null, null, null])
  await api.saveView({ slot: 2, name: 'Hall' })
  await integration.disconnect()
  assert.equal((await connect()).views[1], 'Pulpit')
  await api.recallView(2)
  assert.deepEqual(calls.slice(-2), [['aim', 0, 0], ['zoom', 35]])
  Object.values(settings.views)[0][1].zoom = -1
  const count = calls.length
  await assert.rejects(api.recallView(2), /Invalid/)
  assert.equal(calls.length, count)
})

test('a view recall interrupted by shutdown cannot send its zoom to a replacement camera', async () => {
  const started = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const calls = []
  let settings = {}
  const integration = createIntegration({
    getSettings: () => settings,
    saveSettings: value => { settings = value },
    createDriver: () => ({
      running: true, close() { this.running = false },
      request(action) {
        calls.push(action)
        if (action === 'list') return [{ key: 'usb', name: 'Tiny' }]
        if (action === 'aim') { started.resolve(); return finish.promise }
        return structuredClone(tiny)
      }
    })
  })
  const api = integration.actions
  await api.connect((await api.listCameras())[0].id)
  await api.saveView({ name: 'Front', slot: 1 })
  const recall = api.recallView(1)
  await started.promise
  await integration.disconnect()
  await api.connect((await api.listCameras())[0].id)
  finish.resolve(true)
  await assert.rejects(recall, /session ended/)
  assert.equal(calls.includes('zoom'), false)
  assert.equal(integration.connected, true)
})
