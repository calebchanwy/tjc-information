window.adminTabModules = window.adminTabModules || {}
window.adminTabModules.OBSBOT = { init: initOBSBOT }

function initOBSBOT({ api, tab, onBusy }) {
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
  let timer
  let reading = false
  let revision = 0

  function message(key, params, error = false) {
    i18n.setText(status, key, params)
    status.classList.toggle('error', error)
  }

  function reset() {
    revision++
    state = null
    editing = null
    window.clearTimeout(timer)
    dialog.close()
    viewName.value = ''
    camera.replaceChildren()
    get('name').textContent = ''
    get('setup').hidden = false
    get('controls').hidden = true
    get('picker').hidden = true
    get('find').classList.add('primary')
  }

  async function failed(error, version) {
    if (version !== revision) return
    const connection = await api.getState().catch(reason => {
      console.error('Unable to check the OBSBOT connection', reason)
    })
    if (version !== revision) return
    if (connection?.connected === false) reset()
    else if (state) render(state)
    const detail = error.message.replace(/^Error invoking remote method 'integrations:call': (?:Error: )?/, '')
    message('obsbot.failed', { error: detail }, true)
  }

  function schedule(delay = 8000) {
    window.clearTimeout(timer)
    if (!enabled || !state || busy || reading || dialog.open || document.hidden || tab.getAttribute('aria-pressed') !== 'true') return
    timer = window.setTimeout(async () => {
      const version = revision
      reading = true
      try {
        const next = await api.refresh()
        if (version === revision && !dialog.open) render(next)
      } catch (error) {
        await failed(error, version)
      } finally {
        reading = false
        schedule()
      }
    }, delay)
  }

  async function run(action, update = render, progress = '') {
    if (!enabled || busy) return
    const version = ++revision
    const focused = document.activeElement
    busy = true
    window.clearTimeout(timer)
    onBusy(true)
    get('setup').disabled = get('controls').disabled = true
    message(progress)
    try {
      const result = await action()
      if (version === revision) update(result)
    } catch (error) {
      await failed(error, version)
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
    const preset = button('slots', () => run(() => api.recallPreset(slot)))
    i18n.setText(preset, 'obsbot.preset', { slot })
    const view = button('views', () => run(() => api.recallView(slot)))
    const save = button('views', () => {
      slotToSave = slot
      const name = state.views[slot - 1]
      viewName.value = name ?? ''
      i18n.setText(get('save-title'), name === null ? 'obsbot.saveView' : 'obsbot.replaceView', { slot })
      dialog.showModal()
      viewName.select()
      window.clearTimeout(timer)
    })
    return { slot, preset, view, save }
  })

  function render(next) {
    state = next
    const { controls, tracking, hdr, asleep, presets, views } = state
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
    get('motion').disabled = Boolean(tracking)
    showZoom(controls.zoom)
    if (controls.zoom) {
      const { min, max, step, value } = controls.zoom
      get('out').disabled = value <= min
      get('in').disabled = value + step > max
    }
    get('presets').hidden = !framing && !presets
    get('onboard').hidden = !presets
    get('local').hidden = !framing
    for (const { slot, preset, view, save } of slots) {
      const name = views[slot - 1]
      preset.disabled = Boolean(tracking) || !presets?.includes(slot)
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
    dialog.close()
    return run(() => api.saveView({ slot, name: viewName.value }), next => {
      render(next)
      message('obsbot.saved', { slot })
    })
  })
  document.addEventListener('admin-tab-change', () => schedule(0))
  document.addEventListener('visibilitychange', () => schedule(0))
  return {
    enable() { enabled = true },
    disable() {
      enabled = false
      reset()
      message('')
    }
  }
}
