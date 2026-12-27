const test = require('node:test')
const assert = require('node:assert/strict')
const { attach, caretIndexAt, scrollStep } = require('../src/tabs/steady-selection')

const widthOf = text => [...text].length * 10

test('caret positions snap to the nearest character boundary', () => {
  assert.equal(caretIndexAt(-5, 'abcd', widthOf), 0)
  assert.equal(caretIndexAt(4, 'abcd', widthOf), 0)
  assert.equal(caretIndexAt(6, 'abcd', widthOf), 1)
  assert.equal(caretIndexAt(24, 'abcd', widthOf), 2)
  assert.equal(caretIndexAt(500, 'abcd', widthOf), 4)
  assert.equal(caretIndexAt(16, 'a😀b', widthOf), 3)
  assert.equal(caretIndexAt(0, '', widthOf), 0)
})

test('dragging past an edge scrolls slowly and proportionally with a cap', () => {
  assert.equal(scrollStep(1), 0.5)
  assert.ok(scrollStep(40) > scrollStep(10))
  assert.equal(scrollStep(10000), 10)
})

function setup(value = 'x'.repeat(100)) {
  const listeners = {}
  const documentListeners = {}
  const windowListeners = {}
  const frames = []
  const field = {
    value, scrollLeft: 0, scrollWidth: 1000, clientWidth: 200, selectionStart: 0, selectionEnd: 0, disabled: false, readOnly: false,
    addEventListener(name, callback) { listeners[name] = callback },
    getBoundingClientRect: () => ({ left: 100, right: 300 }),
    focus() { doc.activeElement = field },
    setSelectionRange(start, end, direction) { Object.assign(field, { selectionStart: start, selectionEnd: end, direction }) }
  }
  const doc = {
    activeElement: null,
    createElement: () => ({ getContext: () => ({ measureText: text => ({ width: widthOf(text) }) }) }),
    addEventListener(name, callback) { documentListeners[name] = callback },
    removeEventListener(name) { delete documentListeners[name] }
  }
  const root = {
    getComputedStyle: () => ({ fontStyle: 'normal', fontWeight: '400', fontSize: '16px', fontFamily: 'sans-serif',
      borderLeftWidth: '1px', borderRightWidth: '1px', paddingLeft: '10px', paddingRight: '10px' }),
    requestAnimationFrame: callback => frames.push(callback),
    cancelAnimationFrame() { frames.length = 0 },
    addEventListener(name, callback) { windowListeners[name] = callback },
    removeEventListener(name) { delete windowListeners[name] }
  }
  const originalRoot = globalThis
  const saved = { getComputedStyle: originalRoot.getComputedStyle, requestAnimationFrame: originalRoot.requestAnimationFrame,
    cancelAnimationFrame: originalRoot.cancelAnimationFrame, addEventListener: originalRoot.addEventListener,
    removeEventListener: originalRoot.removeEventListener }
  Object.assign(originalRoot, root)
  attach(field, doc)
  return { field, doc, listeners, documentListeners, frames, restore: () => Object.assign(originalRoot, saved) }
}

test('a drag keeps the anchor, selects within the field and scrolls only a little per frame', t => {
  const { field, listeners, documentListeners, frames, restore } = setup()
  t.after(restore)
  let prevented = false
  // Content starts at x = 111; each character is 10px wide, so x = 151 is character 4.
  listeners.mousedown({ button: 0, detail: 1, clientX: 151, preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  assert.deepEqual([field.selectionStart, field.selectionEnd], [4, 4])
  documentListeners.mousemove({ buttons: 1, clientX: 201 })
  assert.deepEqual([field.selectionStart, field.selectionEnd], [4, 9])
  // Far outside the right edge: the field scrolls by at most the capped step each frame.
  documentListeners.mousemove({ buttons: 1, clientX: 900 })
  assert.equal(field.selectionEnd, 18)
  const before = field.scrollLeft
  frames.shift()()
  assert.ok(field.scrollLeft > before && field.scrollLeft - before <= 10)
  for (let frame = 0; frame < 9; frame++) frames.shift()()
  assert.equal(field.scrollLeft, 100)
  assert.ok(field.selectionEnd > 18)
  // Left of the anchor selects backwards, and scrolling never goes below zero.
  documentListeners.mousemove({ buttons: 1, clientX: -500 })
  for (let frame = 0; frame < 20; frame++) frames.shift()()
  assert.equal(field.scrollLeft, 0)
  assert.equal(field.selectionStart, 0)
  assert.equal(field.selectionEnd, 4)
  assert.equal(field.direction, 'backward')
  documentListeners.mouseup()
  assert.equal(documentListeners.mousemove, undefined)
  assert.equal(frames.length, 0)
})

test('modified, repeated and in-selection presses keep the browser behaviour', t => {
  const { field, doc, listeners, restore } = setup()
  t.after(restore)
  const handled = event => {
    let prevented = false
    listeners.mousedown({ button: 0, detail: 1, clientX: 151, preventDefault() { prevented = true }, ...event })
    return prevented
  }
  for (const event of [{ button: 2 }, { detail: 2 }, { shiftKey: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
    assert.equal(handled(event), false)
  }
  doc.activeElement = field
  field.setSelectionRange(2, 8)
  assert.equal(handled({}), false)
  field.setSelectionRange(10, 12)
  assert.equal(handled({}), true)
  field.disabled = true
  assert.equal(handled({}), false)
})

test('releasing the button outside the window ends the drag', t => {
  const { listeners, documentListeners, frames, restore } = setup()
  t.after(restore)
  listeners.mousedown({ button: 0, detail: 1, clientX: 151, preventDefault() {} })
  documentListeners.mousemove({ buttons: 0, clientX: 900 })
  assert.equal(documentListeners.mousemove, undefined)
  assert.equal(frames.length, 0)
})
