const { randomUUID } = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')
const { validAutomationTarget } = require('../../device-settings')
const { isCustomSlide } = require('../../presentation')

function registerAutomations({ ipcMain, isAdminFrame, instances, store }) {
  const latest = new Map()
  const rules = () => store.device?.automations ?? []

  function choices(provider, instance) {
    const device = instance?.device
    if (!device) return null
    return device.choices.filter(choice => instance.supports(choice.method)).map(({ method, value, name }) => ({
      provider, deviceId: device.id, deviceName: device.name, method, value, name
    }))
  }

  function resolve(target) {
    if (!validAutomationTarget(target)) return
    const { provider, value } = target
    if (provider === 'projector') {
      if (store.controls?.hiddenSlides?.includes(value)) return
      if (isCustomSlide(value) && !Object.hasOwn(store.controls?.drafts ?? {}, value)) return
      return target
    }
    const instance = instances.get(provider)
    return choices(provider, instance)?.find(choice => isDeepStrictEqual(choice, target))
  }

  function handle(channel, handler) {
    ipcMain.handle(channel, (event, value) => {
      if (!isAdminFrame(event)) throw new Error('Only the Control Center can manage automations.')
      return handler(value)
    })
  }
  handle('automations:list', () => ({
    rules: rules(),
    choices: Object.fromEntries(Array.from(instances, ([id, instance]) => [id, choices(id, instance)]))
  }))
  handle('automations:save', input => {
    const { id, trigger, action, enabled } = input ?? {}
    const saved = rules()
    const previous = saved.find(rule => rule.id === id)
    if ((id !== undefined && !previous) || typeof enabled !== 'boolean' ||
        !validAutomationTarget(trigger) || !validAutomationTarget(action) || trigger.provider === action.provider) {
      throw new Error('Invalid automation.')
    }
    const pausing = !enabled && previous && isDeepStrictEqual(previous.trigger, trigger) && isDeepStrictEqual(previous.action, action)
    if (!pausing && (!resolve(trigger) || !resolve(action))) throw new Error('The selected output or device command is unavailable.')
    if (saved.some(rule => rule !== previous && isDeepStrictEqual(rule.trigger, trigger) && rule.action.provider === action.provider)) {
      throw new Error('This trigger already controls that destination. Edit the existing automation.')
    }
    const next = { id: id ?? randomUUID(), enabled, trigger, action }
    store.saveDevice({ automations: previous ? saved.map(rule => rule === previous ? next : rule) : [...saved, next] })
  })
  handle('automations:remove', id => {
    const saved = rules()
    const remaining = saved.filter(rule => rule.id !== id)
    if (remaining.length === saved.length) throw new Error('Unknown automation.')
    store.saveDevice({ automations: remaining })
  })

  async function perform(event, { trigger, action }, current) {
    if (!resolve(trigger)) return
    if (action.provider === 'projector') return resolve(action) ? 'show' : 'unavailable'
    const source = instances.get(trigger.provider)
    const origin = source?.device
    const instance = instances.get(action.provider)
    const device = instance?.device
    if (!device) return 'unavailable'
    // Share the manual command queue, but never feed an automatic command back into trigger().
    return instance.enqueue(event, async () => {
      if (!current()) return
      const choice = resolve(action)
      if (!choice || instance.device !== device || source?.device !== origin) return 'unavailable'
      await instance.actions.get(choice.method)(choice.value)
      return 'ran'
    })
  }

  function trigger(event, provider, value, method) {
    if (!isAdminFrame(event)) return
    // A newer selection supersedes queued work from this source, not unrelated commands.
    const request = Symbol()
    latest.set(provider, request)
    for (const rule of rules()) {
      const source = rule.trigger
      if (!rule.enabled || source.provider !== provider || source.value !== value || source.method !== method) continue
      const current = () => latest.get(provider) === request && isAdminFrame(event) && rules().includes(rule)
      const notify = (status, error) => {
        if (status && current()) event.sender.send('automations:result', { status, action: rule.action, error })
      }
      perform(event, rule, current).then(notify, error => {
        console.error('Unable to run automation', error)
        notify('failed', error.message)
      })
    }
  }
  return { trigger, cancelOutput: () => latest.delete('projector'), cancel: () => latest.clear() }
}

module.exports = { registerAutomations }
