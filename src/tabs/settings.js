window.adminTabModules = window.adminTabModules || {}

window.adminTabModules.Settings = {
  file: 'tabs/settings.html'
}

function initAppUpdates() {
  const api = window.electronAPI
  const version = document.getElementById('app-version')
  const check = document.getElementById('check-app-update')
  const download = document.getElementById('download-app-update')
  const status = document.getElementById('app-update-status')
  function message(text, error = false) {
    status.textContent = text
    status.classList.toggle('error', error)
  }
  if (api?.getAppVersion) {
    api.getAppVersion().then(value => {
      version.textContent = value
    }).catch(error => {
      console.error('Unable to load application version', error)
      version.textContent = 'Unavailable'
    })
  } else {
    version.textContent = 'Available in the desktop app'
  }
  if (!api?.checkForAppUpdate || !api?.downloadAppUpdate) {
    message('Update checks are available in the desktop app.')
    return
  }

  check.disabled = false
  check.addEventListener('click', async () => {
    check.disabled = true
    download.hidden = true
    message('Checking GitHub for updates…')
    try {
      const result = await api.checkForAppUpdate()
      if (!result.ok) throw new Error(result.error)
      download.hidden = !result.version
      message(result.version ? `Version ${result.version} is available.` : 'No newer stable version is available.')
    } catch (error) {
      console.error('Unable to check for app updates', error)
      message(error.message, true)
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
      message('Download opened in your browser. When ready, close the app and install the update.')
    } catch (error) {
      console.error('Unable to open app update', error)
      message(error.message, true)
    } finally {
      check.disabled = false
      download.disabled = false
    }
  })
}

window.initSettings = function () {
  initAppUpdates()
  const githubLink = document.getElementById('app-github-link')
  const githubStatus = document.getElementById('app-github-status')
  if (window.electronAPI?.openGitHubProject) {
    githubLink.addEventListener('click', async event => {
      event.preventDefault()
      githubStatus.textContent = ''
      try {
        await window.electronAPI.openGitHubProject()
      } catch (error) {
        console.error('Unable to open GitHub project', error)
        githubStatus.textContent = 'Unable to open the browser. Please try again.'
      }
    })
  }
  const select = document.getElementById('projector-monitor')
  const apply = document.getElementById('apply-projector-monitor')
  const status = document.getElementById('projector-monitor-status')
  let applying = false
  function message(text, error = false) {
    status.textContent = text
    status.classList.toggle('error', error)
  }
  function render(state) {
    const previous = Number(select.value)
    select.replaceChildren()
    state.displays.forEach((display, index) => {
      const option = document.createElement('option')
      option.value = String(display.id)
      option.textContent = `${index + 1}. ${display.label} — ${display.width} × ${display.height}${display.primary ? ' (primary)' : ''}${display.id === state.activeDisplayId ? ' · projector here' : ''}${display.id === state.savedDisplayId ? ' · saved' : ''}`
      select.appendChild(option)
    })
    const chosen = state.displays.find(display => display.id === previous)?.id
      ?? state.displays.find(display => display.id === state.savedDisplayId)?.id
      ?? state.activeDisplayId
    if (chosen !== null && chosen !== undefined) select.value = String(chosen)
    document.getElementById('projector-monitor-warning').textContent = state.warning
    select.disabled = applying || !state.displays.length
    apply.disabled = select.disabled
  }
  if (!window.electronAPI?.getProjectorMonitors) {
    message('Monitor settings are available when running the application in Electron.', true)
    return
  }
  window.electronAPI.onProjectorMonitors(render)
  window.electronAPI.getProjectorMonitors().then(render).catch(error => {
    console.error('Unable to load projector monitors', error)
    message(`Unable to load monitors: ${error.message}`, true)
  })
  apply.addEventListener('click', async () => {
    applying = true
    select.disabled = true
    apply.disabled = true
    message('Moving projector and saving monitor…')
    try {
      const result = await window.electronAPI.selectProjectorMonitor(Number(select.value))
      if (result.state) render(result.state)
      if (!result.ok) throw new Error(result.error)
      message('Projector monitor saved on this device. It will be used on the next launch.')
    } catch (error) {
      console.error('Unable to apply projector monitor', error)
      message(error.message, true)
    } finally {
      applying = false
      select.disabled = !select.options.length
      apply.disabled = select.disabled
    }
  })
}
