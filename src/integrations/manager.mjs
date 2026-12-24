import { createPanelRefresh } from './panel-refresh.mjs'

const i18n = window.I18n
const settingsTab = document.querySelector('[data-tab="Settings"]')

function clone(id) {
  return document.getElementById(id).content.firstElementChild.cloneNode(true)
}

async function loadPanel(entry, tab, onBusy) {
  const base = `integrations/${entry.id}`
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = `${base}/styles.css`
  const styled = new Promise((resolve, reject) => {
    link.onload = resolve
    link.onerror = () => reject(new Error(`Unable to load ${link.href}`))
  })
  document.head.append(link)
  let panel
  try {
    const [response] = await Promise.all([fetch(`${base}/panel.html`), import(`./${entry.id}/panel.js`), styled])
    if (!response.ok) throw new Error(`Unable to load ${entry.id} panel: ${response.status}`)
    const template = document.createElement('template')
    template.innerHTML = await response.text()
    panel = template.content.firstElementChild
    if (panel?.dataset.tabPanel !== entry.tab) throw new Error(`Missing panel for ${entry.id}`)
    i18n.apply(panel)
    document.getElementById('tab-content').append(panel)
    return await window.adminTabModules[entry.tab].init({ api: entry.api, tab, onBusy, createPanelRefresh })
  } catch (error) {
    panel?.remove()
    link.remove()
    throw error
  }
}

function manage(entry, card, tab, connectionChanged) {
  const { api } = entry
  const toggle = card.querySelector('input')
  const configure = card.querySelector('button')
  const status = card.querySelector('.integration-state')
  const errorText = card.querySelector('[role=alert]')
  let panel
  let enabled = false
  let changing = false
  let busy = false
  let reading = false
  let revision = 0
  let pollFailed = false

  function showStatus(connected) {
    const previous = status.dataset.connected
    status.dataset.connected = String(connected)
    i18n.setText(status, !enabled ? 'integrations.off' : connected ? 'integrations.connected' : 'integrations.disconnected')
    if (previous !== status.dataset.connected) connectionChanged()
  }
  function failure(error) {
    console.error(`Unable to manage ${entry.id}`, error)
    status.dataset.connected = 'false'
    i18n.setText(status, 'integrations.unavailable')
    i18n.setText(errorText, 'integrations.failed', { error: error.message })
  }
  function onBusy(value) {
    revision++
    busy = value
    toggle.disabled = changing || busy
  }
  async function change(requested) {
    revision++
    pollFailed = false
    changing = true
    toggle.disabled = configure.disabled = true
    i18n.setText(errorText, '')
    try {
      if (requested !== undefined) await api.setEnabled(requested)
      const state = await api.getState()
      enabled = state.enabled
      if (enabled) {
        panel ??= await loadPanel(entry, tab, onBusy)
        await panel.enable()
        tab.hidden = false
      } else {
        tab.hidden = true
        if (tab.getAttribute('aria-pressed') === 'true') settingsTab.click()
        panel?.disable()
      }
      showStatus(state.connected)
    } catch (error) {
      failure(error)
    } finally {
      changing = false
      toggle.checked = enabled
      toggle.disabled = busy
      configure.disabled = tab.hidden
    }
  }
  toggle.addEventListener('change', () => change(toggle.checked))
  configure.addEventListener('click', () => {
    tab.click()
    tab.focus()
  })
  entry.onConnected(session => {
    if (!enabled) return
    revision++
    panel?.connected(session)
    showStatus(true)
  })
  change()
  return async function refreshStatus() {
    if (tab.hidden || changing || busy || reading) return
    const requested = revision
    reading = true
    try {
      const { connected } = await api.getState()
      if (requested !== revision) return
      showStatus(connected)
      if (pollFailed) i18n.setText(errorText, '')
      pollFailed = false
    } catch (error) {
      if (requested !== revision) return
      pollFailed = true
      failure(error)
    } finally {
      reading = false
    }
  }
}

export async function initIntegrations(controls) {
  const catalog = await window.loadIntegrations()
  if (!catalog.length) return
  document.getElementById('integration-settings').hidden = false
  const refreshers = []
  let refreshAutomations
  await Promise.all(catalog.map(async entry => {
    const card = clone('integration-card')
    document.getElementById('integration-list').append(card)
    const title = card.querySelector('h3')
    title.id = `integration-${entry.id}-name`
    title.textContent = entry.tab || entry.id
    i18n.apply(card)
    if (entry.unavailable) {
      i18n.setText(card.querySelector('.integration-state'), 'integrations.unavailable')
      return
    }
    const tab = clone('integration-tab')
    settingsTab.before(tab)
    try {
      const response = await fetch(`integrations/${entry.id}/i18n.json`)
      if (!response.ok) throw new Error(`Unable to load translations: ${response.status}`)
      i18n.addPhrases(await response.json())
      const key = `tabs.${entry.tab}`
      i18n.setText(title, key)
      i18n.setText(card.querySelector('.control-help'), entry.description)
      for (const input of card.querySelectorAll('input, button')) input.setAttribute('aria-describedby', title.id)
      tab.dataset.tab = entry.tab
      tab.querySelector('path').setAttribute('d', entry.icon)
      i18n.setAttribute(tab, 'title', key)
      i18n.setAttribute(tab, 'aria-label', key)
      i18n.setText(tab.querySelector('.nav-label'), key)
      refreshers.push(manage(entry, card, tab, () => refreshAutomations?.()))
    } catch (error) {
      console.error(`Unable to initialize ${entry.id}`, error)
      tab.remove()
      i18n.setText(card.querySelector('.integration-state'), 'integrations.unavailable')
    }
  }))

  try {
    const { initAutomations } = await import('./automations/settings.mjs')
    refreshAutomations = await initAutomations(catalog, controls)
  } catch (error) {
    console.error('Unable to initialize automations', error)
    i18n.setText(document.getElementById('integration-error'), 'integrations.failed', { error: error.message })
  }

  // Check local session state only while Settings is on screen, never poll equipment here.
  let timer
  function watchSettings() {
    window.clearInterval(timer)
    if (document.hidden || settingsTab.getAttribute('aria-pressed') !== 'true') return
    refreshAutomations?.()
    const update = () => refreshers.forEach(refresh => refresh())
    update()
    timer = window.setInterval(update, 5000)
  }
  document.addEventListener('admin-tab-change', watchSettings)
  document.addEventListener('visibilitychange', watchSettings)
  watchSettings()
}
