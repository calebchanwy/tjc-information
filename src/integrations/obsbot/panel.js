window.adminTabModules = window.adminTabModules || {}
window.adminTabModules.OBSBOT = { init: initOBSBOT }

function initOBSBOT({ api, tab, onBusy, createPanelRefresh }) {
  const i18n = window.I18n
  const get = id => document.getElementById(`obsbot-${id}`)
  const status = get('status')
  const camera = get('camera')
  const dialog = get('dialog')
  const viewName = get('view-name')
  let enabled = false
  let state
  let busy = false
  let editing
  let slotToSave
  let revision = 0
  const joystick = get('joystick')
  let gesture
  let joystickTimer
  let joystickPending
  const schedule = createPanelRefresh({
    tab, ready: () => enabled && state && !busy && !gesture && !dialog.open,
    read: () => api.refresh(), render, onError: failed
  })

  function message(key, params, error = false) {
    i18n.setText(status, key, params)
    status.classList.toggle('error', error)
  }

  function reset() {
    stopJoystick()
    revision++
    state = null
    editing = null
    schedule()
    dialog.close()
    viewName.value = ''
    camera.replaceChildren()
    get('name').textContent = ''
    get('setup').hidden = false
    get('controls').hidden = true
    get('picker').hidden = true
    get('find').classList.add('primary')
  }

  async function failed(error, current) {
    if (!current()) return
    const connection = await api.getState().catch(reason => {
      console.error('Unable to check the OBSBOT connection', reason)
    })
    if (!current()) return
    if (connection?.connected === false) reset()
    else if (state) render(state)
    const detail = error.message.replace(/^Error invoking remote method 'integrations:call': (?:Error: )?/, '')
    message('obsbot.failed', { error: detail }, true)
    return Boolean(state)
  }

  async function run(action, update = render, progress = '', joystickCommand = false) {
    if (!enabled) return
    if (!joystickCommand) {
      stopJoystick()
      if (busy && joystickPending) {
        const version = revision
        await joystickPending
        if (!enabled || version !== revision) return
      }
    }
    if (busy) return
    const version = ++revision
    const focused = document.activeElement
    busy = true
    schedule()
    onBusy(true)
    get('setup').disabled = true
    get('controls').disabled = !joystickCommand
    message(progress)
    try {
      const result = await action()
      if (version === revision) update(result)
      return version === revision
    } catch (error) {
      stopJoystick()
      await failed(error, () => version === revision)
      return false
    } finally {
      busy = false
      get('setup').disabled = get('controls').disabled = false
      onBusy(false)
      if (version === revision && document.activeElement === document.body) focused?.focus({ preventScroll: true })
      schedule(1200)
    }
  }

  function range(id, update) {
    const input = get(id)
    function showValue() {
      const percent = Math.round((input.valueAsNumber - Number(input.min)) * 100 / (input.max - input.min))
      get(`${id}-value`).textContent = `${percent}%`
      input.setAttribute('aria-valuetext', `${percent}%`)
    }
    input.addEventListener('input', () => {
      editing = input
      showValue()
    })
    input.addEventListener('blur', () => { editing = null })
    input.addEventListener('change', () => {
      editing = null
      const value = input.valueAsNumber
      return run(() => update(value))
    })
    return control => {
      get(`${id}-group`).hidden = !control
      if (!control || input === editing) return
      for (const key of ['min', 'max', 'step', 'value']) input[key] = String(control[key])
      showValue()
    }
  }
  const showZoom = range('zoom', api.setZoom)
  const showBrightness = range('brightness', api.setBrightness)
  const showFocus = range('focus', api.setFocus)

  function button(container, action) {
    const node = document.createElement('button')
    node.type = 'button'
    node.addEventListener('click', action)
    get(container).append(node)
    return node
  }

  const slots = [1, 2, 3].map(slot => {
    const view = button('views', () => run(() => api.recallView(slot)))
    const save = button('views', () => {
      stopJoystick()
      slotToSave = slot
      const name = state.views[slot - 1]
      viewName.value = name ?? ''
      i18n.setText(get('save-title'), name === null ? 'obsbot.saveView' : 'obsbot.replaceView', { slot })
      i18n.setText(get('name-label'), 'obsbot.viewName')
      i18n.setText(get('save-help'), 'obsbot.saveHelp')
      dialog.showModal()
      viewName.select()
      schedule()
    })
    return { slot, view, save }
  })

  function render(next) {
    state = next
    const { controls, tracking, hdr, asleep, views } = state
    const motion = Boolean(controls.pan && controls.tilt)
    const framing = motion || Boolean(controls.zoom)
    get('setup').hidden = true
    get('controls').hidden = false
    get('name').textContent = state.name
    get('power').hidden = asleep === undefined
    i18n.setText(get('power'), asleep ? 'obsbot.wake' : 'obsbot.sleep')
    get('layout').hidden = Boolean(asleep)
    get('notice').hidden = !asleep && !tracking
    i18n.setText(get('notice'), asleep ? 'obsbot.asleep' : 'obsbot.manualHelp')
    get('framing').hidden = !framing
    get('motion').hidden = !motion
    get('mounting').hidden = !motion
    get('motion').disabled = Boolean(tracking)
    joystick.disabled = !motion || Boolean(tracking) || Boolean(asleep)
    get('upside-down').checked = Boolean(state.upsideDown)
    if (joystick.disabled) stopJoystick()
    showZoom(controls.zoom)
    if (controls.zoom) {
      const { min, max, step, value } = controls.zoom
      get('out').disabled = value <= min
      get('in').disabled = value + step > max
    }
    get('presets').hidden = !framing
    get('local').hidden = !framing
    for (const { slot, view, save } of slots) {
      const name = views[slot - 1]
      view.disabled = Boolean(tracking) || name === null
      save.disabled = Boolean(tracking)
      if (name) i18n.setPlainText(view, `${slot}. ${name}`)
      else i18n.setText(view, 'obsbot.view', { slot })
      i18n.setText(save, name === null ? 'obsbot.save' : 'obsbot.replace')
      i18n.setAttribute(save, 'aria-label', name === null ? 'obsbot.saveView' : 'obsbot.replaceView', { slot })
    }
    get('tracking-group').hidden = tracking === undefined
    get('tracking').value = String(tracking)
    get('auto-group').hidden = !controls.autoFocus
    get('auto').checked = Boolean(controls.autoFocus?.value)
    showFocus(controls.autoFocus?.value ? null : controls.focus)
    showBrightness(controls.brightness)
    get('hdr-group').hidden = hdr === undefined
    get('hdr').checked = Boolean(hdr)
    get('settings').hidden = !get('fields').querySelector(':scope > :not([hidden])')
  }

  function stopJoystick() {
    const previous = gesture
    gesture = null
    window.clearTimeout(joystickTimer)
    get('stick').style.transform = ''
    if (previous?.pointer !== undefined && joystick.hasPointerCapture(previous.pointer)) {
      joystick.releasePointerCapture(previous.pointer)
    }
    if (previous?.moving && state?.speed) haltCamera()
    if (previous) schedule()
  }

  // Bypasses run(): stopping must not wait for, or be dropped by, another command.
  async function haltCamera() {
    try {
      await api.moveVector({ x: 0, y: 0 })
    } catch (error) {
      console.error('Unable to stop the OBSBOT camera', error)
    }
  }

  function canMove() {
    return enabled && state && !busy && !joystick.disabled && !document.hidden &&
      tab.getAttribute('aria-pressed') === 'true'
  }

  function showStick() {
    get('stick').style.transform = `translate(${gesture.x * 54}px, ${-gesture.y * 54}px)`
  }

  async function moveJoystick(current) {
    if (gesture !== current) return
    // A speed-driven camera also needs to hear when a held stick returns to the centre.
    if (current.x || current.y || (current.moving && state.speed)) {
      current.moving = Boolean(current.x || current.y)
      joystickPending = run(() => api.moveVector({ x: current.x, y: current.y }), render, '', true)
      const moved = await joystickPending
      joystickPending = null
      if (!moved) {
        if (gesture === current) stopJoystick()
        return
      }
    }
    if (gesture === current) joystickTimer = window.setTimeout(() => moveJoystick(current), 100)
  }

  function pointJoystick(event) {
    const bounds = joystick.getBoundingClientRect()
    const x = (event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2 - 24)
    const y = (bounds.top + bounds.height / 2 - event.clientY) / (bounds.height / 2 - 24)
    const length = Math.hypot(x, y)
    const scale = length <= .12 ? 0 : Math.min(1, (length - .12) / .88) / length
    gesture.x = x * scale
    gesture.y = y * scale
    showStick()
  }

  joystick.addEventListener('pointerdown', event => {
    if (!canMove() || gesture || event.button !== 0) return
    event.preventDefault()
    joystick.focus({ preventScroll: true })
    gesture = { pointer: event.pointerId, x: 0, y: 0 }
    joystick.setPointerCapture(event.pointerId)
    pointJoystick(event)
    schedule()
    return moveJoystick(gesture)
  })
  joystick.addEventListener('pointermove', event => {
    if (gesture?.pointer === event.pointerId) pointJoystick(event)
  })
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    joystick.addEventListener(name, event => {
      if (gesture?.pointer === event.pointerId) stopJoystick()
    })
  }
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
  function keyJoystick() {
    let x = 0
    let y = 0
    for (const key of gesture.keys) {
      x += directions[key][0]
      y += directions[key][1]
    }
    const length = Math.max(1, Math.hypot(x, y))
    gesture.x = x / length
    gesture.y = y / length
    showStick()
  }
  joystick.addEventListener('keydown', event => {
    if (event.key === 'Escape') return stopJoystick()
    if (!Object.hasOwn(directions, event.key)) return
    event.preventDefault()
    if (gesture?.pointer !== undefined || (!gesture && !canMove())) return
    const starting = !gesture
    gesture ??= { keys: new Set(), x: 0, y: 0 }
    gesture.keys.add(event.key)
    keyJoystick()
    if (starting) {
      schedule()
      return moveJoystick(gesture)
    }
  })
  joystick.addEventListener('keyup', event => {
    if (!gesture?.keys || !Object.hasOwn(directions, event.key)) return
    event.preventDefault()
    gesture.keys.delete(event.key)
    if (!gesture.keys.size) stopJoystick()
    else keyJoystick()
  })
  joystick.addEventListener('blur', stopJoystick)
  window.addEventListener('blur', stopJoystick)
  window.addEventListener('pagehide', stopJoystick)
  document.addEventListener('admin-tab-change', () => {
    if (tab.getAttribute('aria-pressed') !== 'true') stopJoystick()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopJoystick()
  })
  get('upside-down').addEventListener('change', () => run(() => api.setUpsideDown(get('upside-down').checked)))

  get('find').addEventListener('click', () => run(api.listCameras, cameras => {
    camera.replaceChildren()
    cameras.forEach(({ name, id }, index) => camera.add(new Option(`${index + 1}. ${name}`, id)))
    get('picker').hidden = !cameras.length
    get('find').classList.toggle('primary', !cameras.length)
    message(cameras.length ? '' : 'obsbot.none')
  }, 'obsbot.searching'))
  get('connect').addEventListener('click', () => run(() => api.connect(camera.value)))
  get('refresh').addEventListener('click', () => run(api.refresh))
  get('disconnect').addEventListener('click', () => run(api.disconnect, () => {
    reset()
    message('obsbot.disconnected')
  }))
  get('power').addEventListener('click', () => {
    if (!state.asleep && !window.confirm(i18n.t('obsbot.confirmSleep'))) return
    return run(() => api.setSleep(!state.asleep))
  })
  for (const arrow of get('pad').querySelectorAll('button')) {
    arrow.addEventListener('click', () => run(() => api.move({
      direction: arrow.dataset.move, steps: Number(get('steps').value)
    })))
  }
  function zoom(direction) {
    const { min, max, step, value } = state.controls.zoom
    const increment = Math.max(1, Math.round((max - min) / step / 20))
    const index = Math.round((value - min) / step) + direction * increment
    const next = min + Math.max(0, Math.min(index, Math.floor((max - min) / step))) * step
    return run(() => api.setZoom(next))
  }
  get('out').addEventListener('click', () => zoom(-1))
  get('in').addEventListener('click', () => zoom(1))
  get('tracking').addEventListener('change', () => run(() => api.setTracking(Number(get('tracking').value))))
  get('auto').addEventListener('change', () => run(() => api.setAutoFocus(get('auto').checked)))
  get('hdr').addEventListener('change', () => run(() => api.setHDR(get('hdr').checked)))
  get('cancel').addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => schedule())
  get('save-form').addEventListener('submit', event => {
    event.preventDefault()
    const slot = slotToSave
    const name = viewName.value
    dialog.close()
    return run(() => api.saveView({ slot, name }), next => {
      render(next)
      message('obsbot.saved', { slot })
    })
  })
  return {
    enable() { enabled = true },
    connected(next) {
      if (!enabled) return
      render(next)
      message('')
      schedule()
    },
    disable() {
      enabled = false
      reset()
      message('')
    }
  }
}
