const test = require('node:test')
const assert = require('node:assert/strict')
const { createSlideDragPreview } = require('../src/tabs/slide-drag-preview')
const presentation = require('../src/presentation')

test('shared drag hit testing uses midpoint, final bounds and scroll offset', () => {
  const host = { scrollTop: 10 }
  const cards = ['a', 'b', 'c'].map((id, index) => ({
    id, style: { removeProperty(name) { delete this[name] } },
    getBoundingClientRect: () => ({
      left: index * 100, right: (index + 1) * 100, top: 100, bottom: 150, width: 100, height: 50
    }),
    animate() { throw new Error('Reduced motion must not animate') }
  }))
  const preview = createSlideDragPreview({
    cards: () => cards, idFor: card => card.id, scrollHost: () => host, reducedMotion: () => true
  })
  preview.measure()
  const order = ['a', 'b', 'c']
  assert.equal(preview.move(order, 'a', { clientX: 140, clientY: 120 }, presentation), order)
  const moved = preview.move(order, 'a', { clientX: 160, clientY: 120 }, presentation)
  assert.deepEqual(moved, ['b', 'a', 'c'])
  preview.preview(moved, 'a')
  assert.equal(cards[0].style.order, 1)
  host.scrollTop = 40
  assert.equal(preview.target({ clientX: 160, clientY: 80 }).id, 'b')
  assert.equal(preview.target({ clientX: 400, clientY: 80 }), null)
  preview.clear()
  assert.equal(cards[0].style.order, undefined)
  assert.equal(preview.target({ clientX: 160, clientY: 80 }), null)
})

test('shared drag uses vertical midpoints between rows', () => {
  const cards = ['a', 'b'].map((id, index) => ({
    id, getBoundingClientRect: () => ({
      left: 0, right: 100, top: index * 100, bottom: index * 100 + 50, width: 100, height: 50
    })
  }))
  const preview = createSlideDragPreview({
    cards: () => cards, idFor: card => card.id, scrollHost: () => ({ scrollTop: 0 }), reducedMotion: () => true
  })
  preview.measure()
  const order = ['a', 'b']
  assert.equal(preview.move(order, 'a', { clientX: 80, clientY: 110 }, presentation), order)
  assert.deepEqual(preview.move(order, 'a', { clientX: 20, clientY: 130 }, presentation), ['b', 'a'])
})
