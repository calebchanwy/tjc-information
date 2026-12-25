const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function controls() {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const fields = {}
  for (const id of ['englishBook', 'chineseBook', 'chapter', 'verse']) {
    fields[id] = { id, tagName: 'INPUT', value: `new ${id}`,
      focus() { context.focused = id }, select() {} }
  }
  fields['slide-fields'] = { addEventListener(name, listener) { if (name === 'keydown') context.keydown = listener } }
  const context = vm.createContext({
    get: id => fields[id], drafts: { bible: {} }, currentType: 'bible',
    bibleBookKeys: ['englishBook', 'chineseBook'],
    bibleReferenceKeys: ['englishBook', 'chineseBook', 'chapter', 'verse'],
    settings: { enter: true }, updateCurrentSlide() { context.updates++ },
    refreshDraftSaveStatus() {}, updates: 0
  })
  vm.runInContext(source.slice(source.indexOf("  const verseInput = get('verse')"), source.indexOf('  function setPreviewShape()')), context)
  return { context, fields, press(id, key, extra = {}) {
    context.keydown({ target: fields[id], key, preventDefault() {}, ...extra })
  } }
}

test('only Enter in Verse applies both book names, chapter and verse together', () => {
  const { context, fields, press } = controls()
  for (const id of ['englishBook', 'chineseBook', 'chapter']) {
    press(id, 'Enter')
    assert.equal(context.updates, 0)
    assert.deepEqual(context.drafts.bible, {})
  }
  press('verse', 'Enter')
  assert.equal(context.updates, 1)
  for (const id of ['englishBook', 'chineseBook', 'chapter', 'verse']) assert.equal(context.drafts.bible[id], fields[id].value)
  assert.equal(context.focused, 'englishBook')
})

test('Tab advances without applying and modified/repeated Enter never applies', () => {
  const { context, press } = controls()
  press('englishBook', 'Tab')
  assert.equal(context.focused, 'chapter')
  for (const extra of [{ shiftKey: true }, { isComposing: true }, { repeat: true }, { ctrlKey: true }]) press('verse', 'Enter', extra)
  assert.equal(context.updates, 0)
})

test('book Tab and Enter prefer the highlighted match, otherwise the first match', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/admin.js'), 'utf8')
  for (const id of ['englishBook', 'chineseBook']) {
    const handlers = {}
    let selected = ''
    const first = { click() { selected = 'first' } }
    const active = { click() { selected = 'active'; input.value = 'John' } }
    const list = { classList: { contains: () => false }, firstElementChild: first, querySelector: () => active }
    const keyboard = controls()
    const input = keyboard.fields[id]
    input.value = 'Jo'
    input.addEventListener = (name, listener) => { handlers[name] = listener }
    const context = vm.createContext({
      document: { getElementById: key => key === id ? input : null, querySelectorAll: () => [] },
      $: () => list
    })
    vm.runInContext(source.slice(source.indexOf('function bindServiceInputHandlers()'), source.indexOf('function loadExtensions(')), context)
    context.bindServiceInputHandlers()
    handlers.keydown({ key: 'Tab', preventDefault() {} })
    assert.equal(selected, 'active')
    handlers.keydown({ key: 'Enter', preventDefault() {} })
    assert.equal(selected, 'active')
    selected = ''
    handlers.keydown({ key: 'Tab', shiftKey: true })
    assert.equal(selected, '')
    input.value = ' '
    handlers.keydown({ key: 'Tab', preventDefault() {} })
    assert.equal(selected, 'active')
    handlers.keydown({ key: 'Enter', preventDefault() {} })
    assert.equal(selected, 'active')
    assert.equal(input.value, 'John')
    keyboard.press(id, 'Enter')
    assert.equal(keyboard.context.focused, 'chapter')
    assert.equal(keyboard.context.updates, 0)
    assert.equal(input.value, 'John')
    selected = ''
    input.value = ''
    list.querySelector = () => null
    handlers.keydown({ key: 'Enter', preventDefault() {} })
    assert.equal(selected, '')
    handlers.keydown({ key: 'Tab', preventDefault() {} })
    assert.equal(selected, '')
    input.value = 'Jo'
    handlers.keydown({ key: 'Tab', preventDefault() {} })
    assert.equal(selected, 'first')
  }
})

test('applying blank books clears chapter and verse and restores title-only output', () => {
  const presentation = require('../src/presentation.js')
  const { context, fields, press } = controls()
  fields.englishBook.value = ' '
  fields.chineseBook.value = ''
  press('verse', 'Enter')
  for (const id of ['englishBook', 'chineseBook', 'chapter', 'verse']) {
    assert.equal(fields[id].value, '')
    assert.equal(context.drafts.bible[id], '')
  }
  assert.equal(context.updates, 1)
  const output = presentation.slideForOutput({ ...context.drafts.bible, type: 'bible', englishTitle: 'Service title' })
  assert.equal(output.type, 'service')
  assert.equal(output.englishTitle, 'Service title')
})

test('one populated book name preserves chapter and verse', () => {
  for (const empty of ['englishBook', 'chineseBook']) {
    const { context, fields, press } = controls()
    fields[empty].value = ''
    press('verse', 'Enter')
    assert.equal(context.drafts.bible.chapter, 'new chapter')
    assert.equal(context.drafts.bible.verse, 'new verse')
  }
})

test('Enter in either empty book field immediately clears the entire reference', () => {
  const presentation = require('../src/presentation.js')
  for (const id of ['englishBook', 'chineseBook']) {
    const { context, fields, press } = controls()
    fields[id].value = ' '
    press(id, 'Enter')
    for (const field of ['englishBook', 'chineseBook', 'chapter', 'verse']) {
      assert.equal(fields[field].value, '')
      assert.equal(context.drafts.bible[field], '')
    }
    assert.equal(context.updates, 1)
    assert.equal(context.focused, id)
    assert.equal(presentation.slideForOutput({ ...context.drafts.bible, type: 'bible' }).type, 'service')
  }
})
