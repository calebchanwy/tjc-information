(function (root) {
  function createSlideDragPreview({ cards, idFor, scrollHost, reducedMotion, trailingCard }) {
    let bounds = new Map()
    let scroll = 0
    const animations = new Map()
    function cancelAnimations() {
      for (const animation of animations.values()) animation.cancel()
      animations.clear()
    }
    function measure() {
      scroll = scrollHost().scrollTop
      bounds = new Map(cards().map(card => [idFor(card), card.getBoundingClientRect()]))
      return bounds
    }
    function target(event) {
      const offset = scroll - scrollHost().scrollTop
      for (const [id, rect] of bounds) {
        if (event.clientX >= rect.left && event.clientX <= rect.right &&
            event.clientY >= rect.top + offset && event.clientY <= rect.bottom + offset) {
          return { id, rect, offset }
        }
      }
      return null
    }
    function move(order, dragged, event, presentation) {
      const hit = target(event)
      if (!hit || hit.id === dragged) return order
      const source = bounds.get(dragged)
      if (!source) return order
      const { rect, offset } = hit
      const sameRow = Math.abs(source.top - rect.top) < Math.min(source.height, rect.height) / 2
      const coordinate = sameRow ? event.clientX : event.clientY
      const midpoint = sameRow ? rect.left + rect.width / 2 : rect.top + offset + rect.height / 2
      const forward = order.indexOf(dragged) < order.indexOf(hit.id)
      if (forward ? coordinate < midpoint : coordinate > midpoint) return order
      return presentation.reorderOutputSlide(order, dragged, hit.id, forward)
    }
    function preview(order, dragged) {
      const items = cards()
      const previous = reducedMotion() ? null : new Map(items.map(card => [card, card.getBoundingClientRect()]))
      cancelAnimations()
      const byId = new Map(items.map(card => [idFor(card), card]))
      // CSS ordering keeps the dragged node attached; DOM moves cancel native dragging.
      for (const [index, id] of order.entries()) {
        const card = byId.get(id)
        if (card) card.style.order = index
      }
      const trailing = trailingCard?.()
      if (trailing) trailing.style.order = order.length
      const final = measure()
      if (previous) for (const card of items) {
        if (idFor(card) === dragged) continue
        const before = previous.get(card)
        const after = final.get(idFor(card))
        const x = before.left - after.left
        const y = before.top - after.top
        if (!x && !y) continue
        const animation = card.animate(
          [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }],
          { duration: 180, easing: 'ease-out' }
        )
        animations.set(card, animation)
        animation.onfinish = () => {
          if (animations.get(card) === animation) animations.delete(card)
        }
      }
    }
    function clear() {
      cancelAnimations()
      bounds.clear()
      for (const card of cards()) card.style.removeProperty('order')
      trailingCard?.()?.style.removeProperty('order')
    }
    return { measure, target, move, preview, clear, cancelAnimations }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createSlideDragPreview }
  else root.createSlideDragPreview = createSlideDragPreview
})(typeof window !== 'undefined' ? window : globalThis)
