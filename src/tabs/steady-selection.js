(function (root) {
  const maxStep = 10

  // Pixels to scroll per frame; the browser's own drag autoscroll is far too fast for single-line fields.
  function scrollStep(distance) {
    return Math.min(maxStep, Math.max(0.5, distance / 12))
  }

  function caretIndexAt(x, text, widthOf) {
    let offset = 0
    let previous = 0
    for (const character of text) {
      offset += character.length
      const width = widthOf(text.slice(0, offset))
      if (x < (previous + width) / 2) return offset - character.length
      previous = width
    }
    return text.length
  }

  function attach(field, doc = root.document) {
    let context
    const style = () => root.getComputedStyle(field)
    function widthOf(text) {
      context ??= doc.createElement('canvas').getContext('2d')
      const { fontStyle, fontWeight, fontSize, fontFamily } = style()
      context.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
      return context.measureText(text).width
    }
    function content() {
      const box = field.getBoundingClientRect()
      const computed = style()
      return {
        left: box.left + parseFloat(computed.borderLeftWidth) + parseFloat(computed.paddingLeft),
        right: box.right - parseFloat(computed.borderRightWidth) - parseFloat(computed.paddingRight)
      }
    }

    field.addEventListener('mousedown', event => {
      if (event.button !== 0 || event.detail !== 1 || event.shiftKey || event.altKey || event.ctrlKey ||
          event.metaKey || field.disabled || field.readOnly) return
      let scroll = field.scrollLeft
      const anchor = caretIndexAt(event.clientX - content().left + scroll, field.value, widthOf)
      // Pressing inside the current selection may start dragging that text, which the browser handles.
      if (doc.activeElement === field && field.selectionStart < anchor && anchor < field.selectionEnd) return
      event.preventDefault()
      field.focus()
      field.setSelectionRange(anchor, anchor)
      field.scrollLeft = scroll
      let pointerX = event.clientX
      let frame = 0

      function select() {
        const { left, right } = content()
        const inside = Math.min(Math.max(pointerX, left), right)
        const head = caretIndexAt(inside - left + scroll, field.value, widthOf)
        field.setSelectionRange(Math.min(anchor, head), Math.max(anchor, head), head < anchor ? 'backward' : 'forward')
        field.scrollLeft = scroll
      }
      function tick() {
        const { left, right } = content()
        const beyond = pointerX < left ? pointerX - left : pointerX > right ? pointerX - right : 0
        if (beyond) {
          const furthest = field.scrollWidth - field.clientWidth
          scroll = Math.min(furthest, Math.max(0, scroll + Math.sign(beyond) * scrollStep(Math.abs(beyond))))
          select()
        }
        frame = root.requestAnimationFrame(tick)
      }
      function move(moveEvent) {
        if (!moveEvent.buttons) return stop()
        pointerX = moveEvent.clientX
        select()
      }
      function stop() {
        root.cancelAnimationFrame(frame)
        doc.removeEventListener('mousemove', move)
        doc.removeEventListener('mouseup', stop)
        root.removeEventListener('blur', stop)
      }
      doc.addEventListener('mousemove', move)
      doc.addEventListener('mouseup', stop)
      root.addEventListener('blur', stop)
      frame = root.requestAnimationFrame(tick)
    })
  }

  const api = { attach, caretIndexAt, scrollStep }
  if (typeof module !== 'undefined') module.exports = api
  else root.steadySelection = attach
})(typeof window !== 'undefined' ? window : globalThis)
