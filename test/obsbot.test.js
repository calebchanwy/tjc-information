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

test('joystick moves both axes proportionally, clamps limits and reverses manual directions for inverted cameras', async () => {
  const { api, calls, connect, settings, integration } = setup()
  await connect()
  await api.moveVector({ x: .6, y: .8 })
  assert.deepEqual(calls.at(-1), ['aim', -3600, 7200])
  await api.setUpsideDown(true)
  await api.moveVector({ x: .6, y: .8 })
  assert.deepEqual(calls.at(-1), ['aim', 0, 0])
  await api.move({ direction: 'left', steps: 5 })
  assert.deepEqual(calls.at(-1), ['aim', -18000, 0])
  await api.move({ direction: 'up', steps: 1 })
  assert.deepEqual(calls.at(-1), ['aim', -18000, -3600])
  for (let i = 0; i < 70; i++) await api.moveVector({ x: 1, y: 0 })
  assert.deepEqual(calls.at(-1), ['aim', 468000, -3600])
  const count = calls.length
  await api.moveVector({ x: 1, y: 0 })
  await api.moveVector({ x: 0, y: 0 })
  assert.equal(calls.length, count)
  await api.move({ direction: 'center', steps: 5 })
  assert.deepEqual(calls.at(-1), ['aim', 0, 0])
  await api.saveView({ slot: 1, name: 'Front' })
  assert.equal(Object.values(settings.upsideDown)[0], true)
  await integration.disconnect()
  assert.equal((await connect(1)).upsideDown, false)
  await integration.disconnect()
  assert.equal((await connect()).upsideDown, true)
  assert.equal(Object.values(settings.views)[0][0].name, 'Front')
})

test('joystick rejects invalid vectors and respects tracking, sleep and unsupported cameras', async () => {
  const { api, calls, connect, integration } = setup()
  await connect()
  const count = calls.length
  for (const vector of [null, {}, { x: 1, y: 1 }, { x: NaN, y: 0 }, { x: Infinity, y: 0 },
    { x: '1', y: 0 }, { x: -1.1, y: 0 }, { x: 0, y: 0, extra: true }]) {
    await assert.rejects(api.moveVector(vector), /Invalid/)
  }
  assert.throws(() => api.setUpsideDown('true'), /Invalid/)
  assert.equal(calls.length, count)
  await api.setTracking(1)
  await assert.rejects(api.moveVector({ x: 1, y: 0 }), /tracking/)
  await api.setSleep(true)
  await assert.rejects(api.moveVector({ x: 1, y: 0 }), /Wake/)
  await integration.disconnect()
  await connect(1)
  await assert.rejects(api.moveVector({ x: 1, y: 0 }), /unsupported/)
})

test('joystick maximum movement is five times slower and lower deflection remains finer', async () => {
  const { api, calls, connect } = setup()
  await connect()
  await api.moveVector({ x: 1, y: 0 })
  assert.deepEqual(calls.at(-1), ['aim', -7200, 0])
  await api.moveVector({ x: .5, y: 0 })
  assert.deepEqual(calls.at(-1), ['aim', -10800, 0])
  await api.moveVector({ x: 0, y: 1 })
  assert.deepEqual(calls.at(-1), ['aim', -10800, 7200])
  await api.moveVector({ x: 0, y: .5 })
  assert.deepEqual(calls.at(-1), ['aim', -10800, 10800])
  await api.move({ direction: 'center', steps: 5 })
  await api.move({ direction: 'left', steps: 5 })
  assert.deepEqual(calls.at(-1), ['aim', 18000, 0])
})

test('a speed-capable camera slews proportionally, stops, and rereads its position before stepping', async t => {
  const { api, calls, connect } = setup()
  tiny.speed = true
  t.after(() => delete tiny.speed)
  await connect()
  await api.moveVector({ x: .5, y: -.25 })
  await api.setUpsideDown(true)
  await api.moveVector({ x: .5, y: -.25 })
  await api.moveVector({ x: 0, y: 0 })
  await api.moveVector({ x: 0, y: 0 })
  assert.deepEqual(calls.slice(2).filter(([action]) => action === 'speed'),
    [['speed', -100, 50], ['speed', 100, -50], ['speed', 0, 0]])
  await api.move({ direction: 'left', steps: 1 })
  assert.deepEqual(calls.slice(-2), [['read'], ['aim', -3600, 0]])
})

test('the joystick learns which way the camera turns and then agrees with the arrows', async () => {
  for (const upsideDown of [false, true]) {
    for (const motor of [{ pan: 1, tilt: 1 }, { pan: -1, tilt: -1 }]) {
      const position = { pan: 0, tilt: 0 }
      let speed
      const { api, calls, connect } = setup((action, yaw, pitch) => {
        if (action === 'speed') speed = { pan: yaw, tilt: pitch }
        return true
      })
      tiny.speed = true
      try {
        await connect()
        await api.setUpsideDown(upsideDown)
        for (let i = 0; i < 4; i++) {
          await api.moveVector({ x: .6, y: .8 })
          for (const axis of ['pan', 'tilt']) {
            position[axis] += Math.sign(speed[axis]) * motor[axis] * 7200
            tiny.controls[axis].value = position[axis]
          }
        }
      } finally {
        delete tiny.speed
        tiny.controls.pan.value = tiny.controls.tilt.value = 0
      }
      const [, yaw, pitch] = calls.findLast(([action]) => action === 'speed')
      const orientation = upsideDown ? -1 : 1
      // Arrows: right lowers pan and up raises tilt, both reversed when mounted upside down.
      assert.equal(Math.sign(yaw) * motor.pan, -orientation)
      assert.equal(Math.sign(pitch) * motor.tilt, orientation)
    }
  }
})

test('a slewing camera is stopped before other commands and when joystick updates cease', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { api, calls, connect, integration } = setup()
  tiny.speed = true
  try {
    await connect()
  } finally {
    delete tiny.speed
  }
  await api.moveVector({ x: 1, y: 0 })
  await api.setZoom(40)
  assert.deepEqual(calls.slice(-2), [['speed', 0, 0], ['zoom', 40]])
  await api.moveVector({ x: 1, y: 0 })
  t.mock.timers.tick(499)
  assert.deepEqual(calls.at(-1), ['speed', -200, 0])
  t.mock.timers.tick(1)
  assert.deepEqual(calls.at(-1), ['speed', 0, 0])
  await api.moveVector({ x: 1, y: 0 })
  await integration.disconnect()
  const count = calls.length
  t.mock.timers.tick(500)
  assert.equal(calls.length, count)
})

test('a rejected USB write cannot report a new position or leave the camera connected', async () => {
  const { api, integration, connect } = setup(() => false)
  await connect()
  await assert.rejects(api.setZoom(41), /response/)
  assert.equal(integration.connected, false)
  await assert.rejects(api.refresh(), /Connect/)
})

test('preset names persist per camera without USB writes, changing views or automation identities', async () => {
  const { api, calls, connect, integration, settings } = setup()
  assert.deepEqual((await connect()).presetNames, ['', '', ''])
  await api.setUpsideDown(true)
  await api.saveView({ slot: 1, name: 'View' })
  const choices = integration.automationDevice.choices
  const count = calls.length
  assert.deepEqual(api.renamePreset({ slot: 1, name: ' Pulpit ' }).presetNames, ['Pulpit', '', ''])
  assert.deepEqual(api.renamePreset({ slot: 3, name: 'Choir' }).presetNames, ['Pulpit', '', 'Choir'])
  assert.equal(calls.length, count)
  assert.deepEqual(integration.automationDevice.choices, choices)
  assert.equal(Object.values(settings.upsideDown)[0], true)
  assert.equal(Object.values(settings.views)[0][0].name, 'View')
  await api.setTracking(1)
  api.renamePreset({ slot: 1, name: 'Altar' })
  await api.setSleep(true)
  api.renamePreset({ slot: 1, name: 'Pulpit' })
  await integration.disconnect()
  assert.deepEqual((await connect(1)).presetNames, ['', '', ''])
  await integration.disconnect()
  assert.deepEqual((await connect()).presetNames, ['Pulpit', '', 'Choir'])
  assert.deepEqual(api.renamePreset({ slot: 1, name: '   ' }).presetNames, ['', '', 'Choir'])
})

test('preset rename rejects unavailable slots, malformed names and corrupt saved labels without moving', async () => {
  const { api, calls, connect, integration, settings } = setup()
  await connect()
  const count = calls.length
  for (const input of [null, {}, { slot: 0, name: '' }, { slot: 4, name: '' },
    { slot: 1, name: 'x'.repeat(41) }, { slot: 1, name: 'bad\nname' }, { slot: 1, name: 123 },
    { slot: 1, name: 'A', extra: true }]) {
    assert.throws(() => api.renamePreset(input), /Invalid/)
  }
  assert.throws(() => api.renamePreset({ slot: 2, name: 'Empty' }), /not available/)
  assert.equal(calls.length, count)
  api.renamePreset({ slot: 1, name: '<b>Pulpit</b>' })
  assert.equal(Object.values(settings.presetNames)[0][0], '<b>Pulpit</b>')
  Object.values(settings.presetNames)[0][0] = 123
  assert.throws(() => api.renamePreset({ slot: 1, name: 'New' }), /Invalid saved/)
  assert.equal(calls.length, count)
  await integration.disconnect()
  await assert.rejects(connect(), /Invalid saved/)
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
