const key = target => target && JSON.stringify([
  target.provider, target.deviceId, target.deviceName, target.method, target.value, target.name
])

export function bindAutomationResults(api, controls, notify) {
  api.onAutomationResult(async ({ status, action, error }) => {
    if (status === 'failed') return notify('automations.failed', action, error)
    if (status === 'unavailable') return notify('automations.skipped', action)
    if (status === 'ran') return notify('automations.ran', action)
    if (status !== 'show' || action.provider !== 'projector') throw new Error('Unexpected automation result.')
    const state = controls.getState()
    if (state.busy || (action.value !== 'blank' && !state.slides.some(slide => slide.id === action.value))) {
      return notify('automations.skipped', action)
    }
    if (state.live?.type === action.value) return
    try {
      const result = await controls.show(action.value, { automated: true })
      if (!result) return notify('automations.skipped', action)
      if (!result.ok) return notify('automations.failed', action, result.error)
      notify('automations.ran', action)
    } catch (error) {
      console.error('Unable to switch projector output', error)
      notify('automations.failed', action, error.message)
    }
  })
}

export async function initAutomations(catalog, controls) {
  const { I18n: i18n, electronAPI: api } = window
  const { t } = i18n
  const [layout, phrases] = await Promise.all([
    fetch('integrations/automations/settings.html'), fetch('integrations/automations/i18n.json')
  ])
  if (!layout.ok || !phrases.ok) throw new Error('Unable to load automation settings.')
  i18n.addPhrases(await phrases.json())
  document.getElementById('integration-settings').insertAdjacentHTML('beforeend', await layout.text())
  const get = id => document.getElementById(`automation-${id}`)
  i18n.apply(get('settings'))
  const feedback = document.createElement('div')
  feedback.id = 'automation-feedback'
  feedback.setAttribute('role', 'status')
  document.body.appendChild(feedback)
  const entries = new Map(catalog.map(entry => [entry.id, entry]))
  const editor = get('editor')
  const list = get('list')
  const add = get('add')
  const status = get('status')
  let rules = []
  let choices = new Map()
  let editing
  let writing = false
  let revision = 0

  function providerName(provider) {
    if (provider === 'projector') return t('output.title')
    const entry = entries.get(provider)
    return entry?.tab ? t(`tabs.${entry.tab}`) : provider
  }
  function describe(target) {
    const { provider, method, value, name } = target
    if (provider === 'projector') return target.label ?? choices.get(key(target))?.label ??
      (value.startsWith('custom-') ? value : t(`slides.${value}`))
    let phrase = entries.get(provider)?.automationActions?.[method]
    if (provider === 'control4' && method === 'selectSource' && typeof value === 'string') {
      if (value.startsWith('video:')) phrase = 'control4.automationVideoSource'
      else if (value.startsWith('audio:')) phrase = 'control4.automationAudioSource'
    }
    const label = phrase ? t(phrase, { slot: value }) : method
    return name ? `${label} · ${name}` : label
  }
  function summary(target) {
    return `${providerName(target.provider)}: ${describe(target)}`
  }
  function ruleName({ trigger, action }) {
    return `${summary(trigger)} → ${summary(action)}`
  }
  function displayError(error) {
    console.error('Unable to manage automations', error)
    status.classList.add('error')
    const detail = error.message.replace(/^Error invoking remote method 'automations:\w+': (?:Error: )?/, '')
    i18n.setText(status, 'integrations.failed', { error: detail })
  }

  function notify(phrase, action, error) {
    const message = document.createElement('p')
    if (phrase !== 'automations.ran') message.className = 'error'
    i18n.setText(message, phrase, { action: summary(action), error })
    feedback.append(message)
    window.setTimeout(() => message.remove(), 5500)
  }
  bindAutomationResults(api, controls, notify)

  const selected = step => choices.get(get(step).value)
  function validate() {
    const trigger = selected('trigger')
    const action = selected('action')
    const conflict = trigger && action && rules.some(rule => rule.id !== editing?.id &&
      key(rule.trigger) === key(trigger) && rule.action.provider === action.provider)
    get('conflict').hidden = !conflict
    get('save').disabled = !trigger || !action || conflict
  }

  function populate(step, provider, value, exclude) {
    const available = [...choices.values()].filter(choice => choice.provider !== exclude)
    const providers = new Set(available.map(choice => choice.provider))
    const source = get(`${step}-provider`)
    if (provider && provider !== exclude) providers.add(provider)
    source.replaceChildren(...Array.from(providers, id => new Option(providerName(id), id)))
    if (providers.has(provider)) source.value = provider
    const select = get(step)
    const options = available.filter(choice => choice.provider === source.value)
    select.replaceChildren(...options.map(choice => new Option(describe(choice), key(choice))))
    const current = options.find(choice => key(choice) === value)
    if (!current) {
      const empty = new Option(t(options.length ? 'automations.choose' : 'integrations.unavailable'), '')
      empty.disabled = true
      select.prepend(empty)
    }
    select.value = current ? value : ''
    select.disabled = !options.length
  }
  function populateAction(provider, value) {
    populate('action', provider, value, get('trigger-provider').value)
    validate()
  }
  function open(rule) {
    editing = rule
    editor.hidden = false
    list.disabled = true
    add.hidden = true
    i18n.setText(status, '')
    populate('trigger', rule?.trigger.provider, key(rule?.trigger))
    populateAction(rule?.action.provider, key(rule?.action))
    get('trigger-provider').focus()
  }
  function close() {
    editing = undefined
    editor.hidden = true
    list.disabled = false
    add.hidden = false
  }
  add.addEventListener('click', () => open())
  get('cancel').addEventListener('click', () => {
    close()
    add.focus()
  })
  get('trigger-provider').addEventListener('change', event => {
    populate('trigger', event.target.value)
    populateAction(get('action-provider').value, get('action').value)
  })
  get('action-provider').addEventListener('change', event => populateAction(event.target.value))
  get('trigger').addEventListener('change', validate)
  get('action').addEventListener('change', validate)
  editor.addEventListener('submit', event => {
    event.preventDefault()
    const target = step => {
      const item = selected(step)
      return item.provider === 'projector' ? { provider: 'projector', value: item.value } : item
    }
    if (!get('save').disabled) write({ ...editing, enabled: editing?.enabled ?? true, trigger: target('trigger'), action: target('action') })
  })
  async function write(rule, remove = false) {
    if (remove) {
      if (!window.confirm(t('automations.confirmRemove', { name: ruleName(rule) }))) return
    }
    revision++
    writing = true
    list.disabled = get('fields').disabled = add.disabled = true
    try {
      if (remove) await api.removeAutomation(rule.id)
      else await api.saveAutomation(rule)
      if (!editor.hidden) close()
      status.classList.remove('error')
      i18n.setText(status, remove ? 'automations.removed' : 'automations.saved')
    } catch (error) {
      displayError(error)
    } finally {
      writing = false
      list.disabled = !editor.hidden
      get('fields').disabled = false
      await refresh()
      if (editor.hidden) add.focus({ preventScroll: true })
    }
  }
  function card(rule) {
    const row = get('rule').content.firstElementChild.cloneNode(true)
    i18n.apply(row)
    const parts = row.querySelectorAll('.automation-flow div')
    for (const [index, target] of [rule.trigger, rule.action].entries()) {
      const label = providerName(target.provider)
      parts[index].querySelector('span').textContent = target.deviceName ? `${label} · ${target.deviceName}` : label
      parts[index].querySelector('strong').textContent = describe(target)
    }
    const available = choices.has(key(rule.trigger)) && choices.has(key(rule.action))
    row.querySelector('.warning').hidden = available
    const toggle = row.querySelector('input')
    toggle.checked = rule.enabled
    toggle.disabled = !available && !rule.enabled
    toggle.addEventListener('change', () => {
      toggle.checked = rule.enabled
      write({ ...rule, enabled: !rule.enabled })
    })
    const [edit, remove] = row.querySelectorAll('button')
    edit.addEventListener('click', () => open(rule))
    remove.addEventListener('click', () => write(rule, true))
    const name = ruleName(rule)
    for (const [node, phrase] of [[toggle, 'integrations.enable'], [edit, 'automations.edit'], [remove, 'automations.remove']]) {
      node.setAttribute('aria-label', `${t(phrase)}: ${name}`)
    }
    return row
  }

  async function refresh() {
    if (writing) return
    const request = ++revision
    try {
      const data = await api.getAutomations()
      if (request !== revision) return
      rules = data.rules
      const commands = Object.values(data.choices).filter(Boolean).flat()
      const outputs = controls.getSavedOutputs().map(({ id, label }) => ({ provider: 'projector', value: id, label }))
      choices = new Map([...outputs, ...commands].map(item => [key(item), item]))
      add.disabled = !commands.length
      get('connect').hidden = !!commands.length
      list.replaceChildren(...rules.map(card))
      if (!editor.hidden) {
        populate('trigger', get('trigger-provider').value, get('trigger').value)
        populateAction(get('action-provider').value, get('action').value)
      }
    } catch (error) {
      if (request === revision) displayError(error)
    }
  }
  document.getElementById('slide-visibility').addEventListener('change', refresh)
  document.addEventListener('language-change', () => refresh())
  return refresh
}
