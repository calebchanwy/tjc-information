window.adminTabModules = window.adminTabModules || {}
window.adminTabModules.Control4 = { file: 'integrations/control4/panel.html' }

window.adminTabModules.Control4.init = function (api) {
  const i18n = window.I18n
  const get = id => document.getElementById(`control4-${id}`)
  const setting = get('enabled')
  const settingStatus = get('setting-status')
  const status = get('status')
  const connection = get('connection')
  const tab = document.querySelector('[data-tab="Control4"]')
  const host = get('host')
  const port = get('port')
  const pages = ['rooms', 'volumes', 'scenes']
  const activities = [['watch', 'video'], ['listen', 'audio']]
  const rooms = new Map()
  let enabled = false
  let busy = false
  let session = null
  let current = null
  let updateRoomVolume
  let refreshTimer
  let refreshVersion = 0
  let polling = false

  function message(key, error = false, params) {
    i18n.setText(status, key, params)
    status.classList.toggle('error', error)
  }
  function setBusy(value) {
    busy = value
    get('login').disabled = busy
    get('controls').disabled = busy
    setting.disabled = busy || !api
    scheduleRefresh()
  }
  async function run(action) {
    if (busy) return
    setBusy(true)
    message('')
    try {
      await action()
    } catch (error) {
      message('control4.failed', true, { error: error.message })
    } finally {
      setBusy(false)
    }
  }
  function element(tag, className) {
    const node = document.createElement(tag)
    if (className) node.className = className
    return node
  }
  function button(label, action) {
    const node = element('button')
    node.type = 'button'
    node.textContent = label
    node.addEventListener('click', action)
    return node
  }
  function showPage(page) {
    for (const name of pages) {
      get(name).hidden = name !== page
      get(`show-${name}`).setAttribute('aria-pressed', String(name === page))
    }
  }
  function showActivity(kind) {
    for (const [id, panel] of activities) {
      get(id).setAttribute('aria-pressed', String(panel === kind))
      get(panel).hidden = panel !== kind
    }
    get('remote').setAttribute('aria-pressed', String(kind === 'remotes'))
    get('remotes').hidden = kind !== 'remotes'
    get('shortcuts').hidden = get('room-help').hidden = kind === 'remotes'
  }

  function roomAction(room, perform) {
    return run(async () => {
      const linked = room.status.linked
      const state = await perform()
      showStatus(room, state)
      if (linked || state.linked) await refreshStatuses()
    })
  }
  function volumeControls(container, room) {
    const roomId = room.id
    let editing = false
    const range = element('input')
    range.type = 'range'
    const number = element('input')
    number.type = 'number'
    number.placeholder = '–'
    for (const input of [range, number]) {
      input.min = '0'
      input.max = '100'
      input.step = '1'
      i18n.setAttribute(input, 'aria-label', 'control4.roomVolume', { room: room.name })
      input.addEventListener('input', () => {
        editing = true
        if (input === range) number.value = range.value
      })
      input.addEventListener('blur', () => { editing = false })
      input.addEventListener('change', async () => {
        editing = false
        const level = input.value === '' ? NaN : Number(input.value)
        if (!Number.isInteger(level) || level < 0 || level > 100) message('control4.invalidLevel', true)
        else await roomAction(room, () => api.setVolume({ roomId, level }))
        update(room.status)
      })
    }
    const level = element('span', 'control4-percent')
    level.append(number)
    const relative = element('span', 'control-help')
    i18n.setText(relative, 'control4.relative')
    const step = direction => roomAction(room, () => api.stepVolume({ roomId, direction }))
    const down = button('−', () => step('down'))
    const up = button('+', () => step('up'))
    i18n.setAttribute(down, 'aria-label', 'control4.volumeDown')
    i18n.setAttribute(up, 'aria-label', 'control4.volumeUp')
    const mute = button('', () => roomAction(room, () => room.status.muteKey
      ? api.pressKey({ roomId, ...room.status.muteKey })
      : api.setMuted({ roomId, muted: !room.status.muted })))
    const label = element('strong')
    i18n.setText(label, 'control4.volume')
    container.className = 'control-actions control4-level'
    container.setAttribute('role', 'group')
    i18n.setAttribute(container, 'aria-label', 'control4.roomVolume', { room: room.name })
    container.replaceChildren(label, down, range, relative, up, level, mute)

    function update(state) {
      const on = Boolean(state?.on)
      const canSetLevel = on && state.discreteVolume
      down.disabled = !on
      up.disabled = !on
      range.disabled = !canSetLevel
      number.disabled = !canSetLevel
      range.hidden = level.hidden = on && !canSetLevel
      relative.hidden = !range.hidden
      if (!editing || !canSetLevel) {
        range.value = String(on ? state.volume ?? 0 : 0)
        number.value = on && state.volume !== null ? String(state.volume) : ''
      }
      mute.disabled = !on || !(state.discreteMute || state.muteKey)
      mute.setAttribute('aria-pressed', String(Boolean(on && state.discreteMute && state.muted)))
      i18n.setText(mute, state?.muteKey ? 'control4.toggleMute' : on && state.muted ? 'control4.unmute' : 'control4.mute')
    }
    update(room.status)
    return update
  }

  function showStatus(room, state) {
    room.status = state
    room.choice.dataset.on = String(state.on)
    const power = state.on ? 'control4.roomOn' : 'control4.roomOff'
    if (state.on && state.muted) i18n.setText(room.summary, 'control4.muted')
    else if (state.on && state.volume !== null) i18n.setText(room.summary, 'control4.roomLevel', { level: state.volume })
    else i18n.setText(room.summary, power)
    i18n.setText(room.mixStatus, state.linked ? 'control4.linked' : power)
    room.mixStatus.classList.toggle('warning', state.linked)
    room.updateMixer(state)
    if (current !== room) return
    i18n.setText(get('room-status'), power)
    get('room-status').dataset.on = String(state.on)
    get('linked').hidden = !state.linked
    get('off').disabled = !state.on
    updateRoomVolume(state)
    for (const [id, kind] of activities) {
      const sourceId = state.on ? state[`${kind}Id`] : null
      const caption = get(`${kind}-name`)
      const choices = room[kind]
      get(id).disabled = !choices.length
      if (sourceId) i18n.setPlainText(caption, choices.find(source => source.id === sourceId)?.name ?? `#${sourceId}`)
      else i18n.setText(caption, !choices.length ? 'control4.noChoices' : kind === 'video' ? 'control4.video' : 'control4.audio')
      for (const option of get(kind).children) option.setAttribute('aria-pressed', String(Number(option.dataset.id) === sourceId))
    }
    const hasSources = room.video.length || room.audio.length
    i18n.setText(get('room-help'), !hasSources ? 'control4.noChoices' : state.on ? 'control4.switchHelp' : 'control4.roomHelp')
    updateRemotes(room)
  }
  async function refreshStatuses(version) {
    const snapshot = await api.getRoomStatuses()
    if (version !== undefined && version !== refreshVersion) return
    for (const { id, status: state } of snapshot) showStatus(rooms.get(id), state)
    connection.hidden = false
    if (status.dataset.i18n === 'control4.refreshFailed') message('')
  }
  function canPoll() {
    return !busy && !polling && session && rooms.size && !document.hidden && tab.getAttribute('aria-pressed') === 'true'
  }
  function scheduleRefresh(immediate = false) {
    // Only background reads expire on a tab change or a new command.
    const version = ++refreshVersion
    if (refreshTimer !== undefined) window.clearTimeout(refreshTimer)
    if (!canPoll()) return
    refreshTimer = window.setTimeout(async () => {
      if (version !== refreshVersion || !canPoll()) return
      polling = true
      try {
        await refreshStatuses(version)
      } catch (error) {
        if (version === refreshVersion) {
          connection.hidden = true
          message('control4.refreshFailed', true, { error: error.message })
          return
        }
      } finally {
        polling = false
      }
      scheduleRefresh(version !== refreshVersion)
    }, immediate ? 0 : 8000)
  }
  async function refresh() {
    await refreshStatuses()
    if (!current && rooms.size) {
      const list = [...rooms.values()]
      await openRoom(list.find(entry => entry.status.on) ?? list[0])
    }
  }
  function chooseSource(room, kind, source) {
    return roomAction(room, async () => {
      const params = { room: room.name, source: source.name }
      message('control4.switching', false, params)
      const state = await api.selectSource({ roomId: room.id, kind, sourceId: source.id })
      if (state.on && state[`${kind}Id`] === source.id) message('')
      else message('control4.notReported', true, params)
      return state
    })
  }
  async function openRoom(room) {
    const { video, audio, remotes, status: state } = await api.getRoom(room.id)
    for (const entry of rooms.values()) entry.choice.setAttribute('aria-pressed', String(entry === room))
    current = room
    room.video = video
    room.audio = audio
    room.remotes = remotes
    room.available = null
    get('room-name').textContent = room.name
    updateRoomVolume = volumeControls(get('room-volume'), room)
    for (const [, kind] of activities) {
      get(kind).replaceChildren(...room[kind].map(source => {
        const option = button(source.name, () => chooseSource(room, kind, source))
        option.dataset.id = String(source.id)
        return option
      }))
    }
    showActivity(defaultActivity(room, state))
    showButtons(get('shortcuts'), session.buttons.filter(item => item.roomId === room.id), true)
    showStatus(room, state)
    get('detail').hidden = false
    get('detail').scrollTop = 0
    showPage('rooms')
    room.choice.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function listRooms() {
    for (const { id, name } of session.rooms) {
      const room = { id, name }
      rooms.set(id, room)
      const open = () => run(() => openRoom(room))
      room.choice = button(name, open)
      room.summary = element('span')
      room.choice.append(room.summary)
      get('room').append(room.choice)
      const row = element('div', 'control4-mixer-row')
      const heading = element('div')
      room.mixStatus = element('p', 'control-status')
      heading.append(button(name, open), room.mixStatus)
      const level = element('div')
      room.updateMixer = volumeControls(level, room)
      row.append(heading, level)
      get('mixer').append(row)
    }
    get('show-rooms').disabled = get('show-volumes').disabled = !rooms.size
  }

  function defaultActivity(room, state) {
    if (!room.video.length && !room.audio.length && room.remotes.some(remote => !remote.source)) return 'remotes'
    if (room.audio.length && (!room.video.length || (state.on && state.audioId && !state.videoId))) return 'audio'
    return 'video'
  }
  function updateRemotes(room) {
    const { on, videoId, audioId } = room.status
    const available = room.remotes.filter(remote => !remote.source || (on && (remote.id === videoId || remote.id === audioId)))
    if (room.available?.length === available.length && available.every((remote, i) => room.available[i] === remote)) return
    room.available = available
    get('remote').hidden = !available.length
    const picker = get('devices')
    picker.hidden = available.length < 2
    picker.replaceChildren()
    get('keys').replaceChildren()
    if (!available.length) {
      if (!get('remotes').hidden) showActivity(defaultActivity(room, room.status))
      return
    }
    function choose(device) {
      room.device = device
      for (const option of picker.children) option.setAttribute('aria-pressed', String(Number(option.dataset.id) === device.id))
      get('remote-name').textContent = device.name
      showKeys(room, device)
    }
    for (const remote of available) {
      const option = button(remote.name, () => choose(remote))
      option.dataset.id = String(remote.id)
      picker.append(option)
    }
    if (!get('remotes').hidden && available.includes(room.device)) choose(room.device)
    else choose(available.find(remote => remote.source) ?? available[0])
  }

  const pad = {
    MENU: 'control4.menu', UP: 'control4.up', INFO: 'control4.info',
    LEFT: 'control4.left', ENTER: 'control4.ok', RIGHT: 'control4.right',
    CANCEL: 'control4.back', DOWN: 'control4.down', GUIDE: 'control4.guide'
  }
  const arrows = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' }
  const transport = {
    SKIP_REV: 'control4.previous', SCAN_REV: 'control4.rewind', PLAY: 'control4.play', PAUSE: 'control4.pause',
    STOP: 'control4.stop', SCAN_FWD: 'control4.fastForward', SKIP_FWD: 'control4.next'
  }
  const channels = { CHANNEL_DOWN: 'control4.channelDown', CHANNEL_UP: 'control4.channelUp', RECALL: 'control4.recall' }
  const sound = { VOLUME_DOWN: 'control4.volumeDown', VOLUME_UP: 'control4.volumeUp', MUTE_TOGGLE: 'control4.toggleMute', MUTE: 'control4.mute' }
  const power = {
    POWER_ON: 'control4.powerOn', POWER_OFF: 'control4.powerOff', POWER_TOGGLE: 'control4.togglePower',
    TOGGLE_INPUT: 'control4.toggleInput'
  }
  const aliases = {
    PULSE_CH_UP: 'CHANNEL_UP', PULSE_CH_DOWN: 'CHANNEL_DOWN', FAST_FWD: 'SCAN_FWD', FAST_REV: 'SCAN_REV',
    SELECT: 'ENTER', BACK: 'CANCEL', ON: 'POWER_ON', OFF: 'POWER_OFF', INPUT_TOGGLE: 'TOGGLE_INPUT'
  }
  function showKeys(room, device) {
    const keys = get('keys')
    keys.replaceChildren()
    const remaining = new Map()
    const more = element('div', 'control-actions control4-tiles')
    for (const key of device.keys) {
      const code = key.name.toUpperCase().replace(/[ _]+/g, '_')
      const name = aliases[code] ?? code
      const node = button(key.name.replaceAll('_', ' '), () => {
        if (/POWER|INPUT|HDMI|^SCENE_|^OPEN_CLOSE$/.test(name)) {
          const prompt = device.source ? 'control4.confirmSharedKey' : 'control4.confirmKey'
          if (!window.confirm(i18n.t(prompt, { key: node.textContent, device: device.name }))) return
        }
        return roomAction(room, () => api.pressKey({ roomId: room.id, remoteId: device.id, keyId: key.id }))
      })
      node.dataset.key = name
      if (remaining.has(name)) more.append(node)
      else remaining.set(name, node)
    }
    function row(parent, labels) {
      const group = element('div', 'control-actions')
      for (const [code, phrase] of Object.entries(labels)) {
        const node = remaining.get(code)
        if (!node) continue
        remaining.delete(code)
        if (arrows[code]) {
          node.textContent = arrows[code]
          i18n.setAttribute(node, 'aria-label', phrase)
        } else i18n.setText(node, phrase)
        group.append(node)
      }
      if (group.children.length) parent.append(group)
    }
    const main = element('div', 'control4-key-groups')
    const controls = element('div', 'control4-key-rows')
    row(main, pad)
    for (const labels of [transport, channels, sound, power]) row(controls, labels)
    if (controls.children.length) main.append(controls)
    if (main.children.length) keys.append(main)
    const numbers = element('div', 'control-actions control4-numbers')
    for (const digit of '1234567890') {
      const code = `NUMBER_${digit}`
      const node = remaining.get(code)
      if (!node) continue
      node.textContent = digit
      numbers.append(node)
      remaining.delete(code)
    }
    function expandable(phrase, content) {
      const section = element('details')
      const title = element('summary')
      i18n.setText(title, phrase)
      section.append(title, content)
      keys.append(section)
    }
    const inputs = element('div', 'control-actions control4-tiles')
    for (const [name, node] of remaining) {
      if (/INPUT|^HDMI_\d+$/.test(name)) inputs.append(node)
      else more.append(node)
    }
    if (inputs.children.length) expandable('control4.inputs', inputs)
    if (numbers.children.length) expandable('control4.numbers', numbers)
    if (more.children.length) {
      if (main.children.length) expandable('control4.moreKeys', more)
      else keys.append(more)
    }
  }

  function press(item, macro = false) {
    const params = { name: item.name }
    if (!window.confirm(i18n.t('control4.confirmPress', params))) return
    return run(async () => {
      message('control4.running', false, params)
      if (macro) await api.runMacro(item.id)
      else await api.pressButton(item.id)
      message('control4.pressed', false, params)
      await refreshStatuses()
    })
  }
  function showButtons(target, buttons, local = false) {
    const groups = new Map()
    for (const item of buttons) {
      const key = `${item.roomId}:${item.screen}`
      if (!groups.has(key)) groups.set(key, { room: item.room, screen: item.screen, buttons: [] })
      groups.get(key).buttons.push(item)
    }
    target.replaceChildren()
    if (!groups.size && !local) {
      const empty = element('p', 'control-help')
      i18n.setText(empty, 'control4.noButtons')
      target.append(empty)
    }
    for (const group of groups.values()) {
      const heading = element('h3')
      if (group.room && !local) i18n.setText(heading, 'control4.roomScreen', { room: group.room, screen: group.screen })
      else i18n.setPlainText(heading, group.screen)
      const actions = element('div', 'control-actions control4-tiles')
      for (const item of group.buttons) actions.append(button(item.name, () => press(item)))
      target.append(heading, actions)
    }
  }
  function reset() {
    session = null
    current = null
    updateRoomVolume = null
    rooms.clear()
    for (const id of ['room', 'mixer', 'video', 'audio', 'room-volume', 'devices', 'keys', 'buttons', 'shortcuts', 'macro-list']) get(id).replaceChildren()
    get('detail').hidden = true
    get('macros').open = false
    i18n.setText(connection, '')
    connection.hidden = false
    get('login').hidden = false
    get('controls').hidden = true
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
    listRooms()
    showButtons(get('buttons'), session.buttons)
    get('macros').hidden = !session.macros.length
    for (const macro of session.macros) get('macro-list').append(button(macro.name, () => press(macro, true)))
    i18n.setText(connection, 'control4.connected', { host: session.host, version: session.version ?? '?' })
    get('login').hidden = true
    get('controls').hidden = false
    showPage(rooms.size ? 'rooms' : 'scenes')
    if (rooms.size) await refresh()
    message('')
  }))
  get('disconnect').addEventListener('click', () => run(async () => {
    await api.disconnect()
    reset()
    message('control4.disconnected')
  }))
  get('refresh').addEventListener('click', () => run(refresh))
  get('off').addEventListener('click', () => roomAction(current, () => api.roomOff(current.id)))
  for (const page of pages) get(`show-${page}`).addEventListener('click', () => showPage(page))
  for (const [id, kind] of activities) get(id).addEventListener('click', () => showActivity(kind))
  get('remote').addEventListener('click', () => showActivity('remotes'))
  document.addEventListener('visibilitychange', () => scheduleRefresh(true))
  document.addEventListener('admin-tab-change', () => scheduleRefresh(true))
  api.getState().then(async state => {
    showEnabled(state.enabled)
    setBusy(false)
    if (state.enabled) await restoreController()
  }).catch(error => {
    i18n.setText(settingStatus, 'control4.failed', { error: error.message })
    settingStatus.classList.add('error')
  })
}
