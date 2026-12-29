const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

test('slide content settings group visibility, limits and output options without changing controls', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/settings.html'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  const card = html.match(/<section class="control-card slide-settings-card[^"]*"[^>]*aria-labelledby="slide-settings-title"[\s\S]*?<\/section>/)[0]
  const hymnCard = html.match(/<section class="control-card slide-settings-card[^"]*"[^>]*aria-labelledby="hymn-settings-title"[\s\S]*?<\/section>/)[0]
  assert.equal([...card.matchAll(/class="slide-settings-group(?: slide-settings-options)?"/g)].length, 2)
  assert.equal([...hymnCard.matchAll(/class="slide-settings-group(?: slide-settings-options)?"/g)].length, 2)
  assert.equal([...card.matchAll(/class="slide-setting-option"/g)].length, 1)
  assert.equal([...hymnCard.matchAll(/class="slide-setting-option"/g)].length, 1)
  assert.match(card, /id="slide-visibility"[^>]*role="group" aria-labelledby="slide-visibility-title"/)
  for (const [id, value] of [['max-hymns', 2], ['max-hymnal', 3], ['max-communion', 3]]) {
    assert.match(hymnCard, new RegExp(`for="${id}"`))
    assert.match(hymnCard, new RegExp(`id="${id}" type="number" min="1" step="1" value="${value}"`))
  }
  assert.match(hymnCard, /id="show-hymn-titles" type="checkbox" checked aria-describedby="hymn-titles-help"/)
  assert.match(html, /id="match-hymn-title-size" type="checkbox" aria-describedby="match-hymn-title-size-help"/)
  assert.match(card, /id="showReminder" type="checkbox" checked aria-describedby="reminder-help"/)
  assert.match(css, /\.slide-settings-card #slide-visibility\s*\{[^}]*repeat\(auto-fit/)
  // Only the checkbox itself shows focus, never its whole row.
  assert.doesNotMatch(css, /\.checkbox-field:focus-within/)
})

test('Settings follows task order and separates interface language from live projector controls', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/settings.html'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  const headings = [...html.matchAll(/<section[^>]*aria-labelledby="([^"]+)"/g)].map(match => match[1])
  assert.deepEqual(headings, ['language-settings-title', 'editing-settings-title', 'display-settings-title',
    'slide-settings-title', 'hymn-settings-title', 'bible-settings-title', 'integration-title', 'app-updates-title'])
  const panels = [...html.matchAll(/data-settings-panel="([^"]+)"/g)].map(match => match[1])
  assert.deepEqual(panels, ['general', 'display', 'slides', 'integrations', 'about'])
  for (const id of panels) {
    assert.match(html, new RegExp(`id="settings-tab-${id}"[^>]*role="tab"[^>]*aria-controls="settings-panel-${id}"`))
    assert.match(html, new RegExp(`id="settings-panel-${id}" class="settings-panel" role="tabpanel" aria-labelledby="settings-tab-${id}"`))
  }
  assert.match(html, /id="settings-tab-integrations"[^>]*hidden/)
  for (const id of panels) {
    assert.match(html, new RegExp(`id="settings-tab-${id}"[^>]*><svg viewBox="0 0 24 24" aria-hidden="true">[\\s\\S]*?</svg><span data-i18n="settings\\.tab\\w+">`))
  }
  assert.match(html, /id="auto-fit-titles" type="checkbox" checked aria-describedby="auto-fit-titles-help"/)
  assert.match(html, /data-settings-panel="integrations"[\s\S]*id="integration-settings"/)
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])
  assert.equal(new Set(ids).size, ids.length)
  assert.match(html, /class="projector-language-fields">[\s\S]*?id="primary-language"[\s\S]*?id="secondary-language"/)
  assert.match(html, /id="apply-projector-monitor"[^>]*disabled><svg[^>]*aria-hidden="true"[\s\S]*?<span data-i18n="settings.applyMonitor"/)
  assert.match(html, /id="primary-language" aria-describedby="language-settings-help"/)
  assert.match(html, /id="secondary-language" aria-describedby="language-settings-help"/)
  assert.match(css, /\.settings-workspace\s*\{[^}]*align-items: start;/)
  assert.match(css, /\.settings-workspace \.control-status:empty\s*\{ display: none; \}/)
  assert.match(css, /\.settings-workspace #integration-list\s*\{[^}]*repeat\(auto-fit/)
})

test('app settings groups updates, help and backups without spreading links across the card', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/settings.html'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(html, /data-settings-panel="about"[^>]*>\s*<section class="control-card app-settings-card"/)
  assert.equal([...html.matchAll(/id="app-updates-title"/g)].length, 1)
  assert.match(html, /class="app-info">[\s\S]*class="app-version-info"[\s\S]*class="control-actions app-update-actions"/)
  const help = html.match(/class="control-actions app-help-actions">([\s\S]*?)<\/div>/)[1]
  for (const id of ['app-guide-link', 'app-issue-link', 'app-github-link']) {
    assert.match(help, new RegExp(`id="${id}" class="app-help-link"`))
  }
  assert.match(css, /\.app-info\s*\{[^}]*flex-wrap: wrap;[^}]*align-items: center;/)
  assert.doesNotMatch(css, /\.app-info\s*\{[^}]*justify-content: space-between/)
  assert.match(css, /\.app-settings-card :is\(#settings-backups, #settings-reset\)\s*\{[^}]*border-top:/)
  assert.match(css, /\.app-settings-card \.control-status:empty\s*\{ display: none; \}/)
  assert.match(css, /\.settings-workspace \.app-help-actions\s*\{[^}]*grid-template-columns: repeat\(auto-fit/)
  for (const id of ['check-app-update', 'download-app-update', 'app-guide-link', 'app-issue-link',
    'app-github-link', 'backup-settings', 'restore-settings']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*><svg[^>]*aria-hidden="true"[\\s\\S]*?<span data-i18n=`))
  }
})

test('settings opens project and guide links in the browser and reports failures', async () => {
  const elements = {}
  for (const id of ['app-version', 'check-app-update', 'download-app-update', 'app-update-status',
    'language-select', 'primary-language', 'secondary-language',
    'app-github-link', 'app-guide-link', 'app-issue-link', 'app-github-status', 'projector-monitor', 'apply-projector-monitor', 'projector-monitor-status']) {
    elements[id] = { textContent: '', dataset: {}, classList: { toggle() {} }, addEventListener(name, callback) { this[name] = callback } }
    elements[id].options = []
    elements[id].add = option => elements[id].options.push(option)
  }
  let shouldFail = false
  let opened = 0
  let guidesOpened = 0
  let issuesOpened = 0
  const window = { electronAPI: { openGitHubProject: async () => {
    opened++
    if (shouldFail) throw new Error('Browser unavailable')
  }, openUserGuide: async () => {
    guidesOpened++
    if (shouldFail) throw new Error('Browser unavailable')
  }, reportIssue: async () => {
    issuesOpened++
    if (shouldFail) throw new Error('Browser unavailable')
  } } }
  const listeners = {}
  const document = { getElementById: id => elements[id],
    addEventListener(name, listener) { (listeners[name] ??= []).push(listener) },
    dispatchEvent(event) { for (const listener of listeners[event.type] ?? []) listener(event) },
    documentElement: {}, querySelectorAll: () => [] }
  window.document = document
  const context = vm.createContext({ window, document,
    Event: class { constructor(type) { this.type = type } },
    Option: class { constructor(text, value) { this.text = text; this.value = value } }, console: { error() {} } })
  for (const file of ['i18n/en.js', 'i18n/zh-Hant.js', 'i18n/zh-Hans.js', 'i18n/i18n.js', 'tabs/settings.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), context)
  }
  window.initSettings()
  assert.equal(elements['primary-language'].value, 'en')
  assert.equal(elements['secondary-language'].value, 'zh-Hant')
  elements['language-select'].value = 'zh-Hans'
  elements['language-select'].change()
  assert.equal(window.I18n.language, 'zh-Hans')
  assert.equal(window.I18n.slideLanguage, 'zh-Hant')
  elements['primary-language'].value = 'zh-Hans'
  elements['primary-language'].change()
  assert.equal(window.I18n.primaryLanguage, 'zh-Hans')
  assert.equal(elements['secondary-language'].value, 'en')
  assert.equal(elements['secondary-language'].options.filter(option => !option.disabled).length, 1)
  elements['primary-language'].value = 'en'
  elements['primary-language'].change()
  assert.equal(window.I18n.secondaryLanguage, 'zh-Hans')
  elements['secondary-language'].value = 'zh-Hant'
  elements['secondary-language'].change()
  assert.equal(window.I18n.slideLanguage, 'zh-Hant')
  assert.equal(window.I18n.language, 'zh-Hans')
  elements['language-select'].value = 'en'
  elements['language-select'].change()
  let prevented = false
  const event = { preventDefault() { prevented = true } }
  await elements['app-github-link'].click(event)
  assert.equal(prevented, true)
  assert.equal(opened, 1)
  assert.equal(elements['app-github-status'].textContent, '')
  prevented = false
  await elements['app-guide-link'].click(event)
  assert.equal(prevented, true)
  assert.equal(guidesOpened, 1)
  assert.equal(elements['app-github-status'].textContent, '')
  prevented = false
  await elements['app-issue-link'].click(event)
  assert.equal(prevented, true)
  assert.equal(issuesOpened, 1)
  assert.equal(elements['app-github-status'].textContent, '')
  shouldFail = true
  await elements['app-github-link'].click(event)
  assert.match(elements['app-github-status'].textContent, /Unable to open the browser/)
  await elements['app-guide-link'].click(event)
  assert.match(elements['app-github-status'].textContent, /Unable to open the browser/)
  await elements['app-issue-link'].click(event)
  assert.match(elements['app-github-status'].textContent, /Unable to open the browser/)
})

test('settings sections switch with clicks and arrow keys and the Integrations tab follows its content', () => {
  const make = (id, panel) => {
    const element = { id, hidden: false, tabIndex: 0, attrs: { 'aria-controls': panel?.id }, listeners: {},
      setAttribute(name, value) { this.attrs[name] = value }, getAttribute(name) { return this.attrs[name] },
      addEventListener(name, callback) { this.listeners[name] = callback }, focus() { this.focused = true } }
    return element
  }
  const names = ['general', 'display', 'slides', 'integrations', 'about']
  const panels = Object.fromEntries(names.map(name => [name, { id: `settings-panel-${name}`, hidden: name !== 'general', children: [] }]))
  const tabs = names.map(name => make(`settings-tab-${name}`, panels[name]))
  tabs[0].attrs['aria-selected'] = 'true'
  tabs[3].hidden = true
  const elements = Object.fromEntries([...tabs, ...Object.values(panels)].map(item => [item.id, item]))
  const context = vm.createContext({
    window: { adminTabModules: {} },
    document: { querySelectorAll: selector => selector === '[data-settings-tab]' ? tabs : [], getElementById: id => elements[id] }
  })
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/settings.js'), 'utf8')
  vm.runInContext(source.slice(source.indexOf('function initSettingsNav()'), source.indexOf('window.initSettings')) + '\ninitSettingsNav()', context)
  const visible = () => tabs.filter((tab, index) => !panels[names[index]].hidden).map(tab => tab.id)
  assert.deepEqual(visible(), ['settings-tab-general'])
  tabs[2].listeners.click()
  assert.deepEqual(visible(), ['settings-tab-slides'])
  assert.equal(tabs[2].attrs['aria-selected'], 'true')
  assert.equal(tabs[0].tabIndex, -1)
  let prevented = false
  tabs[2].listeners.keydown({ key: 'ArrowRight', preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  assert.deepEqual(visible(), ['settings-tab-about'])
  assert.equal(tabs[4].focused, true)
  tabs[4].listeners.keydown({ key: 'ArrowRight', preventDefault() {} })
  assert.deepEqual(visible(), ['settings-tab-general'])
  tabs[0].listeners.keydown({ key: 'End', preventDefault() {} })
  assert.deepEqual(visible(), ['settings-tab-about'])
})

test('reset is a confirmed, clearly separated danger action that is only available in the desktop app', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/settings.html'), 'utf8')
  assert.match(html, /id="settings-reset" hidden>[\s\S]*id="reset-app" type="button" class="danger" aria-describedby="reset-help"/)
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/settings.js'), 'utf8')
  const make = () => ({ hidden: true, disabled: false, textContent: '', listeners: {}, addEventListener(name, callback) { this.listeners[name] = callback } })
  const run = async api => {
    const elements = { 'settings-reset': make(), 'reset-app': make(), 'reset-status': make() }
    const texts = []
    const context = vm.createContext({ window: { electronAPI: api, I18n: { setText: (element, key) => texts.push(key) } },
      document: { getElementById: id => elements[id] }, console: { error() {} } })
    vm.runInContext(source.slice(source.indexOf('function initReset()'), source.indexOf('function initSettingsNav()')) + '\ninitReset()', context)
    return { elements, texts }
  }
  assert.equal((await run({})).elements['settings-reset'].hidden, true)
  let calls = 0
  const ok = await run({ resetSettings: async () => { calls++ } })
  assert.equal(ok.elements['settings-reset'].hidden, false)
  await ok.elements['reset-app'].listeners.click()
  assert.equal(calls, 1)
  assert.equal(ok.elements['reset-app'].disabled, false)
  const failing = await run({ resetSettings: async () => { throw new Error('nope') } })
  await failing.elements['reset-app'].listeners.click()
  assert.ok(failing.texts.includes('settings.resetFailed'))
})
