window.adminTabModules = window.adminTabModules || {}

window.adminTabModules.Settings = {
  file: 'tabs/settings.html'
}

window.initSettings = function () {
  const version = document.getElementById('app-version')
  if (window.electronAPI?.getAppVersion) {
    window.electronAPI.getAppVersion().then(value => {
      version.textContent = value
    }).catch(error => {
      console.error('Unable to load application version', error)
      version.textContent = 'Unavailable'
    })
  } else {
    version.textContent = 'Available in the desktop app'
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
