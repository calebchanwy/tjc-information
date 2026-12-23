const bundled = {
  control4: () => require('./control4/ipc'),
  obsbot: () => require('./obsbot/ipc')
}

function registerIntegrations({ ipcMain, isAdminFrame, store, modules = bundled }) {
  const catalog = []
  const instances = new Map()
  let generation = 0

  function register(id, { manifest, createIntegration }) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || !manifest?.tab) throw new Error('Invalid integration manifest.')
    const getSettings = () => store.device?.integrations?.[id]
    const saveSettings = changes => store.updateIntegration(id, changes)
    const enabled = () => getSettings()?.enabled === true
    const integration = createIntegration({ getSettings, saveSettings })
    const actions = new Map(Object.entries(integration.actions))
    let disconnecting
    function disconnect() {
      disconnecting ??= Promise.resolve(integration.disconnect()).finally(() => { disconnecting = null })
      return disconnecting
    }
    const management = {
      getState() {
        return { enabled: enabled(), connected: integration.connected === true }
      },
      async setEnabled(value, checkSender) {
        if (typeof value !== 'boolean') throw new Error('Invalid integration enabled state.')
        if (!value) {
          await disconnect()
          checkSender()
        }
        saveSettings({ enabled: value })
        return value
      },
      disconnect
    }
    for (const method of Object.keys(management)) {
      if (actions.has(method)) throw new Error(`Reserved integration method: ${method}`)
    }

    // A slow device must not block commands for another integration.
    let queue = Promise.resolve()
    function invoke(event, method, value) {
      const manage = Object.hasOwn(management, method)
      if (!manage && !actions.has(method)) throw new Error('Unknown integration action.')
      if (manage && method !== 'setEnabled' && value !== undefined) throw new Error('Unexpected integration argument.')
      const requested = generation
      function checkSender() {
        if (requested !== generation || !isAdminFrame(event)) throw new Error('Control Center is no longer available.')
      }
      const result = queue.then(() => {
        checkSender()
        if (manage) return management[method](value, checkSender)
        if (!enabled()) throw new Error(`${manifest.tab} is disabled.`)
        return actions.get(method)(value)
      })
      // The caller receives the rejection; the next request still gets a turn.
      queue = result.catch(() => {})
      return result
    }
    async function shutdown() {
      try {
        await disconnect()
      } catch (error) {
        console.error(`Unable to disconnect integration ${id}`, error)
      }
    }
    instances.set(id, {
      invoke,
      disconnect() {
        // Interrupt current work now, but make the next window wait for cleanup.
        const closing = shutdown()
        queue = queue.then(() => closing)
        return closing
      }
    })
    catalog.push({ ...manifest, id, methods: [...Object.keys(management), ...actions.keys()] })
  }

  for (const [id, load] of Object.entries(modules)) {
    try {
      register(id, load())
    } catch (error) {
      console.error(`Unable to load integration ${id}`, error)
      catalog.push({ id, unavailable: true, methods: [] })
    }
  }
  ipcMain.handle('integrations:list', event => {
    if (!isAdminFrame(event)) throw new Error('Only the Control Center can list integrations.')
    return catalog
  })
  ipcMain.handle('integrations:call', (event, id, method, value) => {
    if (!isAdminFrame(event)) throw new Error('Only the Control Center can use integrations.')
    const instance = instances.get(id)
    if (!instance || typeof method !== 'string') throw new Error('Unknown integration or action.')
    return instance.invoke(event, method, value)
  })
  return {
    disconnectAll() {
      generation++
      return Promise.all(Array.from(instances.values(), instance => instance.disconnect()))
    }
  }
}

module.exports = { registerIntegrations }
