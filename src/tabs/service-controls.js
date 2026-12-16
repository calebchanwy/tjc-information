window.initServiceControls = function () {
  const presentation = window.Presentation
  const get = id => document.getElementById(id)
  const definitions = {
    englishTitle: ['English title', 'text', 'e.g. Sabbath Service'],
    chineseTitle: ['Chinese title', 'text', 'e.g. 安息日聚會'],
    englishBook: ['English Bible book', 'text', 'e.g. John'],
    chineseBook: ['Chinese Bible book', 'text', 'e.g. 約翰福音'],
    chapter: ['Chapter', 'text', 'e.g. 3'],
    verse: ['Verse / range', 'text', 'e.g. 16–18'],
    hymnNumbers: ['Hymn numbers', 'text', 'e.g. 184, 93'],
    customTitle: ['Slide title', 'text'],
    layout: ['Content layout', 'select'],
    bodyEn: ['English text', 'textarea', 'One item per line'],
    bodyZh: ['Chinese text', 'textarea', 'One corresponding item per line'],
    bread: ['Bread · reading / instructions', 'textarea', 'e.g. 1 Corinthians 11:23–24'],
    cup: ['Cup · reading / instructions', 'textarea', 'e.g. 1 Corinthians 11:25–26'],
    welcomeEn: ['English welcome', 'textarea'],
    welcomeZh: ['Chinese welcome', 'textarea'],
    clock24: ['24-hour clock', 'checkbox'],
    textSize: ['Body text size (70–120%)', 'number']
  }
  const titleKeys = ['englishTitle', 'chineseTitle']
  const bibleBookKeys = ['englishBook', 'chineseBook']
  const bibleReferenceKeys = [...bibleBookKeys, 'chapter', 'verse']
  const liveSharedKeys = [...titleKeys, 'service']
  const sharedKeys = [...titleKeys, 'service', 'showReminder']
  const textAppearanceFields = [
    ['Font', 'Font', 'select'], ['Size', 'Size (50–200%)', 'number'], ['Color', 'Colour', 'color'],
    ['Align', 'Alignment', 'select'], ['Bold', 'Bold', 'select'], ['Italic', 'Italic', 'select'],
    ['Underline', 'Underline', 'select'], ['LineSpacing', 'Line spacing', 'select'],
    ['LetterSpacing', 'Letter spacing (px)', 'number']
  ]
  const communionAppearanceFields = textAppearanceFields
  const appearanceIcons = {
    Font: ['M4 6V4h16v2M12 4v16m-4 0h8'],
    Size: ['M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4', 'M8 16l4-8 4 8m-7-2h6'],
    Color: ['M12 3c2 4 6 7 6 11a6 6 0 0 1-12 0c0-4 4-7 6-11z']
  }
  function addFontOptions(select, includeDefault = false) {
    if (includeDefault) select.add(new Option('Slide default', ''))
    for (const font of presentation.fontFamilies) select.add(new Option(font, font))
  }
  const storageKey = 'tjc-presentation-drafts-v1'
  const drafts = {}
  let savedDrafts = {}
  const slides = [...presentation.slides]
  const hiddenSlides = new Set()
  function customSlide(id) {
    return { id, label: `Custom slide ${id.slice(7)}`, fields: ['customTitle', 'layout', 'bodyEn', 'bodyZh'] }
  }
  function labelFor(id) {
    if (id === 'blank') return 'Blank screen'
    const slide = slides.find(item => item.id === id)
    return (presentation.isCustomSlide(id) && drafts[id]?.customTitle?.trim()) || slide?.label
  }
  const initialDefaults = presentation.defaults()
  let shared = Object.fromEntries(sharedKeys.map(key => [key, initialDefaults[key]]))
  let savedShared = shared
  let currentType = 'hymns'
  let storageError = ''
  const settings = {
    autofill: true, enter: false, maxHymns: 2, maxHymnal: 3, maxCommunion: 3, serviceSchedule: [], scheduleEnabled: true
  }
  let savedSettings = { ...settings }
  const hymnLimits = { hymns: 'maxHymns', hymnal: 'maxHymnal', communion: 'maxCommunion' }
  const liveUpdatingSlides = ['hymns', 'hymnal']
  const savesAutomatically = type => liveUpdatingSlides.includes(type)
  let draftSaveFailed = false
  let pendingType = null
  let queuedOutput = null
  let queuedLiveUpdate = null
  let steppingGoogleSlides = false
  let readingGoogleSlidesPreview = false
  let previewTimer
  let previewRetryAt = 0
  let previewNextFrameAt = 0
  let previewBurstUntil = 0
  let revision = 0
  let projectorShape = '16/9'
  const validatedSlides = new Map()
  let liveSlide = null
  let liveType = null

  function slideError(message = '') {
    const error = get('slide-status-error')
    error.textContent = message
    error.hidden = !message
  }
  function refreshDraftSaveStatus() {
    if (get('slide-update-actions').hidden) return
    const indicator = get('slide-status')
    const stored = savedDrafts[currentType]
    const current = presentation.normalize(slideDraft(currentType))
    const baseline = { ...(stored || presentation.defaults(currentType)), ...savedShared }
    if (hymnLimits[currentType]) baseline.maxHymns = savedSettings[hymnLimits[currentType]]
    if (currentType === 'welcome') {
      baseline.serviceSchedule = savedSettings.serviceSchedule
      baseline.scheduleEnabled = savedSettings.scheduleEnabled
    }
    const unchanged = (stored || !presentation.isCustomSlide(currentType)) &&
      Object.entries(presentation.normalize(baseline)).every(([key, value]) =>
        key === 'serviceSchedule' ? JSON.stringify(current[key]) === JSON.stringify(value) : current[key] === value)
    const state = unchanged ? 'saved' : 'unsaved'
    indicator.title = state === 'saved' ? (stored ? 'Saved on this device' : 'No unsaved changes')
      : draftSaveFailed ? storageError : 'Use Update slide to save on this device'
    if (indicator.dataset.state === state) return
    indicator.dataset.state = state
    indicator.querySelector('.slide-sync-label').textContent = state === 'saved' ? 'Saved' : 'Not saved'
  }
  function outputStatus(message, isError = false) {
    get('output-status').textContent = message
    get('output-status').classList.toggle('error', isError)
  }
  function markLive(data, selectedType = data?.selectedType ?? data?.type) {
    liveSlide = data ? presentation.normalize(data) : null
    // An empty Bible or hymns slide projects the Service title but stays selected as sent.
    liveType = selectedType ?? liveSlide?.type ?? null
    outputStatus('')
    get('google-slides-status').textContent = ''
    const image = get('google-slides-preview')
    image.hidden = true
    image.removeAttribute('src')
    previewRetryAt = 0
    previewNextFrameAt = 0
    previewBurstUntil = Date.now() + 500
    googleSlidesPreviewStatus(googleSlidesDeck(liveSlide) ? 'Waiting for the live projector preview…' : '')
    updateGoogleSlidesPanel()
    paintLive()
    scheduleGoogleSlidesPreview()
    if (liveType === 'welcome' && (liveSlide.scheduleEnabled !== settings.scheduleEnabled ||
        JSON.stringify(liveSlide.serviceSchedule) !== JSON.stringify(settings.serviceSchedule))) {
      updateLiveDraft({ ...liveSlide, serviceSchedule: settings.serviceSchedule, scheduleEnabled: settings.scheduleEnabled })
    }
  }
  function paintLive() {
    const label = labelFor(liveType) || liveSlide?.customTitle?.trim() || 'Custom slide'
    get('live-summary').textContent = !liveSlide ? 'Projector is closed' : liveType === 'blank' ? 'Projector is blank' : `Live: ${label}`
    get('output-slides').querySelectorAll('button').forEach(button => {
      const active = button.dataset.slide === liveType
      if (button.getAttribute('aria-pressed') === String(active)) return
      button.setAttribute('aria-pressed', String(active))
      button.querySelector('.output-slide-state').textContent = active ? 'LIVE' : 'Show slide'
    })
  }
  function googleSlidesDeck(slide) {
    return slide?.embedWebsite ? presentation.googleSlidesEmbedURL(slide.websiteUrl) : null
  }
  function googleSlidesPreviewStatus(message) {
    const notice = get('google-slides-preview-status')
    if (notice.textContent !== message) notice.textContent = message
    notice.hidden = !message
  }
  function canPreviewGoogleSlides() {
    const panel = get('google-slides-controls')
    return !document.hidden && !panel.hidden && !panel.closest('[data-tab-panel]').classList.contains('hidden')
  }
  function scheduleGoogleSlidesPreview() {
    clearTimeout(previewTimer)
    if (readingGoogleSlidesPreview || !canPreviewGoogleSlides()) return
    if (!window.electronAPI?.getGoogleSlidesPreview) {
      googleSlidesPreviewStatus('Open or restart the desktop app to view the live projector preview.')
      return
    }
    previewTimer = setTimeout(refreshGoogleSlidesPreview, Math.max(0, previewNextFrameAt - Date.now(), previewRetryAt - Date.now()))
  }
  async function refreshGoogleSlidesPreview() {
    if (!canPreviewGoogleSlides()) return
    const slide = liveSlide
    readingGoogleSlidesPreview = true
    const now = Date.now()
    previewNextFrameAt = now + (now < previewBurstUntil ? 100 : 1000)
    try {
      const result = await window.electronAPI.getGoogleSlidesPreview()
      if (slide !== liveSlide) return
      if (!result?.ok || !result.image) throw new Error(result?.error || 'No projector image was returned.')
      const image = get('google-slides-preview')
      if (image.getAttribute('src') !== result.image) image.src = result.image
      image.hidden = false
      googleSlidesPreviewStatus('')
    } catch (error) {
      if (slide !== liveSlide) return
      get('google-slides-preview').hidden = true
      googleSlidesPreviewStatus(`Live preview unavailable: ${error.message}`)
      previewRetryAt = Date.now() + 5000
    } finally {
      readingGoogleSlidesPreview = false
      scheduleGoogleSlidesPreview()
    }
  }
  function updateGoogleSlidesPanel() {
    const liveDeck = googleSlidesDeck(liveSlide)
    get('google-slides-controls').hidden = !liveDeck
    if (liveDeck) {
      get('google-slides-help').textContent = `Controls the Google Slides deck currently on the projector (${labelFor(liveSlide.type)}).`
    }
    updateGoogleSlidesButtons()
  }
  function updateGoogleSlidesButtons() {
    const disabled = Boolean(pendingType) || steppingGoogleSlides || !googleSlidesDeck(liveSlide)
    for (const direction of ['previous', 'next']) {
      get(`google-slides-${direction}`).disabled = disabled
    }
  }
  for (const direction of ['previous', 'next']) {
    get(`google-slides-${direction}`).addEventListener('click', async () => {
      if (pendingType || steppingGoogleSlides || !googleSlidesDeck(liveSlide)) return
      const notice = get('google-slides-status')
      if (!window.electronAPI?.stepGoogleSlides) {
        notice.textContent = 'Open this application in Electron to control the live Google Slides deck.'
        return
      }
      steppingGoogleSlides = true
      updateGoogleSlidesButtons()
      notice.textContent = ''
      try {
        const result = await window.electronAPI.stepGoogleSlides(direction)
        if (!result?.ok) throw new Error(result?.error || 'The projector did not accept the command.')
        // Give the projector a paint before sampling the new slide.
        const now = Date.now()
        previewRetryAt = 0
        previewNextFrameAt = now + 60
        previewBurstUntil = now + 500
        scheduleGoogleSlidesPreview()
      } catch (error) {
        notice.textContent = `Unable to navigate Google Slides: ${error.message}`
      } finally {
        steppingGoogleSlides = false
        updateGoogleSlidesButtons()
      }
    })
  }
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
    if (saved) {
      if (!saved.drafts || typeof saved.drafts !== 'object' || Array.isArray(saved.drafts)) throw new Error('Invalid saved slide drafts')
      slides.push(...Object.keys(saved.drafts).filter(presentation.isCustomSlide).map(customSlide))
      for (const slide of slides) {
        if (saved.drafts[slide.id]) {
          const draft = { ...saved.drafts[slide.id], type: slide.id }
          drafts[slide.id] = presentation.normalize(presentation.migrateLabelColors(draft, saved.labelColorVersion))
        }
      }
      if (Array.isArray(saved.hiddenSlides)) {
        for (const id of presentation.optionalSlides) if (saved.hiddenSlides.includes(id)) hiddenSlides.add(id)
      }
      for (const key of Object.keys(shared)) {
        if (typeof saved.shared?.[key] === typeof shared[key]) shared[key] = saved.shared[key]
      }
      const savedType = slides.some(slide => slide.id === saved.currentType) ? saved.currentType : currentType
      for (const key of ['englishTitle', 'chineseTitle', 'service', 'showReminder']) {
        if (typeof saved.shared?.[key] !== typeof shared[key]) {
          const existing = saved.drafts[savedType] || saved.drafts.service || saved.drafts.bible
          if (typeof existing?.[key] === typeof shared[key]) shared[key] = existing[key]
        }
      }
      if (typeof saved.settings?.autofill === 'boolean') settings.autofill = saved.settings.autofill
      if (typeof saved.settings?.enter === 'boolean') settings.enter = saved.settings.enter
      for (const key of Object.values(hymnLimits)) {
        if (Number.isSafeInteger(saved.settings?.[key]) && saved.settings[key] >= 1) settings[key] = saved.settings[key]
      }
      if (saved.settings?.serviceSchedule !== undefined) {
        if (!presentation.validServiceSchedule(saved.settings.serviceSchedule)) throw new Error('Invalid saved service schedule')
        settings.serviceSchedule = saved.settings.serviceSchedule.map(entry => ({ ...entry }))
      }
      if (typeof saved.settings?.scheduleEnabled === 'boolean') settings.scheduleEnabled = saved.settings.scheduleEnabled
      if (typeof saved.settings?.clock24 === 'boolean') {
        drafts.welcome = presentation.normalize({
          ...(drafts.welcome || presentation.defaults('welcome')),
          type: 'welcome',
          clock24: saved.settings.clock24
        })
      }
      savedDrafts = { ...drafts }
      savedShared = { ...shared }
      savedSettings = { ...settings }
    }
  } catch (error) {
    console.error('Unable to restore presentation drafts', error)
    storageError = 'Saved drafts could not be restored. Current edits remain available for this session.'
  }
  if (currentType === 'service' || hiddenSlides.has(currentType)) currentType = 'bible'
  const slideIcons = {
    welcome: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'M12 7v5l3 2'],
    service: ['M3 5h18v13H3z', 'M8 9h8M8 13h5M12 18v3M8 21h8'],
    hymns: ['M9 18V5l11-2v13', 'M9 9l11-2', 'M9 18a3 3 0 1 1-3-3h3M20 16a3 3 0 1 1-3-3h3'],
    bible: ['M12 5v16', 'M12 5C9 3 5 3 2 4v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 1', 'M5 8h4M15 8h4'],
    hymnal: ['M5 3h14v18H5z', 'M5 17h14M9 12V7l6-1v5', 'M9 12a2 2 0 1 1-2-2h2M15 11a2 2 0 1 1-2-2h2'],
    requests: ['M20 12c0 5-8 9-8 9S4 17 4 12V7l8-4 8 4z', 'M8 12h8M12 8v8'],
    announcements: ['M3 10v4h4l11 5V5L7 10z', 'M7 14l2 7h3l-2-6M21 9v6'],
    communion: ['M9 3h6v5h5v6h-5v7H9v-7H4V8h5z'],
    prayer: [
      'M3 20.5l3.4-5.3L5.5 10a2.1 2.1 0 0 1 2-2.5 2.1 2.1 0 0 1 3-2.1 2.1 2.1 0 0 1 3.5-.3 2.3 2.3 0 0 1 3.3 1l1 2a5 5 0 0 1 .4 3.3l-.9 3.8 3.2 5.3',
      'M7.5 7.5l1 2M10.5 5.4 12 8.2M14 5.1l1.1 2.5',
      'M8 20.5l2-3.3-1.2-3.6a1.8 1.8 0 0 1 2.9-1.9l1.5 1.3 2.9-2.2M12.5 17l2 .5 1.7 3'
    ],
    devices: ['M6 3h12v18H6z', 'M10 6h4M10 18h4M2 2l20 20'],
    times: ['M3 5h18v16H3z', 'M7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 17h3'],
    blank: ['M3 5h18v13H3z', 'M8 21h8M12 18v3', 'M3 5l18 13']
  }
  function lineIcon(paths) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    icon.setAttribute('viewBox', '0 0 24 24')
    icon.setAttribute('fill', 'none')
    icon.setAttribute('stroke', 'currentColor')
    icon.setAttribute('stroke-width', '1.7')
    icon.setAttribute('stroke-linecap', 'round')
    icon.setAttribute('stroke-linejoin', 'round')
    icon.setAttribute('aria-hidden', 'true')
    icon.setAttribute('focusable', 'false')
    for (const d of paths) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('d', d)
      icon.appendChild(path)
    }
    return icon
  }
  function appendSlidePicker(slide) {
    const blank = slide.id === 'blank'
    if (!blank) get('style-slide').add(new Option(labelFor(slide.id), slide.id))
    const card = document.createElement('label')
    card.className = 'slide-picker-card'
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = 'slide-type'
    radio.value = slide.id
    radio.checked = slide.id === currentType
    const icon = lineIcon(slideIcons[slide.id] || slideIcons.service)
    const caption = document.createElement('span')
    caption.textContent = labelFor(slide.id)
    card.append(radio, icon, caption)
    if (presentation.isCustomSlide(slide.id)) {
      radio.setAttribute('aria-label', labelFor(slide.id))
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'slide-delete'
      remove.textContent = '×'
      remove.title = `Delete ${labelFor(slide.id)}`
      remove.setAttribute('aria-label', `Delete ${labelFor(slide.id)}`)
      remove.addEventListener('click', event => {
        event.preventDefault()
        event.stopPropagation()
        deleteCustomSlide(slide.id)
      })
      card.appendChild(remove)
    }
    if (!['service', 'blank'].includes(slide.id)) get('slide-type-first').appendChild(card)
    const show = document.createElement('button')
    show.type = 'button'
    show.className = 'slide-picker-card output-slide-card'
    if (blank) show.classList.add('output-slide-blank')
    show.dataset.slide = slide.id
    show.setAttribute('aria-label', `Show ${labelFor(slide.id)}`)
    show.setAttribute('aria-pressed', 'false')
    const state = document.createElement('span')
    state.className = 'output-slide-state'
    state.textContent = 'Show slide'
    show.append(icon.cloneNode(true), caption.cloneNode(true), state)
    if (!blank && slide.id !== 'welcome') {
      const prepare = () => requestIdleCallback(() => {
        if (!show.isConnected || !show.matches(':hover, :focus-visible')) return
        fitsProjector(presentation.slideForOutput(slideDraft(slide.id), drafts.service))
      })
      show.addEventListener('pointerenter', prepare)
      show.addEventListener('focus', prepare)
    }
    show.addEventListener('click', () => {
      if (blank) return broadcast({ type: 'blank' })
      broadcast(slideDraft(slide.id))
    })
    get('output-slides').appendChild(show)
  }
  function renderSlidePickers() {
    const styleType = get('style-slide').value
    for (const id of ['style-slide', 'output-slides', 'slide-type-first', 'slide-type-rest']) get(id).replaceChildren()
    const visible = slides.filter(slide => !hiddenSlides.has(slide.id))
    visible.forEach(appendSlidePicker)
    appendSlidePicker({ id: 'blank' })
    const welcome = get('slide-type-first').querySelector('input[value="welcome"]')
    if (welcome) get('slide-type-first').appendChild(welcome.closest('.slide-picker-card'))
    const add = document.createElement('button')
    add.type = 'button'
    add.id = 'add-slide'
    add.className = 'slide-add'
    add.textContent = '+'
    add.title = 'Add slide'
    add.setAttribute('aria-label', 'Add slide')
    add.addEventListener('click', addCustomSlide)
    get('slide-type-first').appendChild(add)
    splitEditorSlideRows()
    selectStyleSlide(styleType && !hiddenSlides.has(styleType) ? styleType : currentType)
    if (liveSlide) paintLive()
  }
  function updateCustomSlideLabel(id, label) {
    const radio = get('slideType').querySelector(`input[value="${id}"]`)
    const card = radio.closest('.slide-picker-card')
    radio.setAttribute('aria-label', label)
    card.querySelector('span').textContent = label
    const remove = card.querySelector('.slide-delete')
    remove.title = `Delete ${label}`
    remove.setAttribute('aria-label', remove.title)
    const output = get('output-slides').querySelector(`button[data-slide="${id}"]`)
    output.setAttribute('aria-label', `Show ${label}`)
    output.querySelector('span').textContent = label
    get('style-slide').querySelector(`option[value="${id}"]`).textContent = label
    get('editor-title').textContent = `Edit content: ${label}`
    if (liveType === id) paintLive()
  }
  function splitEditorSlideRows() {
    const first = get('slide-type-first')
    if (!first.clientWidth) return
    const rest = get('slide-type-rest')
    const limit = getComputedStyle(first).gridTemplateColumns.split(' ').length
    const focused = document.activeElement
    if (first.children.length > limit) {
      rest.prepend(...Array.from(first.children).slice(limit))
    }
    while (first.children.length < limit && rest.firstElementChild) first.append(rest.firstElementChild)
    const toggle = get('slide-type-toggle')
    toggle.hidden = !rest.children.length
    if (rest.contains(focused) && get('slide-type-more').inert) toggle.focus({ preventScroll: true })
    else if (get('slideType').contains(focused) && focused !== document.activeElement) focused.focus({ preventScroll: true })
  }
  const layoutThumbnails = {
    one: [[6, 13, 48, 3], [6, 18, 40, 3], [6, 25, 48, 3], [6, 30, 34, 3]],
    centered: [[6, 13, 48, 3], [10, 18, 40, 3], [6, 25, 48, 3], [13, 30, 34, 3]],
    two: [[6, 13, 22, 3], [6, 18, 18, 3], [6, 23, 22, 3], [32, 13, 22, 3], [32, 18, 18, 3], [32, 23, 22, 3]],
    'wide-left': [[6, 13, 30, 3], [6, 18, 26, 3], [6, 23, 30, 3], [40, 13, 14, 3], [40, 18, 11, 3], [40, 23, 14, 3]],
    'wide-right': [[6, 13, 14, 3], [6, 18, 11, 3], [6, 23, 14, 3], [24, 13, 30, 3], [24, 18, 26, 3], [24, 23, 30, 3]]
  }
  const layoutCaptions = { one: 'Stacked', centered: 'Centred', two: 'Equal', 'wide-left': 'Wide left', 'wide-right': 'Wide right' }
  function syncContentFields() {
    const layout = presentation.layouts.find(item => item.id === get('layout').value)
    const slide = slides.find(item => item.id === currentType)
    get('bodyZh').closest('[data-field]').hidden = !slide?.fields.includes('bodyZh') ||
      (presentation.isCustomSlide(currentType) && layout?.columns === 1)
  }
  function layoutThumbnail(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 60 36')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('focusable', 'false')
    const shapes = [['rect', { x: 0.5, y: 0.5, width: 59, height: 35, rx: 2, class: 'layout-frame' }],
      ['rect', { x: 18, y: 4, width: 24, height: 3, class: 'layout-title' }],
      ['rect', { x: 6, y: 9, width: 48, height: 0.75, class: 'layout-rule' }],
      ...layoutThumbnails[id].map(([x, y, width, height]) => ['rect', { x, y, width, height, rx: 1, class: 'layout-text' }])]
    for (const [tag, attributes] of shapes) {
      const shape = document.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value)
      svg.appendChild(shape)
    }
    return svg
  }
  for (const [key, [caption, kind, placeholder]] of Object.entries(definitions)) {
    if (kind === 'select') {
      const group = document.createElement('div')
      group.className = 'control-field'
      group.dataset.field = key
      group.setAttribute('role', 'radiogroup')
      group.setAttribute('aria-labelledby', `${key}-caption`)
      const text = document.createElement('span')
      text.id = `${key}-caption`
      text.textContent = caption
      const input = document.createElement('input')
      input.type = 'hidden'
      input.id = key
      const choices = document.createElement('div')
      choices.className = 'layout-choices'
      for (const layout of presentation.layouts) {
        const choice = document.createElement('label')
        choice.className = 'layout-choice'
        const radio = document.createElement('input')
        radio.type = 'radio'
        radio.name = `${key}-choice`
        radio.value = layout.id
        radio.setAttribute('aria-label', layout.label)
        choice.title = layout.label
        radio.addEventListener('change', () => {
          const draft = drafts[currentType]
          if (draft.styleBodyZhColor === presentation.defaultBodyZhColor(currentType, input.value)) {
            draft.styleBodyZhColor = presentation.defaultBodyZhColor(currentType, radio.value)
          }
          input.value = radio.value
          syncContentFields()
          update()
          if (get('style-slide').value === currentType && get('style-element').value === 'styleBodyZh') showTextFormatting()
        })
        const name = document.createElement('span')
        name.textContent = layoutCaptions[layout.id]
        name.setAttribute('aria-hidden', 'true')
        choice.append(radio, layoutThumbnail(layout.id), name)
        choices.appendChild(choice)
      }
      group.append(text, input, choices)
      get('slide-fields').appendChild(group)
      continue
    }
    const label = document.createElement('label')
    label.className = 'control-field'
    label.dataset.field = key
    label.htmlFor = key
    const text = document.createElement('span')
    text.textContent = caption
    label.appendChild(text)
    const input = document.createElement(kind === 'textarea' ? kind : 'input')
    input.id = key
    if (kind !== 'textarea') input.type = kind
    else input.rows = ['bodyEn', 'bodyZh'].includes(key) ? 7 : 3
    if (placeholder) input.placeholder = placeholder
    if (kind === 'text') input.maxLength = 200
    if (kind === 'textarea') input.maxLength = 3000
    if (key === 'textSize') {
      input.min = '70'
      input.max = '120'
      input.step = '5'
    }
    label.appendChild(input)
    if (kind === 'checkbox') {
      label.classList.add('checkbox-field')
      label.prepend(input)
    }
    if (bibleBookKeys.includes(key)) {
      label.style.position = 'relative'
      const suggestions = document.createElement('div')
      suggestions.id = `${key === 'englishBook' ? 'english' : 'chinese'}-book-suggestions`
      suggestions.className = 'book-suggestions absolute left-0 right-0 top-full z-20 mt-2 hidden max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg'
      suggestions.setAttribute('role', 'listbox')
      suggestions.setAttribute('aria-label', `${caption} suggestions`)
      label.appendChild(suggestions)
      input.autocomplete = 'off'
      input.setAttribute('role', 'combobox')
      input.setAttribute('aria-autocomplete', 'list')
      input.setAttribute('aria-controls', suggestions.id)
      input.setAttribute('aria-expanded', 'false')
    }
    if (sharedKeys.includes(key)) get('service-type-row').before(label)
    else get(key === 'textSize' ? 'draft-formatting' : 'slide-fields').appendChild(label)
    if (key === 'textSize') input.addEventListener('input', () => updateAppearance(get('style-slide').value, key, input))
    else if (!bibleReferenceKeys.includes(key)) input.addEventListener('input', update)
  }
  const serviceLabel = document.createElement('div')
  serviceLabel.className = 'control-field'
  serviceLabel.style.position = 'relative'
  const serviceCaption = document.createElement('label')
  serviceCaption.htmlFor = 'serviceType'
  serviceCaption.textContent = 'Service Type'
  serviceLabel.appendChild(serviceCaption)
  const serviceInput = document.createElement('input')
  serviceInput.id = 'serviceType'
  serviceInput.maxLength = 100
  serviceInput.placeholder = 'e.g. Sabbath Service'
  serviceInput.autocomplete = 'off'
  serviceInput.setAttribute('role', 'combobox')
  serviceInput.setAttribute('aria-autocomplete', 'list')
  serviceInput.setAttribute('aria-controls', 'service-type-options')
  serviceInput.setAttribute('aria-expanded', 'false')
  const options = document.createElement('div')
  options.id = 'service-type-options'
  options.className = 'service-type-suggestions'
  options.setAttribute('role', 'listbox')
  options.setAttribute('aria-label', 'Service type suggestions')
  options.hidden = true
  let activeOption = -1
  function closeServiceSuggestions() {
    options.hidden = true
    serviceInput.setAttribute('aria-expanded', 'false')
    serviceInput.removeAttribute('aria-activedescendant')
    activeOption = -1
  }
  function chooseServiceType(value) {
    serviceInput.value = value
    update()
    closeServiceSuggestions()
  }
  function showServiceSuggestions() {
    const query = serviceInput.value.trim().toLowerCase().replace(/\s+/g, ' ')
    options.replaceChildren()
    activeOption = -1
    serviceInput.removeAttribute('aria-activedescendant')
    const matches = window.ServiceTypes.labels.filter(label => label.toLowerCase().includes(query))
    matches.forEach((value, index) => {
      const option = document.createElement('div')
      option.id = `service-type-option-${index}`
      option.setAttribute('role', 'option')
      option.setAttribute('aria-selected', 'false')
      option.textContent = value
      option.addEventListener('mousedown', event => event.preventDefault())
      option.addEventListener('click', () => {
        chooseServiceType(value)
        serviceInput.focus()
        closeServiceSuggestions()
      })
      options.appendChild(option)
    })
    options.hidden = !matches.length
    serviceInput.setAttribute('aria-expanded', String(Boolean(matches.length)))
  }
  serviceLabel.appendChild(serviceInput)
  serviceLabel.appendChild(options)
  get('service-type-row').prepend(serviceLabel)
  get('autofill-books').checked = settings.autofill
  get('update-on-enter').checked = settings.enter
  get('showReminder').checked = shared.showReminder

  function gather() {
    const data = presentation.defaults(currentType)
    const savedDraft = drafts[currentType] || data
    for (const { key } of presentation.styleFieldsFor(currentType)) {
      for (const [suffix] of textAppearanceFields) {
        const name = `style${key}${suffix}`
        data[name] = savedDraft[name] ?? data[name]
      }
    }
    for (const [key, [, kind]] of Object.entries(definitions)) {
      if (key === 'textSize') {
        data.textSize = savedDraft.textSize
        continue
      }
      if (bibleReferenceKeys.includes(key)) {
        data[key] = savedDraft[key]
        continue
      }
      const input = get(key)
      data[key] = kind === 'checkbox' ? input.checked : kind === 'number' ? Number(input.value) : input.value
    }
    data.service = get('serviceType').value
    data.embedWebsite = presentation.websiteSlides.includes(currentType) && get('embedWebsite').checked
    data.websiteUrl = get('websiteUrl').value
    data.selectedHymn = get('selectedHymn').value
    for (const [key, value] of Object.entries(presentation.communionStyles)) {
      data[key] = savedDraft[key] ?? value
    }
    if (hymnLimits[currentType]) data.maxHymns = settings[hymnLimits[currentType]]
    if (currentType === 'welcome') {
      data.serviceSchedule = settings.serviceSchedule
      data.scheduleEnabled = settings.scheduleEnabled
    }
    data.showReminder = get('showReminder').checked
    return data
  }
  function slideDraft(type) {
    const data = { ...(drafts[type] || presentation.defaults(type)), ...shared }
    if (hymnLimits[type]) data.maxHymns = settings[hymnLimits[type]]
    if (type === 'welcome') {
      data.serviceSchedule = settings.serviceSchedule
      data.scheduleEnabled = settings.scheduleEnabled
    }
    return data
  }
  function save(nextDrafts = savedDrafts, nextShared = savedShared) {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        drafts: nextDrafts, shared: nextShared, currentType, settings, hiddenSlides: [...hiddenSlides], labelColorVersion: 2
      }))
      savedDrafts = nextDrafts
      savedShared = nextShared
      savedSettings = { ...settings }
      if (draftSaveFailed) {
        if (get('slide-status-error').textContent === storageError) slideError()
        storageError = ''
        draftSaveFailed = false
      }
    } catch (error) {
      draftSaveFailed = true
      console.error('Unable to save presentation drafts', error)
      storageError = 'Drafts could not be saved to disk. Keep this window open to retain your edits.'
      slideError(storageError)
    }
    refreshDraftSaveStatus()
    return !draftSaveFailed
  }
  function saveSlide(type, nextShared = shared) {
    return save({ ...savedDrafts, [type]: { ...drafts[type], ...nextShared } }, nextShared)
  }
  function updateAppearance(type, key, input) {
    if (!input.validity.valid || (input.type === 'number' && input.value === '')) {
      get('style-status').textContent = 'Enter a size within the indicated range. The saved appearance is unchanged.'
      get('style-status').classList.add('error')
      return
    }
    get('style-status').textContent = ''
    get('style-status').classList.remove('error')
    const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value
    drafts[type] = { ...(drafts[type] || presentation.defaults(type)), [key]: value }
    if (type === currentType) readEditorDraft()
    else revision++
    if (savesAutomatically(type)) saveSlide(type, savedShared)
    else if (type === currentType) refreshDraftSaveStatus()
    previewAppearance()
    if (storageError) {
      get('style-status').textContent = storageError
      get('style-status').classList.add('error')
    }
  }
  function showTextFormatting() {
    const type = get('style-slide').value
    const prefix = get('style-element').value
    const communionPart = type === 'communion' && Object.hasOwn(presentation.communionParts, prefix)
    const container = get('text-formatting')
    container.replaceChildren()
    get('style-status').textContent = storageError
    get('style-status').classList.toggle('error', Boolean(storageError))
    const data = presentation.normalize({ ...(drafts[type] || {}), type })
    for (const [suffix, caption, kind] of communionPart ? communionAppearanceFields : textAppearanceFields) {
      const name = `${prefix}${suffix}`
      const field = document.createElement('label')
      field.className = 'control-field'
      const label = document.createElement('span')
      label.className = 'appearance-label'
      if (appearanceIcons[suffix]) label.appendChild(lineIcon(appearanceIcons[suffix]))
      label.append(caption)
      const checkbox = communionPart && ['Bold', 'Italic', 'Underline'].includes(suffix)
      const input = document.createElement(kind === 'select' && !checkbox ? 'select' : 'input')
      if (checkbox) input.type = 'checkbox'
      else if (kind === 'select') {
        if (suffix === 'Font') addFontOptions(input, !communionPart)
        if (['Bold', 'Italic', 'Underline'].includes(suffix)) {
          for (const [value, option] of [['', 'Slide default'], ['true', 'On'], ['false', 'Off']]) {
            input.add(new Option(option, value))
          }
        }
        if (suffix === 'Align') {
          for (const [value, caption] of [['', 'Slide default'], ['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]) {
            input.add(new Option(caption, value))
          }
        }
        if (suffix === 'LineSpacing') {
          for (const [value, caption] of [['', 'Slide default'], ['1', 'Tight'], ['1.2', 'Normal'], ['1.5', 'Relaxed'], ['1.8', 'Spacious']]) {
            input.add(new Option(caption, value))
          }
        }
      } else input.type = kind
      if (checkbox) {
        field.classList.add('appearance-toggle')
        input.checked = data[name]
        field.append(input, label)
      } else {
        input.value = data[name]
        if (kind === 'number') { input.min = '50'; input.max = '200'; input.step = communionPart ? '5' : '1' }
        if (suffix === 'LetterSpacing') { input.min = '-2'; input.max = '10'; input.step = '0.5' }
        field.append(label, input)
      }
      input.addEventListener('input', () => updateAppearance(type, name, input))
      container.appendChild(field)
    }
  }
  function selectStyleSlide(type) {
    get('style-slide').value = type
    const data = presentation.normalize({ ...(drafts[type] || {}), type })
    get('textSize').value = data.textSize
    get('textSize').closest('[data-field]').hidden = ['welcome', 'devices', 'service'].includes(type)
    const elements = get('style-element')
    elements.replaceChildren()
    for (const { key, label } of presentation.styleFieldsFor(type)) elements.add(new Option(label, `style${key}`))
    if (type === 'communion') {
      for (const [part, caption] of Object.entries(presentation.communionParts)) elements.add(new Option(caption, part))
    }
    showTextFormatting()
    previewAppearance()
  }
  function previewAppearance() {
    const frame = get('appearance-frame')
    if (!frame.getClientRects().length) return
    const type = get('style-slide').value
    const data = slideDraft(type)
    get('appearance-embed-note').hidden = !data.embedWebsite
    const canvas = get('appearance-slide')
    presentation.render(canvas, { ...data, embedWebsite: false })
    get('appearance-fit-warning').textContent = presentation.fit(canvas) ? '' : 'Some text exceeds the slide’s safe area.'
  }
  get('style-slide').addEventListener('change', event => selectStyleSlide(event.target.value))
  get('style-element').addEventListener('change', showTextFormatting)
  function preview() {
    const data = presentation.slideForOutput(slideDraft(currentType), drafts.service)
    const deck = googleSlidesDeck(data)
    const previewSection = get('draft-preview')
    const canvas = get('preview-slide')
    if (previewSection.hidden !== Boolean(deck)) {
      previewSection.hidden = Boolean(deck)
      if (deck) {
        canvas.replaceChildren()
        get('editor-slide-picker').after(get('google-slides-controls'))
      } else {
        previewSection.after(get('google-slides-controls'))
      }
    }
    if (deck) return true

    presentation.render(canvas, data)
    const fits = presentation.fit(canvas)
    get('layout-warning').textContent = fits ? '' : 'Some text exceeds the slide’s safe area. Shorten it or split it across slides.'
    return fits
  }
  function configureWebsite() {
    const supported = presentation.websiteSlides.includes(currentType)
    const embedded = supported && get('embedWebsite').checked
    get('schedule-section').hidden = currentType !== 'welcome'
    get('slide-update-actions').hidden = embedded || savesAutomatically(currentType)
    get('website-controls').hidden = !supported
    get('website-options').hidden = !embedded
    get('websiteUrl').required = embedded
    get('slide-fields').hidden = embedded
    get('hymn-plan-editor').hidden = embedded || !['hymns', 'hymnal', 'communion'].includes(currentType)
  }
  function readEditorDraft() {
    revision++
    const data = gather()
    const previousLabel = labelFor(currentType)
    drafts[currentType] = data
    shared = Object.fromEntries(sharedKeys.map(key => [key, data[key]]))
    configureWebsite()
    const label = labelFor(currentType)
    if (label !== previousLabel) updateCustomSlideLabel(currentType, label)
    return { data, fits: preview() }
  }
  function update() {
    slideError(storageError)
    const previousShared = shared
    const { data } = readEditorDraft()
    const changedShared = sharedKeys.filter(key => previousShared[key] !== shared[key])
    const changedLiveShared = changedShared.filter(key => liveSharedKeys.includes(key))
    if (savesAutomatically(data.type)) {
      saveSlide(data.type, shared)
    } else if (changedLiveShared.length) {
      save(savedDrafts, { ...savedShared, ...Object.fromEntries(changedLiveShared.map(key => [key, shared[key]])) })
    } else {
      refreshDraftSaveStatus()
    }
    if (liveUpdatingSlides.includes(data.type) && liveType === data.type) updateLiveDraft(data)
    else if (changedLiveShared.length && liveType && sharedChangesAffectSlide(liveType, changedLiveShared)) {
      const liveShared = { ...savedShared, ...Object.fromEntries(changedLiveShared.map(key => [key, shared[key]])) }
      updateLiveDraft(presentation.normalize({ ...(savedDrafts[liveType] || presentation.defaults(liveType)), ...liveShared }))
    }
  }
  function sharedChangesAffectSlide(type, keys) {
    if (keys.some(key => titleKeys.includes(key)) && ['service', 'hymns', 'bible'].includes(type)) return true
    return keys.includes('service') && !presentation.isCustomSlide(type) &&
      !['blank', 'devices', 'requests', 'announcements', 'prayer', 'times', 'communion'].includes(type)
  }
  function updateWebsite() {
    slideError(storageError)
    const { type, embedWebsite, websiteUrl } = readEditorDraft().data
    const saved = savedDrafts[type] || presentation.defaults(type)
    save({ ...savedDrafts, [type]: { ...saved, embedWebsite, websiteUrl } })
  }
  function updateLiveDraft(data) {
    if (pendingType) {
      queuedLiveUpdate = data
    } else {
      broadcast(data, true)
    }
  }
  get('reset-sermon').addEventListener('click', () => {
    if (!window.confirm('Reset sermon and hymns? This clears the English and Chinese titles, service type, Bible reference, and Service hymns plan. The live projector stays unchanged.')) return

    for (const key of titleKeys) get(key).value = ''
    serviceInput.value = ''
    closeServiceSuggestions()
    const resetDrafts = { ...savedDrafts }
    for (const [type, fields] of [
      ['bible', bibleReferenceKeys],
      ['hymns', ['hymnNumbers', 'selectedHymn']]
    ]) {
      for (const field of fields) {
        if (drafts[type]) drafts[type] = { ...drafts[type], [field]: '' }
        if (resetDrafts[type]) resetDrafts[type] = { ...resetDrafts[type], [field]: '' }
        if (currentType === type) get(field).value = ''
      }
    }
    if (currentType === 'hymns') window.hymnPlanController.setPlan('', labelFor('hymns'), '')
    queuedLiveUpdate = null
    slideError(storageError)
    readEditorDraft()
    save(resetDrafts, { ...savedShared, englishTitle: '', chineseTitle: '', service: '' })
  })
  function selectSlide() {
    revision++
    const slide = slides.find(item => item.id === currentType)
    const choice = get('slideType').querySelector(`input[value="${currentType}"]`)
    if (choice) choice.checked = true
    get('editor-title').textContent = `Edit content: ${labelFor(currentType)}`
    const data = { ...(drafts[currentType] || presentation.defaults(currentType)), ...shared }
    const custom = presentation.isCustomSlide(currentType)
    for (const [key, [caption, kind]] of Object.entries(definitions)) {
      if (key === 'textSize') continue
      const input = get(key)
      if (kind === 'checkbox') input.checked = data[key]
      else input.value = data[key] ?? ''
      if (kind === 'select') {
        document.querySelectorAll(`input[name="${key}-choice"]`).forEach(radio => { radio.checked = radio.value === input.value })
      }
      input.closest('[data-field]').hidden = !sharedKeys.includes(key) && !slide.fields.includes(key) && key !== 'textSize'
      if (key === 'bodyEn' || key === 'bodyZh') {
        input.closest('[data-field]').querySelector('span').textContent = custom
          ? (key === 'bodyEn' ? 'Main content' : 'Additional content')
          : caption
      }
    }
    syncContentFields()
    get('serviceType').value = data.service
    get('embedWebsite').checked = data.embedWebsite
    get('websiteUrl').value = data.websiteUrl
    const hasHymnPlan = ['hymns', 'hymnal', 'communion'].includes(currentType)
    get('hymnNumbers').closest('[data-field]').hidden = true
    get('hymn-plan-editor').hidden = !hasHymnPlan
    window.hymnPlanController.setPlan(data.hymnNumbers, slide.label, data.selectedHymn)
    configureWebsite()
    drafts[currentType] = gather()
    slideError(storageError)
    save()
    selectStyleSlide(currentType)
    preview()
  }
  function fitsProjector(data) {
    if (data.type === 'blank' || data.embedWebsite) return true
    // Welcome content changes with the clock and schedule, even for an unchanged draft.
    const signature = data.type === 'welcome' ? null : JSON.stringify([projectorShape, window.devicePixelRatio, data])
    if (signature && document.fonts.status === 'loaded' && validatedSlides.get(data.type) === signature) return true

    const frame = document.createElement('div')
    frame.className = 'slide-frame'
    frame.style.cssText = `position:fixed;left:-10000px;top:0;width:720px;aspect-ratio:${projectorShape};visibility:hidden`
    frame.setAttribute('aria-hidden', 'true')
    const canvas = document.createElement('div')
    frame.appendChild(canvas)
    document.body.appendChild(frame)
    try {
      presentation.render(canvas, data)
      const fits = presentation.fit(canvas)
      if (fits && signature && document.fonts.status === 'loaded') validatedSlides.set(data.type, signature)
      return fits
    } finally {
      frame.remove()
    }
  }
  async function broadcast(payload, fromEditor = false) {
    if (pendingType) {
      queuedOutput = payload.type === pendingType ? null : payload
      return
    }
    const data = presentation.slideForOutput(payload, drafts.service)
    const action = fromEditor ? 'updated' : 'shown'
    const selectedType = payload.type
    const reportError = message => {
      if (fromEditor && currentType === selectedType) slideError(message)
      else outputStatus(message, true)
    }
    const isGoogleSlides = Boolean(googleSlidesDeck(data))
    if (data.embedWebsite && presentation.websiteSlides.includes(data.type)) {
      try {
        presentation.websiteURL(data.websiteUrl)
      } catch (error) {
        reportError(`Slide not ${action}: ${error.message}`)
        return
      }
    }
    if (!fitsProjector(data)) {
      reportError(`Slide not ${action}: text exceeds the projector safe area. Shorten the draft first.`)
      return
    }
    if (!window.electronAPI?.sendVerse) {
      reportError('Projector connection unavailable. Open this application in Electron to control the projector.')
      return
    }
    pendingType = selectedType
    if (currentType === selectedType) slideError(storageError)
    updateGoogleSlidesButtons()
    const sentRevision = revision
    get('update-slide').disabled = true
    get('output-slides').setAttribute('aria-busy', 'true')
    try {
      const result = await window.electronAPI.sendVerse(data, { selectedType, onlyIfLive: fromEditor })
      if (!result?.ok) throw new Error(result?.error || 'Projector did not accept the slide.')
      markLive(data, selectedType)
      const draftChanged = revision !== sentRevision
      if (!fromEditor && !queuedOutput && isGoogleSlides && !draftChanged && !hiddenSlides.has(data.type)) {
        if (currentType !== data.type) {
          currentType = data.type
          selectSlide()
        }
        get('google-slides-title').focus()
      }
    } catch (error) {
      console.error('Unable to update projector', error)
      reportError(`Unable to ${fromEditor ? 'update' : 'show'} slide: ${error.message}`)
    } finally {
      pendingType = null
      updateGoogleSlidesButtons()
      get('update-slide').disabled = false
      get('output-slides').removeAttribute('aria-busy')
      const nextOutput = queuedOutput
      queuedOutput = null
      const latestUpdate = queuedLiveUpdate
      queuedLiveUpdate = null
      if (nextOutput) broadcast(nextOutput)
      else if (latestUpdate && latestUpdate.type === liveType) broadcast(latestUpdate, true)
    }
  }
  function updateCurrentSlide(applyBibleInputs = true) {
    if (currentType === 'bible' && applyBibleInputs) {
      drafts.bible = {
        ...(drafts.bible || presentation.defaults('bible')),
        ...Object.fromEntries(bibleReferenceKeys.map(key => [key, get(key).value]))
      }
    }
    let draft
    if (!savesAutomatically(currentType)) {
      draft = readEditorDraft()
      if (!saveSlide(currentType)) return
      if (currentType !== liveType) return
    }
    if (!window.electronAPI?.sendVerse) {
      slideError('Open the desktop app to update the projector.')
      return
    }
    if (liveType === null) {
      slideError('Projector unavailable. Show a slide from Projector output before updating it.')
      return
    }
    if (currentType !== liveType) return
    for (const input of document.querySelectorAll('#slide-fields input, #slide-fields textarea, #shared-fields input, #website-controls input')) {
      if (input.closest('#website-controls') && get('website-controls').hidden) continue
      if (input.id === 'websiteUrl' && !get('embedWebsite').checked) continue
      if (get('embedWebsite').checked && presentation.websiteSlides.includes(currentType) && input.closest('#slide-fields')) continue
      if (input.closest('[data-field]')?.hidden) continue
      if (!input.validity.valid) {
        const details = input.closest('details')
        if (details) details.open = true
        input.reportValidity()
        return
      }
    }
    if (!(draft?.fits ?? preview())) {
      slideError('Slide not updated: text exceeds the safe area. Shorten the text first.')
      return
    }
    updateLiveDraft(draft?.data ?? slideDraft(currentType))
  }
  get('update-slide').addEventListener('click', updateCurrentSlide)
  for (const id of presentation.optionalSlides) {
    const slide = slides.find(item => item.id === id)
    const label = document.createElement('label')
    label.className = 'flex items-center justify-between rounded-xl border border-slate-200 p-4'
    const caption = document.createElement('span')
    caption.className = 'text-sm font-medium text-slate-700'
    caption.textContent = `Show ${slide.label}`
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.className = 'h-4 w-4 rounded border-slate-300 text-[#2b3b76]'
    input.checked = !hiddenSlides.has(id)
    label.append(caption, input)
    get('slide-visibility').appendChild(label)
    input.addEventListener('change', () => {
      if (input.checked) hiddenSlides.delete(id)
      else {
        hiddenSlides.add(id)
        if (queuedOutput?.type === id) queuedOutput = null
      }
      const changedSelection = hiddenSlides.has(currentType)
      if (changedSelection) currentType = 'bible'
      renderSlidePickers()
      if (changedSelection) selectSlide()
      else save()
    })
  }
  const panelKey = 'tjc-slide-panels-v1'
  const slideToggle = get('slide-type-toggle')
  function setSlideListExpanded(expanded) {
    get('slide-type-more').inert = !expanded
    slideToggle.setAttribute('aria-expanded', String(expanded))
    slideToggle.textContent = expanded ? 'Show less' : 'See more slides'
  }
  try {
    const panels = JSON.parse(localStorage.getItem(panelKey) || '{}')
    if (typeof panels.editorExpanded === 'boolean') setSlideListExpanded(panels.editorExpanded)
  } catch (error) {
    console.error('Unable to restore slide list panels', error)
  }
  function saveSlidePanels() {
    try {
      localStorage.setItem(panelKey, JSON.stringify({
        editorExpanded: slideToggle.getAttribute('aria-expanded') === 'true'
      }))
    } catch (error) {
      console.error('Unable to save slide list panels', error)
    }
  }
  slideToggle.addEventListener('click', () => {
    setSlideListExpanded(slideToggle.getAttribute('aria-expanded') !== 'true')
    saveSlidePanels()
  })
  new ResizeObserver(splitEditorSlideRows).observe(get('slide-type-first'))
  function addCustomSlide() {
    let number = 1
    while (slides.some(slide => slide.id === `custom-${number}`)) number++
    currentType = `custom-${number}`
    slides.push(customSlide(currentType))
    renderSlidePickers()
    selectSlide()
    get('customTitle').focus()
  }
  function deleteCustomSlide(id) {
    if (!window.confirm(`Delete “${labelFor(id)}”? Its draft will be removed; the projector is not changed.`)) return
    slides.splice(slides.findIndex(slide => slide.id === id), 1)
    validatedSlides.delete(id)
    if (queuedOutput?.type === id) queuedOutput = null
    delete drafts[id]
    const remaining = { ...savedDrafts }
    delete remaining[id]
    if (currentType === id) currentType = 'bible'
    save(remaining)
    renderSlidePickers()
    selectSlide()
  }
  get('slideType').addEventListener('change', event => {
    if (!(event.target instanceof HTMLInputElement) || !event.target.checked) return
    currentType = event.target.value
    selectSlide()
  })
  get('embedWebsite').addEventListener('change', updateWebsite)
  get('websiteUrl').addEventListener('input', updateWebsite)
  serviceInput.addEventListener('input', () => {
    showServiceSuggestions()
    update()
  })
  serviceInput.addEventListener('focus', showServiceSuggestions)
  serviceInput.addEventListener('blur', closeServiceSuggestions)
  function completeServiceType() {
    const completed = window.ServiceTypes.complete(serviceInput.value)
    if (completed !== serviceInput.value) {
      serviceInput.value = completed
      update()
    }
  }
  serviceInput.addEventListener('change', completeServiceType)
  serviceInput.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      if (options.hidden) showServiceSuggestions()
      if (!options.children.length) return
      activeOption = activeOption === -1
        ? (event.key === 'ArrowDown' ? 0 : options.children.length - 1)
        : (activeOption + (event.key === 'ArrowDown' ? 1 : -1) + options.children.length) % options.children.length
      Array.from(options.children).forEach((option, index) => option.setAttribute('aria-selected', String(index === activeOption)))
      const option = options.children[activeOption]
      serviceInput.setAttribute('aria-activedescendant', option.id)
      option.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (!options.hidden && activeOption !== -1) chooseServiceType(options.children[activeOption].textContent)
      else {
        completeServiceType()
        closeServiceSuggestions()
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      closeServiceSuggestions()
    }
  })
  get('showReminder').addEventListener('change', update)
  for (const [type, key] of Object.entries(hymnLimits)) {
    const input = get(`max-${type}`)
    input.value = settings[key]
    input.addEventListener('change', () => {
      const value = Number(input.value)
      if (!input.reportValidity() || !Number.isSafeInteger(value) || value < 1) {
        slideError('Maximum hymns must be a positive whole number. The previous setting is unchanged.')
        input.value = settings[key]
        return
      }
      settings[key] = value
      update()
      if (!savesAutomatically(currentType)) save()
    })
  }
  for (const [id, key] of [['autofill-books', 'autofill'], ['update-on-enter', 'enter']]) {
    get(id).addEventListener('change', () => {
      settings[key] = get(id).checked
      save()
    })
  }
  const verseInput = get('verse')
  let bibleBookInput = get('englishBook')
  get('slide-fields').addEventListener('focusin', event => {
    if (bibleBookKeys.includes(event.target.id)) bibleBookInput = event.target
  })
  function applyBibleField(key) {
    const keys = bibleBookKeys.includes(key) ? bibleBookKeys : [key]
    for (const field of keys) drafts.bible[field] = get(field).value
    updateCurrentSlide(false)
  }
  get('slide-fields').addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const key = event.target.id
    if (currentType === 'bible' && bibleReferenceKeys.includes(key)) {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        if (event.repeat) return
        applyBibleField(key)
        const next = get(key === 'verse' ? 'englishBook' : key === 'chapter' ? 'verse' : 'chapter')
        next.focus()
        next.select()
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        const fields = [bibleBookInput, get('chapter'), verseInput]
        const index = fields.indexOf(event.target)
        fields[(index + (event.shiftKey ? 2 : 1)) % fields.length].focus()
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        get('slideType').querySelector('input:checked').focus()
        return
      }
    }
    if (event.key !== 'Enter' || event.target.tagName !== 'INPUT') return
    if (settings.enter && !bibleReferenceKeys.includes(key)) {
      event.preventDefault()
      updateCurrentSlide()
    }
  })
  function setPreviewShape() {
    const ratio = get('preview-shape').value === 'auto' ? projectorShape : get('preview-shape').value
    get('preview-slide').parentElement.style.aspectRatio = ratio
    get('appearance-frame').style.aspectRatio = ratio
    preview()
  }
  get('preview-shape').addEventListener('change', setPreviewShape)
  window.serviceController = { update }
  renderSlidePickers()
  selectSlide()
  window.initScheduleEditor({
    getSchedule: () => settings.serviceSchedule.map(entry => ({ ...entry })),
    getEnabled: () => settings.scheduleEnabled,
    onSave: (schedule, enabled) => {
      if (!presentation.validServiceSchedule(schedule)) throw new Error('Invalid service schedule')
      if (typeof enabled !== 'boolean') throw new Error('Invalid service schedule setting')
      const previous = { schedule: settings.serviceSchedule, enabled: settings.scheduleEnabled }
      settings.serviceSchedule = schedule.map(entry => ({ ...entry }))
      settings.scheduleEnabled = enabled
      if (!save()) {
        settings.serviceSchedule = previous.schedule
        settings.scheduleEnabled = previous.enabled
        refreshDraftSaveStatus()
        return false
      }
      if (currentType === 'welcome') preview()
      if (get('style-slide').value === 'welcome') previewAppearance()
      if (liveType === 'welcome') updateLiveDraft({
        ...liveSlide, serviceSchedule: settings.serviceSchedule, scheduleEnabled: settings.scheduleEnabled
      })
      return true
    }
  })
  window.electronAPI?.onVerse?.(markLive)
  const aspectRatioInput = get('projector-aspect-ratio')
  const aspectRatioStatus = get('projector-aspect-ratio-status')
  let savedAspectRatio = 'auto'
  function updateProjectorShape(size) {
    const aspectRatio = size?.aspectRatio ?? 'auto'
    if (!size?.width || !size?.height || !presentation.projectorRatios.includes(aspectRatio)) {
      throw new Error('Projector dimensions or aspect ratio unavailable.')
    }
    savedAspectRatio = aspectRatio
    aspectRatioInput.value = savedAspectRatio
    projectorShape = savedAspectRatio === 'auto' ? `${size.width}/${size.height}` : savedAspectRatio
    setPreviewShape()
  }
  function reportAspectRatio(message, isError = false) {
    aspectRatioStatus.textContent = message
    aspectRatioStatus.classList.toggle('error', isError)
  }
  if (window.electronAPI?.getProjectorSize) {
    window.electronAPI.onProjectorSize?.(size => {
      try {
        updateProjectorShape(size)
      } catch (error) {
        reportAspectRatio(error.message, true)
      }
    })
    window.electronAPI.getProjectorSize().then(size => {
      updateProjectorShape(size)
      aspectRatioInput.disabled = !window.electronAPI.setProjectorAspectRatio
      if (aspectRatioInput.disabled) reportAspectRatio('Restart the desktop app to change the projector aspect ratio.', true)
    }).catch(error => {
      console.error('Unable to read projector dimensions', error)
      reportAspectRatio(error.message, true)
    })
    aspectRatioInput.addEventListener('change', async () => {
      aspectRatioInput.disabled = true
      reportAspectRatio('Applying projector aspect ratio…')
      try {
        const result = await window.electronAPI.setProjectorAspectRatio(aspectRatioInput.value)
        if (!result?.ok) throw new Error(result?.error || 'The projector aspect ratio was not accepted.')
        updateProjectorShape(result.size)
        reportAspectRatio('Projector aspect ratio saved.')
      } catch (error) {
        aspectRatioInput.value = savedAspectRatio
        reportAspectRatio(error.message, true)
      } finally {
        aspectRatioInput.disabled = false
      }
    })
  } else {
    reportAspectRatio('Open the desktop app to change the live projector aspect ratio.')
  }
  new ResizeObserver(preview).observe(get('preview-slide').parentElement)
  new ResizeObserver(previewAppearance).observe(get('appearance-frame'))
  function tickWelcomePreview(id, redraw) {
    const canvas = get(id)
    if (canvas.getClientRects().length && presentation.updateWelcomeClock(canvas, slideDraft('welcome'))) redraw()
  }
  setInterval(() => {
    if (document.hidden) return
    if (currentType === 'welcome') tickWelcomePreview('preview-slide', preview)
    if (get('style-slide').value === 'welcome') tickWelcomePreview('appearance-slide', previewAppearance)
  }, 1000)
  document.addEventListener('visibilitychange', scheduleGoogleSlidesPreview)
  document.addEventListener('admin-tab-change', scheduleGoogleSlidesPreview)
  document.fonts.ready.then(preview)
  document.fonts.addEventListener('loadingdone', () => validatedSlides.clear())
  document.fonts.addEventListener('loadingerror', () => validatedSlides.clear())
  document.fonts.addEventListener('loadingdone', preview)
  document.fonts.addEventListener('loadingdone', previewAppearance)
}
