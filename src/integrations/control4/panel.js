window.adminTabModules = window.adminTabModules || {}
window.adminTabModules.Control4 = { init: initControl4 }

function initControl4({ api, tab, onBusy, createPanelRefresh }) {
  const i18n = window.I18n
  const get = id => document.getElementById(`control4-${id}`)
  const status = get('status')
  const connection = get('connection')
  const host = get('host')
  const port = get('port')
  const pages = ['presets', 'scenes', 'rooms', 'volumes']
  const activities = [['watch', 'video'], ['listen', 'audio']]
  const presetSummaryKeys = {
    selectSource: 'control4.presetSummarySelectSource',
    setVolume: 'control4.presetSummarySetVolume',
    setMuted: 'control4.presetSummarySetMuted',
    roomOff: 'control4.presetSummaryRoomOff',
    pressButton: 'control4.presetSummaryPressButton',
    runMacro: 'control4.presetSummaryRunMacro'
  }
  const rooms = new Map()
  let busy = false
  let session = null
  let current = null
  let updateRoomVolume
  let savedPresets = []
  const presetRows = []

  function message(key, error = false, params) {
    i18n.setText(status, key, params)
    status.classList.toggle('error', error)
  }
  function setBusy(value) {
    busy = value
    get('login').disabled = busy
    get('controls').disabled = busy
    onBusy(busy)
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
  function option(select, label, value) {
    const item = element('option')
    item.textContent = label
    item.value = String(value)
    select.append(item)
  }
  function selectControl(choices, placeholder) {
    const select = element('select')
    option(select, placeholder, '')
    for (const choice of choices) option(select, choice.name, choice.id)
    return select
  }
  function field(labelKey, control) {
    const label = element('label', 'control-field')
    const caption = element('span')
    i18n.setText(caption, labelKey)
    label.append(caption, control)
    return label
  }
  function renderPresetSteps() {
    get('preset-steps').replaceChildren(...presetRows.map(entry => entry.element))
    presetRows.forEach((entry, index) => {
      entry.up.disabled = index === 0
      entry.down.disabled = index === presetRows.length - 1
    })
    get('add-preset-step').disabled = presetRows.length >= 30
  }
  async function loadPresetSources(roomId, kind, source) {
    const room = await api.getRoom(Number(roomId))
    source.replaceChildren()
    option(source, i18n.t('control4.choosePresetSource'), '')
    for (const entry of room[kind]) option(source, entry.name, entry.id)
  }
  function createPresetStep() {
    const container = element('div', 'control4-preset-step')
    const type = selectControl([
      { id: 'selectSource', name: i18n.t('control4.presetSelectSource') },
      { id: 'setVolume', name: i18n.t('control4.presetSetVolume') },
      { id: 'setMuted', name: i18n.t('control4.presetSetMuted') },
      { id: 'roomOff', name: i18n.t('control4.presetRoomOff') },
      { id: 'pressButton', name: i18n.t('control4.presetButton') },
      { id: 'runMacro', name: i18n.t('control4.presetMacro') }
    ], i18n.t('control4.presetAction'))
    type.value = 'selectSource'
    type.className = 'control4-preset-step-type'
    const fields = element('div', 'control4-preset-step-fields')
    const controls = element('div', 'control4-preset-step-buttons')
    const up = button('', () => movePresetStep(entry, -1))
    const down = button('', () => movePresetStep(entry, 1))
    const remove = button('', () => removePresetStep(entry))
    i18n.setText(up, 'control4.moveUp')
    i18n.setText(down, 'control4.moveDown')
    i18n.setText(remove, 'control4.remove')
    controls.append(up, down, remove)
    const roomSelect = selectControl(session.rooms, i18n.t('control4.choosePresetRoom'))
    roomSelect.value = session.rooms.length ? String(session.rooms[0].id) : ''
    const kindSelect = selectControl([
      { id: 'video', name: i18n.t('control4.video') },
      { id: 'audio', name: i18n.t('control4.audio') }
    ], i18n.t('control4.presetKind'))
    kindSelect.value = 'video'
    const sourceSelect = selectControl([], i18n.t('control4.choosePresetSource'))
    const level = element('input')
    level.type = 'number'
    level.min = '0'
    level.max = '100'
    level.step = '1'
    level.value = '50'
    const muteSelect = selectControl([
      { id: 'true', name: i18n.t('control4.mute') },
      { id: 'false', name: i18n.t('control4.unmute') }
    ], i18n.t('control4.presetMuteAction'))
    const buttonSelect = selectControl(session.buttons.map(item => ({
      id: item.id, name: [item.room, item.screen, item.name].filter(Boolean).join(' / ')
    })), i18n.t('control4.choosePresetButton'))
    const macroSelect = selectControl(session.macros, i18n.t('control4.choosePresetMacro'))
    const entry = {
      element: container, up, down, type, loadSources: updateSources,
      read() {
        switch (type.value) {
          case 'selectSource':
            return { type: type.value, roomId: Number(roomSelect.value), kind: kindSelect.value, sourceId: Number(sourceSelect.value) }
          case 'setVolume':
            return { type: type.value, roomId: Number(roomSelect.value), level: Number(level.value) }
          case 'setMuted':
            return { type: type.value, roomId: Number(roomSelect.value), muted: muteSelect.value === 'true' }
          case 'roomOff':
            return { type: type.value, roomId: Number(roomSelect.value) }
          case 'pressButton':
            return { type: type.value, buttonId: Number(buttonSelect.value) }
          case 'runMacro':
            return { type: type.value, macroId: Number(macroSelect.value) }
          default:
            throw new Error('Choose a supported preset action.')
        }
      }
    }
    async function updateSources() {
      if (roomSelect.value && kindSelect.value) await loadPresetSources(roomSelect.value, kindSelect.value, sourceSelect)
    }
    function renderFields() {
      fields.replaceChildren()
      switch (type.value) {
        case 'selectSource':
          fields.append(field('control4.presetRoom', roomSelect), field('control4.presetKind', kindSelect), field('control4.presetSource', sourceSelect))
          break
        case 'setVolume':
          fields.append(field('control4.presetRoom', roomSelect), field('control4.presetLevel', level))
          break
        case 'setMuted':
          fields.append(field('control4.presetRoom', roomSelect), field('control4.presetMuteAction', muteSelect))
          break
        case 'roomOff':
          fields.append(field('control4.presetRoom', roomSelect))
          break
        case 'pressButton':
          fields.append(field('control4.presetButtonLabel', buttonSelect))
          break
        case 'runMacro':
          fields.append(field('control4.presetMacroLabel', macroSelect))
          break
      }
    }
    type.addEventListener('change', () => {
      renderFields()
      if (type.value === 'selectSource') run(updateSources)
    })
    roomSelect.addEventListener('change', () => {
      if (type.value === 'selectSource') run(updateSources)
    })
    kindSelect.addEventListener('change', () => run(updateSources))
    renderFields()
    container.append(type, fields, controls)
    return entry
  }
  function movePresetStep(entry, offset) {
    const index = presetRows.indexOf(entry)
    const next = index + offset
    if (index < 0 || next < 0 || next >= presetRows.length) return
    presetRows.splice(index, 1)
    presetRows.splice(next, 0, entry)
    renderPresetSteps()
  }
  function removePresetStep(entry) {
    const index = presetRows.indexOf(entry)
    if (index >= 0) presetRows.splice(index, 1)
    renderPresetSteps()
  }
  function presetDescription(preset) {
    return preset.steps.map(step => i18n.t(presetSummaryKeys[step.type])).join(' → ')
  }
  function renderPresets() {
    const list = get('preset-list')
    list.replaceChildren()
    if (!savedPresets.length) {
      const empty = element('p', 'control-help')
      i18n.setText(empty, 'control4.noPresets')
      list.append(empty)
      return
    }
    for (const preset of savedPresets) {
      const card = element('article', 'control4-preset-card')
      const heading = element('strong')
      heading.textContent = preset.name
      const summary = element('p', 'control-help')
      summary.textContent = presetDescription(preset)
      const actions = element('div', 'control-actions')
      const activate = button('', () => activatePreset(preset))
      const remove = button('', () => deletePreset(preset))
      i18n.setText(activate, 'control4.runPreset')
      i18n.setText(remove, 'control4.deletePreset')
      actions.append(activate, remove)
      card.append(heading, summary, actions)
      list.append(card)
    }
  }
  async function activatePreset(preset) {
    if (!window.confirm(i18n.t('control4.confirmPreset', { name: preset.name, steps: preset.steps.length }))) return
    await run(async () => {
      for (const [index, step] of preset.steps.entries()) {
        try {
          switch (step.type) {
            case 'selectSource':
              await api.selectSource({ roomId: step.roomId, kind: step.kind, sourceId: step.sourceId })
              break
            case 'setVolume':
              await api.setVolume({ roomId: step.roomId, level: step.level })
              break
            case 'setMuted':
              await api.setMuted({ roomId: step.roomId, muted: step.muted })
              break
            case 'roomOff':
              await api.roomOff(step.roomId)
              break
            case 'pressButton':
              await api.pressButton(step.buttonId)
              break
            case 'runMacro':
              await api.runMacro(step.macroId)
              break
            default:
              throw new Error('Unsupported preset action.')
          }
        } catch (error) {
          throw new Error(i18n.t('control4.presetStepFailed', {
            current: index + 1, total: preset.steps.length, error: error.message
          }))
        }
      }
      await refreshStatuses()
      message('control4.presetDone', false, { name: preset.name })
    })
  }
  async function deletePreset(preset) {
    if (!window.confirm(i18n.t('control4.confirmDeletePreset', { name: preset.name }))) return
    await run(async () => {
      savedPresets = await api.deletePreset(preset.id)
      renderPresets()
    })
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
  function showStatuses(snapshot) {
    for (const { id, status: state } of snapshot) showStatus(rooms.get(id), state)
    connection.hidden = false
    if (status.dataset.i18n === 'control4.refreshFailed') message('')
  }
  async function refreshStatuses() {
    showStatuses(await api.getRoomStatuses())
  }
  const scheduleRefresh = createPanelRefresh({
    tab, ready: () => !busy && session && rooms.size,
    read: () => api.getRoomStatuses(), render: showStatuses,
    onError(error) {
      connection.hidden = true
      message('control4.refreshFailed', true, { error: error.message })
    }
  })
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
    savedPresets = []
    presetRows.length = 0
    updateRoomVolume = null
    rooms.clear()
    for (const id of ['room', 'mixer', 'video', 'audio', 'room-volume', 'devices', 'keys', 'buttons', 'shortcuts', 'macro-list', 'preset-list', 'preset-steps']) get(id).replaceChildren()
    get('preset-name').value = ''
    get('preset-editor').open = false
    get('detail').hidden = true
    get('macros').open = false
    i18n.setText(connection, '')
    connection.hidden = false
    get('login').hidden = false
    get('controls').hidden = true
  }
  async function restoreController() {
    const saved = await api.getSavedController()
    if (!saved || session) return
    host.value = saved.host
    port.value = String(saved.port)
  }
  async function show(next) {
    session = next
    listRooms()
    showButtons(get('buttons'), session.buttons)
    get('macros').hidden = !session.macros.length
    for (const macro of session.macros) get('macro-list').append(button(macro.name, () => press(macro, true)))
    i18n.setText(connection, 'control4.connected', { host: session.host, version: session.version ?? '?' })
    get('login').hidden = true
    get('controls').hidden = false
    savedPresets = await api.getPresets()
    renderPresets()
    showPage('presets')
    if (rooms.size) await refresh()
    showPage('presets')
    message('')
  }
  get('connect').addEventListener('click', () => run(async () => {
    message('control4.working')
    await show(await api.connect({ host: host.value.trim(), port: Number(port.value) }))
  }))
  get('disconnect').addEventListener('click', () => run(async () => {
    await api.disconnect()
    reset()
    message('control4.disconnected')
  }))
  get('refresh').addEventListener('click', () => run(refresh))
  get('off').addEventListener('click', () => roomAction(current, () => api.roomOff(current.id)))
  get('add-preset-step').addEventListener('click', () => run(async () => {
    if (presetRows.length >= 30) throw new Error(i18n.t('control4.presetStepLimit'))
    const entry = createPresetStep()
    presetRows.push(entry)
    renderPresetSteps()
    if (entry.type.value === 'selectSource') await entry.loadSources()
  }))
  get('save-preset').addEventListener('click', () => run(async () => {
    const preset = {
      name: get('preset-name').value,
      steps: presetRows.map(entry => entry.read())
    }
    savedPresets = await api.savePreset(preset)
    get('preset-name').value = ''
    presetRows.length = 0
    renderPresetSteps()
    renderPresets()
    get('preset-editor').open = false
    message('control4.presetSaved', false, { name: preset.name.trim() })
  }))
  for (const page of pages) get(`show-${page}`).addEventListener('click', () => showPage(page))
  for (const [id, kind] of activities) get(id).addEventListener('click', () => showActivity(kind))
  get('remote').addEventListener('click', () => showActivity('remotes'))
  return {
    enable: restoreController,
    connected: next => run(async () => {
      reset()
      await show(next)
    }),
    disable() {
      reset()
      message('')
      scheduleRefresh()
    }
  }
}
