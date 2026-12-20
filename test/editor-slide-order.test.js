const test = require('node:test')
const assert = require('node:assert/strict')
const { createEditorSlideOrder } = require('../src/tabs/editor-slide-order')
const presentation = require('../src/presentation')

function fixture() {
  const elements = new Map()
  function node() {
    return {
      listeners: {}, attributes: {}, classList: { toggle() {}, add() {}, remove() {} },
      style: { removeProperty(name) { delete this[name] } },
      animate() { return { cancel() {} } },
      scrollTop: 0,
      addEventListener(name, callback) { this.listeners[name] = callback },
      setAttribute(name, value) { this.attributes[name] = value },
      getAttribute(name) { return this.attributes[name] },
      removeAttribute(name) { delete this.attributes[name] },
      focus() { this.focused = true }
    }
  }
  const get = id => {
    if (!elements.has(id)) elements.set(id, node())
    return elements.get(id)
  }
  let cards = ['bible', 'hymns', 'welcome'].map((id, index) => {
    const card = node()
    const radio = { value: id, checked: id === 'bible' }
    card.querySelector = selector => selector === 'input' ? radio : null
    card.closest = () => card
    card.getBoundingClientRect = () => ({ left: index * 100, right: (index + 1) * 100, top: 0, bottom: 50, width: 100, height: 50 })
    return card
  })
  get('slideType').querySelectorAll = () => cards
  get('slideType').closest = () => get('scroll')
  let order = ['bible', 'hidden', 'hymns', 'welcome']
  let displayed = [...order]
  let saveResult = true
  let saves = 0
  const api = createEditorSlideOrder({
    document: { getElementById: get }, presentation,
    i18n: { t: (key, params) => `${key}:${params.label}`, setText: (node, key, params) => { node.text = key; node.params = params } },
    getOrder: () => order, setOrder: next => { order = next },
    arrange: next => { displayed = [...next] },
    save: async () => { saves++; return saveResult },
    labelFor: id => id,
    setExpanded: value => get('slide-type-toggle').setAttribute('aria-expanded', String(value))
  })
  const event = (card, key) => ({
    target: card, key, clientX: 290, clientY: 25,
    preventDefault() { this.prevented = true }, stopPropagation() {}
  })
  api.refresh()
  return {
    api, get, event, cards, order: () => order, displayed: () => displayed, saves: () => saves,
    fail: () => { saveResult = false }, succeed: () => { saveResult = true },
    add: () => { order = [...order, 'custom-1'] },
    hide: () => { cards = cards.filter(card => card.querySelector('input').value !== 'hymns') }
  }
}

test('editor reorder expands all slides, suppresses selection and supports keyboard apply', async () => {
  const f = fixture()
  f.get('editor-reorder').listeners.click()
  assert.equal(f.get('slide-type-toggle').getAttribute('aria-expanded'), 'true')
  assert.equal(f.get('add-slide').disabled, true)
  assert.equal(f.cards[0].querySelector('input').tabIndex, -1)
  const click = f.event(f.cards[1])
  f.get('slideType').listeners.click(click)
  assert.equal(click.prevented, true)
  assert.equal(f.cards[0].querySelector('input').checked, true)
  f.get('slideType').listeners.keydown(f.event(f.cards[0], 'ArrowRight'))
  assert.deepEqual(f.displayed(), ['hidden', 'hymns', 'bible', 'welcome'])
  assert.deepEqual(f.order(), ['bible', 'hidden', 'hymns', 'welcome'])
  assert.equal(f.get('editor-reorder-position').params.position, 2)
  await f.get('editor-reorder-apply').listeners.click()
  assert.deepEqual(f.order(), ['hidden', 'hymns', 'bible', 'welcome'])
  assert.equal(f.saves(), 1)
  assert.equal(f.get('slide-type-toggle').getAttribute('aria-expanded'), 'false')
  assert.equal(f.get('add-slide').disabled, false)
  assert.equal(f.cards[0].attributes.role, undefined)
})

test('editor drag/drop cancels without saving, while dropped cards can be applied', async () => {
  const f = fixture()
  f.get('editor-reorder').listeners.click()
  f.get('slideType').listeners.dragstart(f.event(f.cards[0]))
  const drop = f.event(f.cards[2])
  f.get('slideType').listeners.dragover(drop)
  assert.equal(drop.prevented, true)
  assert.deepEqual(f.api.order(), ['hidden', 'hymns', 'welcome', 'bible'])
  assert.equal(f.cards[0].style.order, 3)
  assert.deepEqual(f.displayed(), ['bible', 'hidden', 'hymns', 'welcome'])
  f.get('slideType').listeners.drop(drop)
  f.get('slideType').listeners.dragend()
  assert.deepEqual(f.displayed(), ['hidden', 'hymns', 'welcome', 'bible'])
  f.get('editor-reorder-cancel').listeners.click()
  assert.deepEqual(f.displayed(), ['bible', 'hidden', 'hymns', 'welcome'])
  assert.equal(f.saves(), 0)
  f.get('editor-reorder').listeners.click()
  f.get('slideType').listeners.dragstart(f.event(f.cards[0]))
  f.get('slideType').listeners.dragover(f.event(f.cards[2]))
  f.get('slideType').listeners.drop(f.event(f.cards[2]))
  f.get('slideType').listeners.dragend()
  await f.get('editor-reorder-apply').listeners.click()
  assert.deepEqual(f.order(), ['hidden', 'hymns', 'welcome', 'bible'])
})

test('dragging outside or cancelling restores pending order and clears visual ordering', () => {
  const f = fixture()
  f.get('editor-reorder').listeners.click()
  f.get('slideType').listeners.dragstart(f.event(f.cards[0]))
  f.get('slideType').listeners.dragover(f.event(f.cards[2]))
  assert.equal(f.cards[0].style.order, 3)
  f.get('slideType').listeners.dragend()
  assert.deepEqual(f.api.order(), ['bible', 'hidden', 'hymns', 'welcome'])
  assert.equal(f.cards[0].style.order, undefined)
  assert.equal(f.saves(), 0)
})
test('editor save failure retains draft order for retry and leaves committed order unchanged', async () => {
  const f = fixture()
  f.get('editor-reorder').listeners.click()
  f.get('slideType').listeners.keydown(f.event(f.cards[0], 'ArrowRight'))
  f.fail()
  await f.get('editor-reorder-apply').listeners.click()
  assert.deepEqual(f.order(), ['bible', 'hidden', 'hymns', 'welcome'])
  assert.equal(f.get('editor-reorder-status').text, 'storage.saveFailed')
  assert.equal(f.get('editor-reorder-actions').hidden, false)
  f.succeed()
  await f.get('editor-reorder-apply').listeners.click()
  assert.deepEqual(f.order(), ['hidden', 'hymns', 'bible', 'welcome'])
})

test('refresh keeps hidden/new slides without changing keyboard selection', () => {
  const f = fixture()
  f.get('editor-reorder').listeners.click()
  f.add()
  f.hide()
  f.api.refresh()
  f.get('slideType').listeners.keydown(f.event(f.cards[0], 'ArrowRight'))
  assert.deepEqual(f.api.order(), ['hidden', 'hymns', 'welcome', 'bible', 'custom-1'])
  assert.equal(f.cards[0].querySelector('input').checked, true)
})
