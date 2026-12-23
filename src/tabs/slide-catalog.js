(function (root) {
  function createSlideCatalog({ presentation, drafts, saved, t }) {
    const fieldsBySlide = new Map(presentation.slides.map(({ id, fields }) => [id, fields]))
    const customFields = ['customTitle', 'layout', 'bodyEn', 'bodyZh']
    for (const id of Object.keys(saved?.drafts ?? {})) {
      if (presentation.isCustomSlide(id)) fieldsBySlide.set(id, customFields)
    }
    const hiddenSlides = new Set()
    if (Array.isArray(saved?.hiddenSlides)) {
      for (const id of presentation.optionalSlides) if (saved.hiddenSlides.includes(id)) hiddenSlides.add(id)
    }
    const ids = [...fieldsBySlide.keys()]
    function labelFor(id) {
      if (id === 'blank') return t('slides.blank')
      if (!fieldsBySlide.has(id)) return undefined
      if (!presentation.isCustomSlide(id)) return t(`slides.${id}`)
      return drafts[id]?.customTitle?.trim() || t('slides.custom', { number: id.slice(7) })
    }
    function canStyle(id) {
      return fieldsBySlide.has(id) && !hiddenSlides.has(id) && presentation.styleFieldsFor(id).length > 0
    }
    const catalog = {
      fieldsBySlide, hiddenSlides, labelFor, canStyle,
      outputOrder: presentation.normalizeOutputOrder(saved?.outputOrder, ids),
      editorOrder: presentation.normalizeOutputOrder(saved?.editorOrder, [...ids.filter(id => id !== 'welcome'), 'welcome']),
      styleTarget(previous, selected) {
        return [previous, selected].find(canStyle) ?? 'bible'
      },
      addCustom() {
        let number = 1
        while (fieldsBySlide.has(`custom-${number}`)) number++
        const id = `custom-${number}`
        fieldsBySlide.set(id, customFields)
        catalog.outputOrder.push(id)
        catalog.editorOrder.push(id)
        return id
      },
      removeCustom(id) {
        fieldsBySlide.delete(id)
        catalog.outputOrder = catalog.outputOrder.filter(item => item !== id)
        catalog.editorOrder = catalog.editorOrder.filter(item => item !== id)
      },
      snapshot(nextDrafts) {
        // Hidden slides retain their positions, but an unsaved custom slide cannot be restored.
        const savedIds = [...fieldsBySlide.keys()].filter(id => !presentation.isCustomSlide(id) || Object.hasOwn(nextDrafts, id))
        return {
          hiddenSlides: [...hiddenSlides],
          outputOrder: presentation.normalizeOutputOrder(catalog.outputOrder, savedIds),
          editorOrder: presentation.normalizeOutputOrder(catalog.editorOrder, savedIds)
        }
      },
      describeOutput(liveType) {
        const slides = []
        let liveLabel
        for (const id of catalog.outputOrder) {
          if (hiddenSlides.has(id)) continue
          const label = labelFor(id)
          if (label) slides.push({ id, label })
          if (id === liveType) liveLabel = label
        }
        if (liveType && !liveLabel) liveLabel = labelFor(liveType)
        return { slides, liveLabel }
      }
    }
    return catalog
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createSlideCatalog }
  else root.createSlideCatalog = createSlideCatalog
})(typeof window !== 'undefined' ? window : globalThis)
