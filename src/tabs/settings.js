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

function initReset() {
  const api = window.electronAPI
  if (!api?.resetSettings) return
  const section = document.getElementById('settings-reset')
  const button = document.getElementById('reset-app')
  const status = document.getElementById('reset-status')
  section.hidden = false
  button.addEventListener('click', async () => {
    button.disabled = true
    window.I18n.setText(status, '')
    try {
      await api.resetSettings()
    } catch (error) {
      console.error('Unable to reset the app', error)
      window.I18n.setText(status, 'settings.resetFailed')
    } finally {
      button.disabled = false
    }
  })
}

function initSettingsNav() {
  const tabs = [...document.querySelectorAll('[data-settings-tab]')]
  if (!tabs.length) return
  const panelFor = tab => document.getElementById(tab.getAttribute('aria-controls'))
  function select(tab, focus = false) {
    for (const item of tabs) {
      const selected = item === tab
      item.setAttribute('aria-selected', String(selected))
      item.tabIndex = selected ? 0 : -1
      panelFor(item).hidden = !selected
    }
    if (focus) tab.focus()
  }
  for (const tab of tabs) {
    tab.addEventListener('click', () => select(tab))
    tab.addEventListener('keydown', event => {
      const available = tabs.filter(item => !item.hidden)
      const index = available.indexOf(tab)
      const target = { ArrowRight: available[(index + 1) % available.length],
        ArrowLeft: available[(index - 1 + available.length) % available.length],
        Home: available[0], End: available.at(-1) }[event.key]
      if (!target) return
      event.preventDefault()
      select(target, true)
    })
  }
  // Extended features add their own cards to the Integrations panel after startup.
  const integrations = document.getElementById('settings-panel-integrations')
  const integrationsTab = document.getElementById('settings-tab-integrations')
  function syncIntegrations() {
    const available = [...integrations.children].some(child => !child.hidden)
    integrationsTab.hidden = !available
    if (!available && integrationsTab.getAttribute('aria-selected') === 'true') select(tabs[0])
  }
  syncIntegrations()
  if (typeof MutationObserver === 'function') {
    new MutationObserver(syncIntegrations).observe(integrations, { childList: true, attributes: true, attributeFilter: ['hidden'], subtree: true })
  }
}

window.initSettings = function () {
  initSettingsNav()
  initLanguages()
  const i18n = window.I18n
  initAppUpdates()
  initBackups()
  initReset()
  const githubStatus = document.getElementById('app-github-status')
  for (const [id, open] of [
    ['app-github-link', window.electronAPI?.openGitHubProject],
    ['app-guide-link', window.electronAPI?.openUserGuide],
    ['app-issue-link', window.electronAPI?.reportIssue]
  ]) {
    if (!open) continue
    document.getElementById(id).addEventListener('click', async event => {
      event.preventDefault()
      i18n.setText(githubStatus, '')
      try {
        await open()
      } catch (error) {
        console.error('Unable to open help link', error)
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
