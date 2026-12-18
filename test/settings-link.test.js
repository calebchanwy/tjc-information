const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

test('settings opens the GitHub project in the browser and reports failures', async () => {
  const elements = {}
  for (const id of ['app-version', 'check-app-update', 'download-app-update', 'app-update-status',
    'app-github-link', 'app-github-status', 'projector-monitor', 'apply-projector-monitor', 'projector-monitor-status']) {
    elements[id] = { textContent: '', dataset: {}, classList: { toggle() {} }, addEventListener(name, callback) { this[name] = callback } }
  }
  let shouldFail = false
  let opened = 0
  const window = { electronAPI: { openGitHubProject: async () => {
    opened++
    if (shouldFail) throw new Error('Browser unavailable')
  } } }
  const document = { getElementById: id => elements[id] }
  const context = vm.createContext({ window, document, console: { error() {} } })
  for (const file of ['i18n/en.js', 'i18n/zh-Hant.js', 'i18n/zh-Hans.js', 'i18n/i18n.js', 'tabs/settings.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), context)
  }
  window.initSettings()
  let prevented = false
  const event = { preventDefault() { prevented = true } }
  await elements['app-github-link'].click(event)
  assert.equal(prevented, true)
  assert.equal(opened, 1)
  assert.equal(elements['app-github-status'].textContent, '')
  shouldFail = true
  await elements['app-github-link'].click(event)
  assert.match(elements['app-github-status'].textContent, /Unable to open the browser/)
})
