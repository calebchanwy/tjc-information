const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

test('slide content settings group visibility, limits and output options without changing controls', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/settings.html'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  const card = html.match(/<section class="control-card slide-settings-card"[\s\S]*?<\/section>/)[0]
  assert.equal([...card.matchAll(/class="slide-settings-group(?: slide-settings-options)?"/g)].length, 3)
  assert.equal([...card.matchAll(/class="slide-setting-option"/g)].length, 2)
  assert.match(card, /id="slide-visibility"[^>]*role="group" aria-labelledby="slide-visibility-title"/)
  for (const [id, value] of [['max-hymns', 2], ['max-hymnal', 3], ['max-communion', 3]]) {
    assert.match(card, new RegExp(`for="${id}"`))
    assert.match(card, new RegExp(`id="${id}" type="number" min="1" step="1" value="${value}"`))
  }
  assert.match(card, /id="show-hymn-titles" type="checkbox" checked aria-describedby="hymn-titles-help"/)
  assert.match(card, /id="showReminder" type="checkbox" checked/)
  assert.match(css, /\.slide-settings-card #slide-visibility\s*\{[^}]*repeat\(auto-fit/)
  assert.match(css, /\.slide-settings-card \.checkbox-field:focus-within\s*\{[^}]*outline:/)
})

test('Settings follows task order and separates interface language from live projector controls', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/settings.html'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  const headings = [...html.matchAll(/<section[^>]*aria-labelledby="([^"]+)"/g)].map(match => match[1])
  assert.deepEqual(headings, ['app-updates-title', 'language-settings-title', 'display-settings-title',
    'slide-settings-title', 'editing-settings-title', 'integration-title'])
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
  assert.match(html, /class="settings-workspace">\s*<section class="control-card app-settings-card"/)
  assert.equal([...html.matchAll(/id="app-updates-title"/g)].length, 1)
  assert.match(css, /\.settings-workspace > \.app-settings-card\s*\{ grid-column: 1 \/ -1; \}/)
  assert.match(html, /class="app-info">[\s\S]*class="app-version-info"[\s\S]*class="control-actions app-update-actions"/)
  const help = html.match(/class="control-actions app-help-actions">([\s\S]*?)<\/div>/)[1]
  for (const id of ['app-guide-link', 'app-issue-link', 'app-github-link']) {
    assert.match(help, new RegExp(`id="${id}" class="app-help-link"`))
  }
  assert.match(css, /\.app-info\s*\{[^}]*flex-wrap: wrap;[^}]*align-items: center;/)
  assert.doesNotMatch(css, /\.app-info\s*\{[^}]*justify-content: space-between/)
  assert.match(css, /\.app-settings-card #settings-backups\s*\{[^}]*border-top:/)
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
