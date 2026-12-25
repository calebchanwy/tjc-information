const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const presentation = require('../src/presentation.js')

function editor(initial = []) {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service.js'), 'utf8')
  const error = { hidden: true }
  const search = { value: '', addEventListener(name, listener) { if (name === 'keydown') context.keydown = listener } }
  const context = vm.createContext({
    selected: initial.map(number => [number, {}]), current: { value: '' }, search,
    activeSuggestion: -1, suggestions: { children: [], classList: { contains: () => true } },
    searchableEntries: ['1', '2', '3'].map(number => ({ entry: [number, {}], exactLabels: [number] })),
    window: { Presentation: presentation },
    document: { getElementById: () => error },
    i18n: { setText(node, key) { node.textContent = key } },
    commitPlan() { context.commits++ }, closeSuggestions() {}, commits: 0
  })
  vm.runInContext(source.slice(source.indexOf('  const exactEntries = new Map()'), source.indexOf('  let selected =')), context)
  vm.runInContext(source.slice(source.indexOf('  function add(entry)'), source.indexOf('  function closeSuggestions()')), context)
  vm.runInContext(source.slice(source.indexOf("  search.addEventListener('keydown'"), source.indexOf('  window.hymnPlanController =')), context)
  return { context, error, enter(value, extra = {}) {
    search.value = value
    context.keydown({ key: 'Enter', preventDefault() {}, ...extra })
  } }
}

test('shared hymn entry adds comma-separated, whitespace-trimmed numbers in one update', () => {
  const { context, enter } = editor()
  enter(' 1 ,  2, 3 ')
  assert.deepEqual(Array.from(context.selected, entry => entry[0]), ['1', '2', '3'])
  assert.equal(context.current.value, '1')
  assert.equal(context.commits, 1)
  assert.equal(context.search.value, '')
})

test('batch entry skips duplicates while preserving the existing plan and selection', () => {
  const { context, enter } = editor(['2'])
  context.current.value = '2'
  enter('1, 2, 1, 3')
  assert.deepEqual(Array.from(context.selected, entry => entry[0]), ['2', '1', '3'])
  assert.equal(context.current.value, '2')
  assert.equal(context.commits, 1)
})

test('invalid batches are rejected without partially inserting or discarding input', () => {
  const { context, error, enter } = editor()
  enter('1, unknown, 2')
  assert.equal(context.selected.length, 0)
  assert.equal(context.commits, 0)
  assert.equal(context.search.value, '1, unknown, 2')
  assert.equal(error.hidden, false)
  assert.equal(error.textContent, 'hymns.noExactMatch')
})

test('single entries remain supported; empty, composing and repeated entries do not insert', () => {
  const { context, enter } = editor()
  enter('1', { repeat: true })
  enter('2', { isComposing: true })
  enter(' , ')
  assert.equal(context.commits, 0)
  enter(' 3 ')
  assert.deepEqual(Array.from(context.selected, entry => entry[0]), ['3'])
})

test('exact-label indexing preserves the first sorted match for duplicate titles', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service.js'), 'utf8')
  const first = { exactLabels: ['same', '1'] }
  const second = { exactLabels: ['same', '2'] }
  const context = vm.createContext({ searchableEntries: [first, second] })
  vm.runInContext(source.slice(source.indexOf('  const exactEntries = new Map()'), source.indexOf('  let selected =')), context)
  assert.equal(vm.runInContext("exactEntries.get('same')", context), first)
  assert.equal(vm.runInContext("exactEntries.get('2')", context), second)
})

test('suggestion search stops at the visible limit and retains sorted order', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service.js'), 'utf8')
  let scanned = 0
  const buttons = []
  const context = vm.createContext({
    search: { value: 'common', setAttribute() {} },
    closeSuggestions() {},
    suggestions: { classList: { remove() {} }, replaceChildren() { buttons.length = 0 }, appendChild(button) { buttons.push(button) } },
    searchableEntries: Array.from({ length: 5000 }, (_, index) => ({
      get searchText() { scanned++; return 'common' },
      label: { zh: String(index) }
    })),
    document: { createElement: () => ({ setAttribute() {}, addEventListener() {} }) },
    window: { Presentation: { chineseText: label => label.zh } }
  })
  vm.runInContext(source.slice(source.indexOf('  function renderSuggestions()'), source.indexOf("  search.addEventListener('input'")), context)
  context.renderSuggestions()
  assert.equal(scanned, 80)
  assert.equal(buttons.length, 80)
  assert.equal(buttons[0].textContent, '0')
  assert.equal(buttons[79].textContent, '79')
})
