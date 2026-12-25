const { registerAutomations } = require('./automations/rules')

const MAX_PENDING_COMMANDS = 16

const bundled = {
  control4: () => require('./control4/ipc'),
  obsbot: () => require('./obsbot/ipc')
}

function registerIntegrations({ ipcMain, isAdminFrame, store, modules = bundled }) {
  const catalog = []
  const instances = new Map()
  const automations = registerAutomations({ ipcMain, isAdminFrame, instances, store })
  let generation = 0

  function register(id, { manifest, createIntegration }) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || !manifest?.tab) throw new Error('Invalid integration manifest.')
    const getSettings = () => store.device?.integrations?.[id]
    const saveSettings = changes => store.updateIntegration(id, changes)
    const enabled = () => getSettings()?.enabled === true
    const integration = createIntegration({ getSettings, saveSettings })
    const actions = new Map(Object.entries(integration.actions))
    const supports = method => actions.has(method) && Object.hasOwn(manifest.automationActions ?? {}, method)
    const device = () => enabled() && integration.connected ? integration.automationDevice : null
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
    let queued = 0
    function enqueue(event, command) {
      if (queued >= MAX_PENDING_COMMANDS) {
        return Promise.reject(new Error(`${manifest.tab} is busy. Try again shortly.`))
      }
      queued++
      const requested = generation
      function checkSender() {
        if (requested !== generation || !isAdminFrame(event)) throw new Error('Control Center is no longer available.')
      }
      const result = queue.then(() => {
        checkSender()
        return command(checkSender)
      }).finally(() => { queued-- })
      // The caller receives the rejection; the next request still gets a turn.
      queue = result.catch(() => {})
      return result
    }
    function invoke(event, method, value) {
      const manage = Object.hasOwn(management, method)
      if (!manage && !actions.has(method)) throw new Error('Unknown integration action.')
      if (manage && method !== 'setEnabled' && value !== undefined) throw new Error('Unexpected integration argument.')
      return enqueue(event, async checkSender => {
        if (manage) return management[method](value, checkSender)
        if (!enabled()) throw new Error(`${manifest.tab} is disabled.`)
        const source = supports(method) && device()
        const result = await actions.get(method)(value)
        if (source && source === device()) {
          const triggerValue = integration.automationValue ? integration.automationValue(method, value) : value
          automations.trigger(event, id, triggerValue, method)
        }
        return result
      })
    }
    async function shutdown() {
      try {
        await disconnect()
      } catch (error) {
        console.error(`Unable to disconnect integration ${id}`, error)
      }
    }
    instances.set(id, {
      invoke, enqueue, actions, supports,
      get device() { return device() },
      // Automations reopen the saved device of an enabled integration and tell its panel.
      async reconnect(event, deviceId) {
        if (!enabled() || integration.connected || !integration.reconnect) return
        const session = await integration.reconnect(deviceId)
        if (session && isAdminFrame(event)) event.sender.send('integrations:connected', id, session)
      },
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
    outputChanged: (event, slide) => automations.trigger(event, 'projector', slide),
    cancelOutput: automations.cancelOutput,
    disconnectAll() {
      generation++
      automations.cancel()
      return Promise.all(Array.from(instances.values(), instance => instance.disconnect()))
    }
  }
}

module.exports = { registerIntegrations }
