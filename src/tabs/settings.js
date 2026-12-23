window.adminTabModules = window.adminTabModules || {}

window.adminTabModules.Settings = {
  file: 'tabs/settings.html'
}

function initLanguages() {
  const i18n = window.I18n
  const controls = document.getElementById('language-select')
  const primary = document.getElementById('primary-language')
  const secondary = document.getElementById('secondary-language')
  for (const input of [controls, primary, secondary]) {
    for (const { id, name } of i18n.languages) {
      const option = new Option(name, id)
      option.lang = id
      input.add(option)
    }
  }
  function sync() {
    controls.value = i18n.language
    primary.value = i18n.primaryLanguage
    secondary.value = i18n.secondaryLanguage
    for (const option of secondary.options) option.disabled = primary.value === 'en' ? option.value === 'en' : option.value !== 'en'
  }
  controls.addEventListener('change', () => i18n.setLanguage(controls.value))
  primary.addEventListener('change', () => {
    const chinese = i18n.slideLanguage
    i18n.setProjectorLanguages(primary.value, primary.value === 'en' ? chinese : 'en')
  })
  secondary.addEventListener('change', () => i18n.setProjectorLanguages(primary.value, secondary.value))
  document.addEventListener('language-change', sync)
  sync()
}

function initAppUpdates() {
  const i18n = window.I18n
  const api = window.electronAPI
  const version = document.getElementById('app-version')
  const check = document.getElementById('check-app-update')
  const download = document.getElementById('download-app-update')
  const status = document.getElementById('app-update-status')
  if (api?.edition) {
    i18n.setText(document.getElementById('app-edition'), api.edition === 'extended' ? 'settings.extended' : 'settings.standard')
  }
  function message(key, params) {
    i18n.setText(status, key, params)
    status.classList.toggle('error', false)
  }
  function failure(text) {
    i18n.setPlainText(status, text)
    status.classList.toggle('error', true)
  }
  if (api?.getAppVersion) {
    api.getAppVersion().then(value => {
      i18n.setPlainText(version, value)
    }).catch(error => {
      console.error('Unable to load application version', error)
      i18n.setText(version, 'settings.versionUnavailable')
    })
  } else {
    i18n.setText(version, 'settings.versionDesktopOnly')
  }
  if (!api?.checkForAppUpdate || !api?.downloadAppUpdate) {
    message('settings.updatesDesktopOnly')
    return
  }

  check.disabled = false
  check.addEventListener('click', async () => {
    check.disabled = true
    download.hidden = true
    message('settings.checking')
    try {
      const result = await api.checkForAppUpdate()
      if (!result.ok) throw new Error(result.error)
      download.hidden = !result.version
      if (result.version) message('settings.updateAvailable', { version: result.version })
      else message('settings.upToDate')
    } catch (error) {
      console.error('Unable to check for app updates', error)
      failure(error.message)
    } finally {
      check.disabled = false
    }
  })
  download.addEventListener('click', async () => {
    check.disabled = true
    download.disabled = true
    try {
      const result = await api.downloadAppUpdate()
      if (!result.ok) throw new Error(result.error)
      message('settings.downloadOpened')
    } catch (error) {
      console.error('Unable to open app update', error)
      failure(error.message)
    } finally {
      check.disabled = false
      download.disabled = false
    }
  })
}

function initRemoteControl() {
  const i18n = window.I18n
  const api = window.electronAPI
  const get = id => document.getElementById(id)
  const enable = get('remote-enable')
  const disable = get('remote-disable')
  const status = get('remote-status')
  let lastState = { enabled: false }
  let busy = false
  function render(state) {
    lastState = state
    enable.hidden = state.enabled
    enable.disabled = busy
    disable.hidden = !state.enabled
    disable.disabled = busy
    get('remote-connection').hidden = !state.enabled
    get('remote-code').textContent = state.enabled ? state.code : ''
    const addresses = get('remote-addresses')
    addresses.replaceChildren()
    for (const url of state.urls || []) {
      const item = document.createElement('li')
      const address = document.createElement('span')
      address.textContent = url
      item.appendChild(address)
      const qr = state.qrCodes?.find(entry => entry.url === url)
      if (qr) {
        const image = document.createElement('img')
        image.src = qr.image
        image.alt = i18n.t('remote.qrAlt', { url })
        image.width = image.height = 240
        image.className = 'remote-qr'
        item.appendChild(image)
      }
      addresses.appendChild(item)
    }
    i18n.setText(status, state.enabled ? 'remote.enabled' : 'remote.disabled')
    status.classList.remove('error')
  }
  function failure(error) {
    console.error('Unable to manage remote control', error)
    i18n.setPlainText(status, error.message)
    status.classList.add('error')
  }
  if (!api?.getRemoteControlStatus || !api?.setRemoteControlEnabled) {
    i18n.setText(status, 'remote.desktopOnly')
    return
  }
  async function change(enabled) {
    busy = true
    render(lastState)
    try {
      const state = await api.setRemoteControlEnabled(enabled)
      if (!state?.ok) throw new Error(state?.error || i18n.t('remote.failed'))
      render(state)
    } catch (error) { failure(error) }
    finally {
      busy = false
      enable.disabled = disable.disabled = false
    }
  }
  enable.addEventListener('click', () => change(true))
  disable.addEventListener('click', () => change(false))
  document.addEventListener('language-change', () => render(lastState))
  api.getRemoteControlStatus().then(state => {
    if (!state?.ok) throw new Error(state?.error || i18n.t('remote.failed'))
    render(state)
  }).catch(failure)
}

function initBackups() {
  const api = window.electronAPI
  if (!api?.backupSettings || !api.restoreSettings) return
  const backup = document.getElementById('backup-settings')
  const restore = document.getElementById('restore-settings')
  const status = document.getElementById('backup-status')
  document.getElementById('settings-backups').hidden = false
  for (const button of [backup, restore]) {
    button.addEventListener('click', async () => {
      backup.disabled = restore.disabled = true
      window.I18n.setText(status, '')
      status.classList.remove('error')
      try {
        if (button === backup) {
          if (await api.backupSettings()) window.I18n.setText(status, 'settings.backupSaved')
        } else {
          await api.restoreSettings()
        }
      } catch (error) {
        console.error('Unable to back up or restore settings', error)
        window.I18n.setText(status, button === backup ? 'settings.backupFailed' : 'settings.restoreFailed')
        status.classList.add('error')
      } finally {
        backup.disabled = restore.disabled = false
      }
    })
  }
}

window.initSettings = function () {
  initLanguages()
  const i18n = window.I18n
  initAppUpdates()
  initRemoteControl()
  initBackups()
  const githubLink = document.getElementById('app-github-link')
  const githubStatus = document.getElementById('app-github-status')
  if (window.electronAPI?.openGitHubProject) {
    githubLink.addEventListener('click', async event => {
      event.preventDefault()
      i18n.setText(githubStatus, '')
      try {
        await window.electronAPI.openGitHubProject()
      } catch (error) {
        console.error('Unable to open GitHub project', error)
        i18n.setText(githubStatus, 'settings.githubOpenFailed')
      }
    })
  }
  const select = document.getElementById('projector-monitor')
  const apply = document.getElementById('apply-projector-monitor')
  const status = document.getElementById('projector-monitor-status')
  let applying = false
  let lastState
  function message(key, error = false, params) {
    i18n.setText(status, key, params)
    status.classList.toggle('error', error)
  }
  function failure(text) {
    i18n.setPlainText(status, text)
    status.classList.toggle('error', true)
  }
  function render(state) {
    lastState = state
    const previous = Number(select.value)
    select.replaceChildren()
    state.displays.forEach((display, index) => {
      const option = document.createElement('option')
      option.value = String(display.id)
      const notes = [
        display.id === state.activeDisplayId && i18n.t('monitors.projectorHere'),
        display.id === state.savedDisplayId && i18n.t('monitors.saved')
      ].filter(Boolean).map(note => ` · ${note}`).join('')
      option.textContent = `${index + 1}. ${display.label} — ${display.width} × ${display.height}${display.primary ? i18n.t('monitors.primary') : ''}${notes}`
      select.appendChild(option)
    })
    const chosen = state.displays.find(display => display.id === previous)?.id
      ?? state.displays.find(display => display.id === state.savedDisplayId)?.id
      ?? state.activeDisplayId
    if (chosen !== null && chosen !== undefined) select.value = String(chosen)
    i18n.setPlainText(document.getElementById('projector-monitor-warning'), state.warning)
    select.disabled = applying || !state.displays.length
    apply.disabled = select.disabled
  }
  if (!window.electronAPI?.getProjectorMonitors) {
    message('settings.monitorsElectronOnly', true)
    return
  }
  window.electronAPI.onProjectorMonitors(render)
  window.electronAPI.getProjectorMonitors().then(render).catch(error => {
    console.error('Unable to load projector monitors', error)
    message('settings.monitorsLoadFailed', true, { error: error.message })
  })
  document.addEventListener('language-change', () => {
    if (lastState) render(lastState)
  })
  apply.addEventListener('click', async () => {
    applying = true
    select.disabled = true
    apply.disabled = true
    message('settings.monitorMoving')
    try {
      const result = await window.electronAPI.selectProjectorMonitor(Number(select.value))
      if (result.state) render(result.state)
      if (!result.ok) throw new Error(result.error)
      message('settings.monitorSaved')
    } catch (error) {
      console.error('Unable to apply projector monitor', error)
      failure(error.message)
    } finally {
      applying = false
      select.disabled = !select.options.length
      apply.disabled = select.disabled
    }
  })
}
