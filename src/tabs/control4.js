window.adminTabModules = window.adminTabModules || {}
window.adminTabModules.Control4 = { file: 'tabs/control4.html' }

window.initControl4 = function () {
  const api = window.control4
  const i18n = window.I18n
  const get = id => document.getElementById(`control4-${id}`)
  const setting = get('enabled')
  const settingStatus = get('setting-status')
  const status = get('status')
  const tab = document.querySelector('[data-tab="Control4"]')
  const host = get('host')
  const port = get('port')
  const room = get('room')
  const video = get('video')
  const audio = get('audio')
  const roomStatus = get('room-status')
  const buttonList = get('buttons')
  const volume = get('volume')
  const mute = get('mute')
  let enabled = false
  let busy = false
  let session = null
  let current = null
  let roomRequest = 0

  function message(key, error = false, params) {
    i18n.setText(status, key, params)
    status.classList.toggle('error', error)
  }
  function failure(error) {
    message('control4.failed', true, { error: error.message })
  }
  function options(select, choices, selected) {
    select.replaceChildren()
    select.add(new Option(i18n.t(choices.length ? 'control4.choose' : 'control4.noChoices'), ''))
    for (const choice of choices) select.add(new Option(choice.name, String(choice.id)))
    select.value = choices.some(choice => choice.id === selected) ? String(selected) : ''
  }
  function refreshButtons() {
    get('connect').disabled = busy
    get('disconnect').disabled = busy
    const on = Boolean(current?.status.on)
    get('watch').disabled = busy || !current || !video.value
    get('listen').disabled = busy || !current || !audio.value
    get('off').disabled = busy || !on
    mute.disabled = busy || !on || !current.status.discreteMute
    get('volume-down').disabled = busy || !on
    get('volume-up').disabled = busy || !on
    volume.disabled = busy || !on || !current.status.discreteVolume
    for (const button of buttonList.querySelectorAll('button')) button.disabled = busy
    setting.disabled = busy || !api
  }
  function sourceName(list, id) {
    if (!id) return i18n.t('control4.none')
    return list.find(source => source.id === id)?.name ?? `#${id}`
  }
  function showRoomStatus() {
    i18n.setText(mute, current?.status.muted ? 'control4.unmute' : 'control4.mute')
    volume.value = String(current?.status.volume ?? 0)
    if (!current) {
      i18n.setText(roomStatus, '')
      return
    }
    const { status: state, video: videoSources, audio: audioSources } = current
    if (!state.on) {
      i18n.setText(roomStatus, 'control4.roomOff')
      return
    }
    i18n.setText(roomStatus, 'control4.roomOn', {
      video: sourceName(videoSources, state.videoId),
      audio: sourceName(audioSources, state.audioId),
      volume: state.muted ? i18n.t('control4.muted') : String(state.volume ?? '–')
    })
  }
  function showRoom(details) {
    current = details
    options(video, details?.video ?? [], details?.status.on ? details.status.videoId : null)
    options(audio, details?.audio ?? [], details?.status.on ? details.status.audioId : null)
    showRoomStatus()
  }
  function showButtons(buttons) {
    const groups = new Map()
    for (const button of buttons) {
      const key = `${button.room ?? ''}\n${button.screen}`
      if (!groups.has(key)) groups.set(key, { room: button.room, screen: button.screen, buttons: [] })
      groups.get(key).buttons.push(button)
    }
    buttonList.replaceChildren()
    if (!groups.size) {
      const empty = document.createElement('p')
      empty.className = 'control-help'
      i18n.setText(empty, 'control4.noButtons')
      buttonList.append(empty)
    }
    for (const group of groups.values()) {
      const heading = document.createElement('h4')
      if (group.room) i18n.setText(heading, 'control4.roomScreen', { room: group.room, screen: group.screen })
      else i18n.setPlainText(heading, group.screen)
      const actions = document.createElement('div')
      actions.className = 'control-actions'
      for (const button of group.buttons) {
        const element = document.createElement('button')
        element.type = 'button'
        element.textContent = button.name
        element.addEventListener('click', () => press(button))
        actions.append(element)
      }
      buttonList.append(heading, actions)
    }
  }
  function reset() {
    roomRequest++
    session = null
    showRoom(null)
    options(room, [])
    buttonList.replaceChildren()
    i18n.setText(get('connection'), '')
    get('login').hidden = false
    get('controls').hidden = true
    refreshButtons()
  }
  function showEnabled(value) {
    enabled = value
    setting.checked = value
    tab.hidden = !value
    if (!value) {
      reset()
      if (tab.getAttribute('aria-pressed') === 'true') document.querySelector('[data-tab="Settings"]').click()
    }
  }
  async function run(action) {
    if (busy) return
    busy = true
    refreshButtons()
    try { await action() } catch (error) { failure(error) }
    finally {
      busy = false
      refreshButtons()
    }
  }
  function press(button) {
    if (!window.confirm(i18n.t('control4.confirmPress', { name: button.name }))) return
    return run(async () => {
      await api.pressButton(button.id)
      message('control4.pressed', false, { name: button.name })
      if (current) await loadRoom()
    })
  }
  async function loadRoom() {
    const request = ++roomRequest
    const roomId = Number(room.value)
    if (!roomId) {
      showRoom(null)
      return
    }
    const details = await api.getRoom(roomId)
    if (request === roomRequest) showRoom(details)
  }
  async function restoreController() {
    const saved = await api.getSavedController()
    if (!saved || session) return
    host.value = saved.host
    port.value = String(saved.port)
  }
  if (!api) {
    i18n.setText(settingStatus, 'control4.desktopOnly')
    return
  }
  setting.addEventListener('change', () => run(async () => {
    const previous = enabled
    try {
      showEnabled(await api.setEnabled(setting.checked))
      i18n.setText(settingStatus, '')
      settingStatus.classList.remove('error')
    } catch (error) {
      setting.checked = previous
      i18n.setText(settingStatus, 'control4.failed', { error: error.message })
      settingStatus.classList.add('error')
      return
    }
    if (enabled) await restoreController()
  }))
  get('connect').addEventListener('click', () => run(async () => {
    message('control4.working')
    session = await api.connect({ host: host.value.trim(), port: Number(port.value) })
    options(room, session.rooms)
    showRoom(null)
    showButtons(session.buttons)
    i18n.setText(get('connection'), 'control4.connected', { host: session.host, version: session.version ?? '?' })
    get('login').hidden = true
    get('controls').hidden = false
    message('')
  }))
  get('disconnect').addEventListener('click', () => run(async () => {
    await api.disconnect()
    reset()
    message('control4.disconnected')
  }))
  room.addEventListener('change', () => {
    showRoom(null)
    refreshButtons()
    loadRoom().catch(failure).finally(refreshButtons)
  })
  video.addEventListener('change', refreshButtons)
  audio.addEventListener('change', refreshButtons)
  function roomAction(request) {
    return run(async () => {
      if (!current) return
      const details = current
      roomRequest++
      const state = await request(details.id)
      if (current === details) {
        current = { ...details, status: state }
        showRoomStatus()
      }
      message('')
    })
  }
  for (const [id, kind, select] of [['watch', 'video', video], ['listen', 'audio', audio]]) {
    get(id).addEventListener('click', () => {
      if (select.value) return roomAction(roomId => api.selectSource({ roomId, kind, sourceId: Number(select.value) }))
    })
  }
  get('off').addEventListener('click', () => roomAction(roomId => api.roomOff(roomId)))
  mute.addEventListener('click', () => roomAction(roomId => api.setMuted({ roomId, muted: !current.status.muted })))
  for (const direction of ['up', 'down']) {
    get(`volume-${direction}`).addEventListener('click', () => roomAction(roomId => api.stepVolume({ roomId, direction })))
  }
  volume.addEventListener('change', () => roomAction(roomId => api.setVolume({ roomId, level: Number(volume.value) })))
  document.addEventListener('language-change', () => {
    for (const select of [room, video, audio]) {
      if (select.options.length) {
        select.options[0].textContent = i18n.t(select.options.length > 1 ? 'control4.choose' : 'control4.noChoices')
      }
    }
    showRoomStatus()
  })
  api.getEnabled().then(async value => {
    showEnabled(value)
    refreshButtons()
    if (value) await restoreController()
  }).catch(error => {
    i18n.setText(settingStatus, 'control4.failed', { error: error.message })
    settingStatus.classList.add('error')
  })
}
