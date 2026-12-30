const { createHash } = require('node:crypto')
const manifest = require('./manifest.json')

const MAX_SPEED = 200 // Tenths of a degree per second.
const SPEED_TIMEOUT = 500

function noInput(value) {
  if (value !== undefined) throw new Error('Unexpected OBSBOT argument.')
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function slotIndex(slot) {
  if (!Number.isInteger(slot) || slot < 1 || slot > 3) throw new Error('Invalid camera preset.')
  return slot - 1
}

function validName(name) {
  return typeof name === 'string' && name.length <= 40 && ![...name].some(c => c < ' ' || c === '\x7f')
}

function nearest({ min, max, step }, value) {
  const index = Math.round((value - min) / step)
  return min + Math.max(0, Math.min(index, Math.floor((max - min) / step))) * step
}

function checkValue(range, value) {
  if (!range || !Number.isInteger(value) || nearest(range, value) !== value) throw new Error('Invalid or unsupported camera setting.')
}

function validRange(range) {
  if (!record(range)) return false
  const { min, max, step, value } = range
  return [min, max, step, value].every(Number.isSafeInteger) &&
    step > 0 && step <= max - min && value >= min && value <= max
}

function validResponse(action, result) {
  if (action === 'list') {
    return Array.isArray(result) && result.every(camera =>
      typeof camera?.name === 'string' && typeof camera.key === 'string' && camera.key.length > 0) &&
      new Set(result.map(camera => camera.key)).size === result.length
  }
  if (action !== 'open' && action !== 'read') return result === true
  if (!record(result?.controls) || !Object.values(result.controls).every(validRange)) return false
  const { presets, tracking, hdr, asleep } = result
  return (presets === undefined || (Array.isArray(presets) && presets.every(slot => [1, 2, 3].includes(slot)))) &&
    (tracking === undefined || [-1, 0, 1, 2, 3, 4].includes(tracking)) &&
    [hdr, asleep, result.speed].every(flag => flag === undefined || typeof flag === 'boolean')
}

function createIntegration({ getSettings, saveSettings, createDriver = () => require('./usb').createDriver() }) {
  let session

  function disconnect() {
    const closing = session
    session = null
    clearTimeout(closing?.watchdog)
    // The helper stops a moving gimbal as it closes.
    return closing?.driver.close()
  }

  function connected() {
    return Boolean(session?.camera && session.driver.running)
  }

  async function request(target, action, ...args) {
    while (target.stopping) await target.stopping
    if (target.moving && action !== 'speed' && action !== 'read') await drive(target, 0, 0)
    if (session !== target) throw new Error('Camera session ended.')
    target.pending = true
    try {
      const response = await target.driver.request(action, ...args)
      if (session !== target) throw new Error('Camera session ended.')
      if (!validResponse(action, response)) throw new Error('Invalid OBSBOT camera response.')
      return response
    } catch (error) {
      if (session === target) await disconnect()
      throw error
    } finally {
      target.pending = false
    }
  }

  async function drive(target, yaw, pitch) {
    clearTimeout(target.watchdog)
    await request(target, 'speed', yaw, pitch)
    target.command = { pan: yaw, tilt: pitch }
    target.moving = Boolean(yaw || pitch)
    if (!target.moving) target.reference = {}
    target.stale = true
    if (target.moving) watch(target)
  }

  // Speed directions differ between mountings and cameras. Compare them with the position
  // readback, which shares the arrow buttons' coordinates, so the joystick always agrees.
  async function learnDirections(target) {
    const axes = ['pan', 'tilt'].filter(axis => target.command[axis] && !target.learned[axis])
    if (!axes.length) return
    await read(target)
    for (const axis of axes) {
      const { value, step } = target.state.controls[axis]
      const sent = Math.sign(target.command[axis])
      const from = target.reference[axis]
      if (from?.sent !== sent) target.reference[axis] = { sent, value }
      else if (Math.abs(value - from.value) >= step * 2) {
        target.signs[axis] = Math.sign(value - from.value) * sent
        target.learned[axis] = true
      }
    }
  }

  function forgetDirections(target) {
    // Initial guess for an upright camera: positive pitch speed tilts down.
    target.signs = { pan: 1, tilt: -1 }
    target.learned = {}
    target.reference = {}
  }

  // Stop the gimbal if the joystick goes quiet, e.g. because its window stopped responding.
  function watch(target) {
    target.watchdog = setTimeout(() => {
      if (session !== target) return
      if (target.pending) return watch(target)
      target.stopping = drive(target, 0, 0)
        .catch(error => console.error('Unable to stop the OBSBOT camera', error))
        .finally(() => { target.stopping = null })
    }, SPEED_TIMEOUT)
  }

  function current({ allowSleep = false, manual = false } = {}) {
    if (!connected()) throw new Error('Connect an OBSBOT camera first.')
    if (!allowSleep && session.state.asleep) throw new Error('Wake the camera first.')
    if (manual && session.state.tracking) throw new Error('Turn off AI tracking first.')
    return session
  }

  function views(id) {
    const saved = getSettings()?.views
    if (saved === undefined) return [null, null, null]
    if (!record(saved)) throw new Error('Invalid saved camera views.')
    if (!Object.hasOwn(saved, id)) return [null, null, null]
    const entries = saved[id]
    if (!Array.isArray(entries) || entries.length !== 3 ||
        entries.some(entry => entry !== null && (!record(entry) || !validName(entry.name)))) {
      throw new Error('Invalid saved camera view.')
    }
    return entries.slice()
  }

  function upsideDown(id) {
    const saved = getSettings()?.upsideDown
    if (saved === undefined) return false
    if (!record(saved) || Object.values(saved).some(value => typeof value !== 'boolean')) {
      throw new Error('Invalid camera mounting settings.')
    }
    return Object.hasOwn(saved, id) ? saved[id] : false
  }

  function presetNames(id) {
    const saved = getSettings()?.presetNames
    if (saved === undefined) return ['', '', '']
    if (!record(saved)) throw new Error('Invalid saved camera preset names.')
    if (!Object.hasOwn(saved, id)) return ['', '', '']
    const names = saved[id]
    if (!Array.isArray(names) || names.length !== 3 || !names.every(validName)) {
      throw new Error('Invalid saved camera preset names.')
    }
    return names.slice()
  }

  function describe({ camera, state }) {
    return { ...state, name: camera.name, upsideDown: upsideDown(camera.id),
      presetNames: presetNames(camera.id), views: views(camera.id).map(view => view?.name ?? null) }
  }

  function automationDevice(target) {
    const { id, name } = target.camera
    return {
      id, name,
      get choices() {
        const presets = target.state.presets ?? []
        return [
          ...presets.map(value => ({ method: 'recallPreset', value, name: '' })),
          ...views(id).flatMap((view, index) => view ? [{ method: 'recallView', value: index + 1, name: view.name }] : [])
        ]
      }
    }
  }

  async function read(target) {
    target.state = await request(target, 'read')
    return describe(target)
  }

  async function aim(target, pan, tilt) {
    const { controls } = target.state
    await request(target, 'aim', pan, tilt)
    controls.pan.value = pan
    controls.tilt.value = tilt
  }

  async function setControl(target, key, value) {
    const range = target.state.controls[key]
    checkValue(range, value)
    await request(target, key, value)
    range.value = value
    return describe(target)
  }

  async function toggle(key, value) {
    const target = current({ allowSleep: key === 'asleep' })
    if (typeof target.state[key] !== 'boolean' || typeof value !== 'boolean') throw new Error('Invalid camera switch.')
    await request(target, key === 'asleep' ? 'sleep' : key, Number(value))
    target.state[key] = value
    return describe(target)
  }

  const actions = {
    async listCameras(value) {
      noInput(value)
      if (connected()) throw new Error('Disconnect the current camera first.')
      const previous = session
      const target = session = { driver: createDriver(), cameras: [] }
      await previous?.driver.close()
      const devices = await request(target, 'list')
      target.cameras = devices.map(({ name, key }) => ({
        name, id: createHash('sha256').update(key).digest('hex')
      }))
      if (!target.cameras.length) await disconnect()
      return target.cameras
    },
    async connect(id) {
      const target = session
      const index = target?.cameras.findIndex(camera => camera.id === id) ?? -1
      if (index < 0 || target.camera) throw new Error('Choose a camera from the current USB list.')
      const camera = target.cameras[index]
      views(camera.id)
      upsideDown(camera.id)
      presetNames(camera.id)
      target.state = await request(target, 'open', index)
      target.camera = camera
      forgetDirections(target)
      target.automationDevice = automationDevice(target)
      return describe(target)
    },
    async refresh(value) {
      noInput(value)
      return read(current({ allowSleep: true }))
    },
    async move(options) {
      const target = current({ manual: true })
      // A speed move leaves the last read position behind, so step from where the camera is now.
      if (target.stale) {
        if (target.moving) await drive(target, 0, 0)
        await read(target)
        target.stale = false
      }
      const { pan, tilt } = target.state.controls
      const directions = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1], center: [0, 0] }
      if (!pan || !tilt || !record(options) || Object.keys(options).length !== 2 ||
          typeof options.direction !== 'string' || !Object.hasOwn(directions, options.direction) ||
          ![1, 5, 10].includes(options.steps)) throw new Error('Invalid or unsupported camera move.')
      const [x, y] = directions[options.direction]
      const orientation = upsideDown(target.camera.id) ? -1 : 1
      const next = (range, sign) => nearest(range, options.direction === 'center' ? 0 : range.value + sign * orientation * range.step * options.steps)
      await aim(target, next(pan, x), next(tilt, y))
      return describe(target)
    },
    async moveVector(options) {
      // Stopping is always allowed.
      const halt = options?.x === 0 && options?.y === 0
      const target = current({ manual: !halt, allowSleep: halt })
      const { pan, tilt } = target.state.controls
      if (!pan || !tilt || !record(options) || Object.keys(options).length !== 2 ||
          ![options.x, options.y].every(value => Number.isFinite(value) && Math.abs(value) <= 1) ||
          Math.hypot(options.x, options.y) > 1.000001) throw new Error('Invalid or unsupported camera joystick move.')
      const orientation = upsideDown(target.camera.id) ? -1 : 1
      if (target.state.speed) {
        if (!halt && target.moving) await learnDirections(target)
        const speed = (direction, axis) =>
          Math.round(direction * orientation * target.signs[axis] * MAX_SPEED) || 0
        if (!halt || target.moving) await drive(target, speed(-options.x, 'pan'), speed(options.y, 'tilt'))
        return describe(target)
      }
      const next = (range, value) => nearest(range, range.value + value * orientation * range.step * 2)
      const nextPan = next(pan, -options.x)
      const nextTilt = next(tilt, options.y)
      if (nextPan !== pan.value || nextTilt !== tilt.value) await aim(target, nextPan, nextTilt)
      return describe(target)
    },
    setUpsideDown(value) {
      const target = current({ allowSleep: true })
      if (typeof value !== 'boolean') throw new Error('Invalid camera mounting setting.')
      upsideDown(target.camera.id)
      saveSettings({ upsideDown: { ...getSettings()?.upsideDown, [target.camera.id]: value } })
      forgetDirections(target)
      return describe(target)
    },
    renamePreset(options) {
      const target = current({ allowSleep: true })
      if (!record(options) || Object.keys(options).length !== 2 || !validName(options.name)) {
        throw new Error('Invalid camera preset name.')
      }
      const index = slotIndex(options.slot)
      if (!target.state.presets?.includes(options.slot)) throw new Error('Camera preset not available.')
      const names = presetNames(target.camera.id)
      names[index] = options.name.trim()
      saveSettings({ presetNames: { ...getSettings()?.presetNames, [target.camera.id]: names } })
      return describe(target)
    },
    setZoom: value => setControl(current(), 'zoom', value),
    setBrightness: value => setControl(current(), 'brightness', value),
    setFocus(value) {
      const target = current()
      if (target.state.controls.autoFocus?.value) throw new Error('Turn off auto focus first.')
      return setControl(target, 'focus', value)
    },
    async setAutoFocus(value) {
      if (typeof value !== 'boolean') throw new Error('Invalid camera auto focus.')
      const target = current()
      await setControl(target, 'autoFocus', Number(value))
      return read(target)
    },
    setHDR: value => toggle('hdr', value),
    setSleep: value => toggle('asleep', value),
    async setTracking(mode) {
      const target = current()
      if (target.state.tracking === undefined || !Number.isInteger(mode) || mode < 0 || mode > 4) {
        throw new Error('Invalid or unsupported camera tracking mode.')
      }
      await request(target, 'tracking', mode)
      if (!mode) return read(target)
      target.state.tracking = mode
      return describe(target)
    },
    async recallPreset(slot) {
      const target = current({ manual: true })
      slotIndex(slot)
      if (!target.state.presets?.includes(slot)) throw new Error('Camera preset not available.')
      await request(target, 'preset', slot)
      return read(target)
    },
    async saveView(options) {
      const target = current({ manual: true })
      if (!record(options) || Object.keys(options).length !== 2 || !validName(options.name)) throw new Error('Invalid camera view.')
      const index = slotIndex(options.slot)
      const { controls } = await read(target)
      if (session !== target || target.state.asleep || target.state.tracking) throw new Error('Camera state changed.')
      const entry = { name: options.name.trim() }
      if (controls.pan && controls.tilt) {
        entry.pan = nearest(controls.pan, controls.pan.value)
        entry.tilt = nearest(controls.tilt, controls.tilt.value)
      }
      if (controls.zoom) entry.zoom = nearest(controls.zoom, controls.zoom.value)
      if (entry.pan === undefined && entry.zoom === undefined) throw new Error('No framing controls available.')
      const entries = views(target.camera.id)
      entries[index] = entry
      saveSettings({ views: { ...getSettings()?.views, [target.camera.id]: entries } })
      return describe(target)
    },
    async recallView(slot) {
      const target = current({ manual: true })
      const view = views(target.camera.id)[slotIndex(slot)]
      const { controls } = target.state
      if (!view || (view.pan === undefined && view.zoom === undefined)) throw new Error('Camera view not saved.')
      // Check the entire saved view before the first motor command, including restored backups.
      if (view.pan !== undefined || view.tilt !== undefined) {
        checkValue(controls.pan, view.pan)
        checkValue(controls.tilt, view.tilt)
      }
      if (view.zoom !== undefined) checkValue(controls.zoom, view.zoom)
      if (view.pan !== undefined) await aim(target, view.pan, view.tilt)
      if (view.zoom !== undefined) await setControl(target, 'zoom', view.zoom)
      return describe(target)
    }
  }
  return {
    actions, disconnect,
    async reconnect(id) {
      const cameras = await actions.listCameras()
      if (cameras.some(camera => camera.id === id)) return actions.connect(id)
      await disconnect()
    },
    get connected() { return connected() },
    get automationDevice() { return connected() ? session.automationDevice : null }
  }
}

module.exports = { manifest, createIntegration }
