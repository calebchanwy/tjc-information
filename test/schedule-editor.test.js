const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function createEditor(initial = [], initialEnabled = true, save) {
  class Element {
    constructor() {
      this.children = []
      this.dataset = {}
      this.attributes = {}
      this.listeners = {}
      this.classList = { toggle() {} }
      this.value = ''
    }

    appendChild(child) { child.parent = this; this.children.push(child); return child }
    replaceChildren() { this.children = [] }
    remove() { this.parent.children = this.parent.children.filter(child => child !== this) }
    setAttribute(name, value) { this.attributes[name] = value }
    getAttribute(name) { return this.attributes[name] }
    addEventListener(name, callback) { this.listeners[name] = callback }
    focus() {}
    querySelectorAll(selector) {
      return this.children.flatMap(child => [
        ...((selector === '.schedule-row' && child.className === 'schedule-row') ||
          (selector === '[data-field]' && child.dataset.field) ? [child] : []),
        ...child.querySelectorAll(selector)
      ])
    }
    querySelector(selector) {
      if (selector === '.schedule-delete') {
        return this.children.flatMap(child => child.className === 'schedule-delete'
          ? [child]
          : [child.querySelector(selector)].filter(Boolean))[0]
      }
      return this.querySelectorAll(selector)[0]
    }
    dispatch(name) {
      if (this.listeners[name]) this.listeners[name]()
      if (this[`on${name}`]) this[`on${name}`]()
    }
  }
  const ids = ['schedule-editor', 'schedule-events', 'schedule-weekly', 'schedule-special',
    'schedule-enabled', 'schedule-add', 'schedule-add-special', 'schedule-retry', 'schedule-status']
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]))
  elements['schedule-events'].appendChild(elements['schedule-weekly'])
  elements['schedule-events'].appendChild(elements['schedule-special'])
  const document = { getElementById: id => elements[id], createElement: () => new Element() }
  const window = {}
  const context = vm.createContext({ window, document, console })
  for (const file of ['i18n/en.js', 'i18n/zh-Hant.js', 'i18n/zh-Hans.js', 'i18n/i18n.js', 'tabs/schedule.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), context)
  }
  let saved = initial
  let enabled = initialEnabled
  let fail = false
  function persist(schedule, value) {
    if (fail) return false
    saved = JSON.parse(JSON.stringify(schedule))
    enabled = value
    return true
  }
  window.initScheduleEditor({
    getSchedule: () => saved,
    getEnabled: () => enabled,
    onSave: (schedule, value) => save ? save(schedule, value, persist) : persist(schedule, value)
  })
  const rows = () => elements['schedule-events'].querySelectorAll('.schedule-row')
  const set = (row, key, value) => {
    const field = row.querySelectorAll('[data-field]').find(element => element.dataset.field === key)
    field.value = value
    field.dispatch('input')
  }
  return {
    elements, rows, set,
    get saved() { return saved },
    get enabled() { return enabled },
    set fail(value) { fail = value }
  }
}

test('schedule autosaves complete rows, deletions and the toggle independently of incomplete edits', () => {
  const original = { name: 'Service', day: 6, start: '10:00' }
  const editor = createEditor([original])
  const row = editor.rows()[0]
  editor.set(row, 'name', '')
  assert.deepEqual(editor.saved, [original])
  editor.elements['schedule-add-special'].dispatch('click')
  const special = editor.rows()[1]
  editor.set(special, 'name', 'Conference')
  editor.set(special, 'date', '2026-12-19')
  editor.set(special, 'start', '14:00')
  assert.deepEqual(editor.saved, [original, { name: 'Conference', date: '2026-12-19', start: '14:00' }])
  editor.elements['schedule-enabled'].checked = false
  editor.elements['schedule-enabled'].dispatch('change')
  assert.equal(editor.enabled, false)
  editor.set(row, 'name', 'Worship')
  assert.equal(editor.saved[0].name, 'Worship')
  special.querySelector('.schedule-delete').dispatch('click')
  assert.deepEqual(editor.saved, [{ name: 'Worship', day: 6, start: '10:00' }])
})

test('weekly and special events keep independent accessible numbers when rows change', () => {
  const editor = createEditor([
    { name: 'Study', day: 2, start: '18:00' },
    { name: 'Conference', date: '2026-12-26', start: '09:00' },
    { name: 'Service', day: 6, start: '10:00' }
  ])
  const labels = () => editor.rows().map(row => row.getAttribute('aria-label'))
  assert.deepEqual(labels(), ['Weekly event 1', 'Weekly event 2', 'Special event 1'])
  editor.rows()[0].querySelector('.schedule-delete').dispatch('click')
  editor.elements['schedule-add-special'].dispatch('click')
  assert.deepEqual(labels(), ['Weekly event 1', 'Special event 1', 'Special event 2'])
  assert.equal(editor.rows()[0].querySelector('.schedule-delete').getAttribute('aria-label'), 'Delete weekly event 1')
})

test('failed automatic saves expose a retry without discarding edits', () => {
  const editor = createEditor()
  editor.elements['schedule-add'].dispatch('click')
  const row = editor.rows()[0]
  editor.set(row, 'name', 'Study')
  editor.set(row, 'day', '3')
  editor.fail = true
  editor.set(row, 'start', '19:30')
  assert.deepEqual(editor.saved, [])
  assert.equal(editor.elements['schedule-retry'].hidden, false)
  assert.match(editor.elements['schedule-status'].textContent, /Unable to save/)
  editor.fail = false
  editor.elements['schedule-retry'].dispatch('click')
  assert.deepEqual(editor.saved, [{ name: 'Study', day: 3, start: '19:30' }])
  assert.equal(editor.elements['schedule-retry'].hidden, true)
})

test('async editor saves wait for confirmation and persist edits made during an in-flight save', async () => {
  const original = { name: 'Service', day: 6, start: '10:00' }
  const pending = []
  const editor = createEditor([original], true, (schedule, enabled, persist) =>
    new Promise(resolve => pending.push(() => resolve(persist(schedule, enabled)))))
  const row = editor.rows()[0]

  editor.set(row, 'name', 'Worship')
  assert.deepEqual(editor.saved, [original])
  editor.set(row, 'start', '11:00')
  pending.shift()()
  await new Promise(resolve => setImmediate(resolve))

  assert.deepEqual(editor.saved, [{ name: 'Worship', day: 6, start: '10:00' }])
  assert.equal(pending.length, 1)
  pending.shift()()
  await new Promise(resolve => setImmediate(resolve))

  assert.deepEqual(editor.saved, [{ name: 'Worship', day: 6, start: '11:00' }])
  assert.equal(editor.elements['schedule-retry'].hidden, true)
})
