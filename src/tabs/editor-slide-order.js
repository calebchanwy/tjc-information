(function (root) {
  const createSlideDragPreview = typeof module !== 'undefined' && module.exports
    ? require('./slide-drag-preview').createSlideDragPreview : root.createSlideDragPreview
  function createEditorSlideOrder({ document, presentation, i18n, getOrder, setOrder, arrange, save, labelFor, setExpanded }) {
    const get = id => document.getElementById(id)
    const picker = get('slideType')
    let pending = null
    let applying = false
    let dragged = null
    let wasExpanded = false
    let beforeDrag = null
    let accepted = false
    const cards = () => [...picker.querySelectorAll('.slide-picker-card')]
    const idFor = card => card.querySelector('input').value
    const dragPreview = createSlideDragPreview({
      cards, idFor,
      scrollHost: () => picker.closest('.editor-scroll'),
      reducedMotion: () => root.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true
    })
    function visibleIds() {
      const visible = new Set(cards().map(idFor))
      return pending.filter(id => visible.has(id))
    }
    function announce(id) {
      const visible = visibleIds()
      i18n.setText(get('editor-reorder-position'), 'output.position', {
        label: labelFor(id), position: visible.indexOf(id) + 1, total: visible.length
      })
    }
    function refresh() {
      if (pending) pending = presentation.normalizeOutputOrder(pending, getOrder())
      const active = pending !== null
      picker.classList.toggle('editor-reordering', active)
      get('editor-reorder').hidden = active
      get('editor-reorder').setAttribute('aria-pressed', String(active))
      get('editor-reorder-actions').hidden = !active
      get('editor-reorder-apply').disabled = applying
      get('editor-reorder-cancel').disabled = applying
      get('slide-type-toggle').disabled = active
      get('add-slide').disabled = active
      for (const card of cards()) {
        card.draggable = active && !applying
        const radio = card.querySelector('input')
        radio.tabIndex = active ? -1 : 0
        if (active) {
          card.tabIndex = 0
          card.setAttribute('role', 'button')
          card.setAttribute('aria-label', i18n.t('output.reorderSlide', { label: labelFor(idFor(card)) }))
          card.setAttribute('aria-describedby', 'editor-reorder-help')
        } else {
          for (const attribute of ['tabindex', 'role', 'aria-label', 'aria-describedby']) card.removeAttribute(attribute)
        }
        const remove = card.querySelector('.slide-delete')
        if (remove) remove.disabled = active
      }
    }
    function finish() {
      pending = null
      dragged = null
      beforeDrag = null
      dragPreview.clear()
      refresh()
      arrange(getOrder())
      setExpanded(wasExpanded)
      get('editor-reorder').focus()
    }
    get('editor-reorder').addEventListener('click', () => {
      pending = [...getOrder()]
      wasExpanded = get('slide-type-toggle').getAttribute('aria-expanded') === 'true'
      setExpanded(true)
      i18n.setText(get('editor-reorder-status'), '')
      i18n.setText(get('editor-reorder-position'), '')
      refresh()
      arrange(pending)
      get('editor-reorder-apply').focus()
    })
    get('editor-reorder-cancel').addEventListener('click', finish)
    get('editor-reorder-apply').addEventListener('click', async () => {
      if (!pending || applying) return
      const previous = getOrder()
      setOrder([...pending])
      applying = true
      refresh()
      const saved = await save()
      applying = false
      if (saved) finish()
      else {
        setOrder(previous)
        refresh()
        i18n.setText(get('editor-reorder-status'), 'storage.saveFailed')
        get('editor-reorder-apply').focus()
      }
    })
    picker.addEventListener('click', event => {
      const card = event.target.closest('.slide-picker-card')
      if (!pending || !card) return
      event.preventDefault()
      event.stopPropagation()
      card.focus()
    }, true)
    picker.addEventListener('keydown', event => {
      const card = event.target.closest('.slide-picker-card')
      if (!pending || !card) return
      if ([' ', 'Enter'].includes(event.key)) {
        event.preventDefault()
        return
      }
      const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1
        : ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 0
      if (!direction) return
      event.preventDefault()
      event.stopPropagation()
      if (applying) return
      const id = idFor(card)
      pending = presentation.moveOutputSlide(pending, visibleIds(), id, direction)
      arrange(pending)
      card.focus()
      announce(id)
    })
    picker.addEventListener('dragstart', event => {
      const card = event.target.closest('.slide-picker-card')
      if (!pending || applying || !card) return event.preventDefault()
      dragged = idFor(card)
      beforeDrag = [...pending]
      accepted = false
      dragPreview.cancelAnimations()
      dragPreview.measure()
      card.classList.add('editor-dragging')
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', dragged)
      }
    })
    picker.addEventListener('dragover', event => {
      if (!pending || applying || !dragged ||
          (!dragPreview.target(event) && !event.target.closest('.slide-picker-grid'))) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      const next = dragPreview.move(pending, dragged, event, presentation)
      if (next === pending) return
      pending = next
      dragPreview.preview(pending, dragged)
    })
    picker.addEventListener('drop', event => {
      if (!pending || applying || !dragged ||
          (!dragPreview.target(event) && !event.target.closest('.slide-picker-grid'))) return
      event.preventDefault()
      accepted = true
    })
    picker.addEventListener('dragend', () => {
      if (pending && !accepted && beforeDrag) pending = beforeDrag
      const moved = dragged
      for (const card of cards()) card.classList.remove('editor-dragging')
      dragged = null
      beforeDrag = null
      dragPreview.clear()
      arrange(pending ?? getOrder())
      if (pending && accepted && moved) {
        cards().find(card => idFor(card) === moved)?.focus()
        announce(moved)
      }
      accepted = false
    })
    return { refresh, order: () => pending ?? getOrder() }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createEditorSlideOrder }
  else root.createEditorSlideOrder = createEditorSlideOrder
})(typeof window !== 'undefined' ? window : globalThis)
