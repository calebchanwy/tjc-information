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
  const password = get('password')
  const username = get('username')
  const remember = get('remember')
  const trust = get('trust')
  const fingerprint = get('fingerprint')
  const room = get('room')
  const scene = get('scene')
  const video = get('video')
  const audio = get('audio')
  let enabled = false
  let busy = false
  let checkedHost = ''
  let inventory = { scenes: [], rooms: [] }
  let sources = { video: [], audio: [] }
  let sourceRequest = 0
  let savedAccount = null

  function message(key, error = false, params) {
    i18n.setText(status, key, params)
    status.classList.toggle('error', error)
  }
  function failure(error) {
    message('control4.failed', true, { error: error.message })
  }
  function options(select, choices) {
    select.replaceChildren()
    select.add(new Option(i18n.t(choices.length ? 'control4.choose' : 'control4.noChoices'), ''))
    for (const choice of choices) select.add(new Option(choice.name, String(choice.id)))
    select.value = ''
  }
  function refreshButtons() {
    get('inspect').disabled = busy
    get('connect').disabled = busy || !trust.checked || !fingerprint.textContent || checkedHost !== host.value.trim()
    get('disconnect').disabled = busy
    get('forget').disabled = busy
    get('activate').disabled = busy || !scene.value
    get('apply').disabled = busy || !room.value || (!video.value && !audio.value)
    setting.disabled = busy || !api
  }
  function reset() {
    sourceRequest++
    inventory = { scenes: [], rooms: [] }
    sources = { video: [], audio: [] }
    password.value = ''
    trust.checked = false
    checkedHost = ''
    fingerprint.textContent = ''
    get('certificate').hidden = true
    get('login').hidden = false
    get('controls').hidden = true
    for (const select of [scene, room, video, audio]) options(select, [])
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
  async function loadSavedAccount() {
    savedAccount = await api.getSavedAccount()
    if (savedAccount && !username.value) username.value = savedAccount.username
  }
  async function restoreSavedAccount() {
    try {
      await loadSavedAccount()
    } catch (error) {
      failure(error)
    }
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
    if (enabled) await restoreSavedAccount()
  }))
  host.addEventListener('input', () => {
    checkedHost = ''
    fingerprint.textContent = ''
    trust.checked = false
    get('certificate').hidden = true
    refreshButtons()
  })
  trust.addEventListener('change', refreshButtons)
  get('inspect').addEventListener('click', () => run(async () => {
    checkedHost = ''
    trust.checked = false
    fingerprint.textContent = ''
    get('certificate').hidden = true
    const address = host.value.trim()
    const certificate = await api.inspectCertificate(address)
    if (address !== host.value.trim()) return
    checkedHost = address
    fingerprint.textContent = certificate.fingerprint
    get('certificate').hidden = false
    message('')
  }))
  get('connect').addEventListener('click', () => run(async () => {
    message('control4.working')
    const accountName = username.value.trim()
    const enteredPassword = password.value
    try {
      inventory = await api.connect({
        host: checkedHost,
        username: accountName,
        password: enteredPassword,
        fingerprint: fingerprint.textContent,
        remember: remember.checked,
        useSaved: remember.checked && !enteredPassword && savedAccount?.username === accountName
      })
      if (remember.checked && enteredPassword) savedAccount = { username: accountName }
    } catch (error) {
      if (remember.checked && enteredPassword) {
        try {
          await loadSavedAccount()
        } catch (storageError) {
          throw new Error(`${error.message} ${storageError.message}`)
        }
      }
      throw error
    } finally {
      password.value = ''
    }
    options(scene, inventory.scenes)
    options(room, inventory.rooms)
    options(video, [])
    options(audio, [])
    get('login').hidden = true
    get('controls').hidden = false
    message('control4.connected')
  }))
  get('forget').addEventListener('click', () => run(async () => {
    await api.forgetAccount()
    savedAccount = null
    username.value = ''
    password.value = ''
    message('control4.forgotten')
  }))
  get('disconnect').addEventListener('click', () => run(async () => {
    await api.disconnect()
    reset()
    message('control4.disconnected')
  }))
  scene.addEventListener('change', refreshButtons)
  get('activate').addEventListener('click', () => run(async () => {
    const selected = inventory.scenes.find(item => String(item.id) === scene.value)
    if (!selected) return
    await api.activateScene(selected.id)
    message('control4.sceneDone')
  }))
  room.addEventListener('change', async () => {
    const request = ++sourceRequest
    sources = { video: [], audio: [] }
    options(video, [])
    options(audio, [])
    refreshButtons()
    const selected = inventory.rooms.find(item => String(item.id) === room.value)
    if (!selected) return
    try {
      const result = await api.getRoomSources(selected.id)
      if (request !== sourceRequest) return
      sources = result
      options(video, sources.video)
      options(audio, sources.audio)
      message('control4.connected')
    } catch (error) {
      if (request === sourceRequest) failure(error)
    } finally {
      refreshButtons()
    }
  })
  video.addEventListener('change', refreshButtons)
  audio.addEventListener('change', refreshButtons)
  document.addEventListener('language-change', () => {
    for (const select of [scene, room, video, audio]) {
      if (select.options.length) {
        select.options[0].textContent = i18n.t(select.options.length > 1 ? 'control4.choose' : 'control4.noChoices')
      }
    }
  })
  get('apply').addEventListener('click', () => run(async () => {
    const selectedRoom = inventory.rooms.find(item => String(item.id) === room.value)
    const selectedVideo = sources.video.find(item => String(item.id) === video.value)
    const selectedAudio = sources.audio.find(item => String(item.id) === audio.value)
    if (!selectedRoom || (!selectedVideo && !selectedAudio)) return
    await api.setRoomSources({ roomId: selectedRoom.id, videoId: selectedVideo?.id, audioId: selectedAudio?.id })
    message('control4.roomDone')
  }))
  api.getEnabled().then(async value => {
    showEnabled(value)
    if (value) await restoreSavedAccount()
    refreshButtons()
  }).catch(error => {
    i18n.setText(settingStatus, 'control4.failed', { error: error.message })
    settingStatus.classList.add('error')
  })
}
