import { bindRemoteRequests } from './live-controls.mjs'

export async function initRemoteControl(controls, root = window) {
  const { document, I18n: i18n, electronAPI: api } = root
  const get = id => document.getElementById(id)
  const [panel, phrases] = await Promise.all([root.fetch('remote/settings.html'), root.fetch('remote/i18n.json')])
  if (!panel.ok || !phrases.ok) throw new Error('Unable to load remote control settings.')
  i18n.addPhrases(await phrases.json())
  get('integration-settings').insertAdjacentHTML('afterend', await panel.text())
  i18n.apply(get('remote-settings'))
  bindRemoteRequests(api, controls)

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
    const qrCodes = new Map()
    for (const qr of state.qrCodes ?? []) {
      if (!qrCodes.has(qr.url)) qrCodes.set(qr.url, qr)
    }
    for (const url of state.urls || []) {
      const item = document.createElement('li')
      const address = document.createElement('span')
      address.textContent = url
      item.appendChild(address)
      const qr = qrCodes.get(url)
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
  try {
    const state = await api.getRemoteControlStatus()
    if (!state?.ok) throw new Error(state?.error || i18n.t('remote.failed'))
    render(state)
  } catch (error) { failure(error) }
}
