window.initServiceControls = function (bindLiveControls) {
  const presentation = window.Presentation
  const i18n = window.I18n
  const t = i18n.t
  const get = id => document.getElementById(id)
  // Each field's caption is the phrase fields.<key>; fields marked true also have placeholders.<key>.
  const definitions = {
    englishTitle: ['text', true],
    chineseTitle: ['text', true],
    englishBook: ['text', true],
    chineseBook: ['text', true],
    chapter: ['text', true],
    verse: ['text', true],
    hymnNumbers: ['text', true],
    customTitle: ['text'],
    layout: ['choice'],
    bodyEn: ['textarea', true],
    bodyZh: ['textarea', true],
    bread: ['textarea', true],
    cup: ['textarea', true],
    welcomeEn: ['textarea'],
    welcomeZh: ['textarea'],
    clock24: ['checkbox'],
    welcomeLayout: ['choice'],
    welcomeDisplay: ['choice']
  }
  const choiceOptions = {
    layout: presentation.layouts.map(({ id }) => [id, `layoutCaptions.${id}`]),
    welcomeLayout: [['side', 'welcomeLayout.side'], ['centered', 'welcomeLayout.centered']],
    welcomeDisplay: [
      ['time-date', 'welcomeDisplay.time-date'], ['date-time', 'welcomeDisplay.date-time'],
      ['date-only', 'welcomeDisplay.date-only'], ['time-only', 'welcomeDisplay.time-only']
    ]
  }
  const titleKeys = ['englishTitle', 'chineseTitle']
  const bibleBookKeys = ['englishBook', 'chineseBook']
  const bibleReferenceKeys = [...bibleBookKeys, 'chapter', 'verse']
  const sharedKeys = [...titleKeys, 'service', 'showReminder']
  const textAppearanceFields = [
    ['Font', 'appearance.font', 'select'], ['Size', 'appearance.size', 'number'], ['Color', 'appearance.colour', 'color'],
    ['Align', 'appearance.alignment', 'select'], ['Bold', 'appearance.bold', 'select'], ['Italic', 'appearance.italic', 'select'],
    ['Underline', 'appearance.underline', 'select'], ['LineSpacing', 'appearance.lineSpacing', 'select'],
    ['LetterSpacing', 'appearance.letterSpacing', 'number']
  ]
  const appearanceIcons = {
    Font: ['M4 6V4h16v2M12 4v16m-4 0h8'],
    Size: ['M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4', 'M8 16l4-8 4 8m-7-2h6'],
    Color: ['M12 3c2 4 6 7 6 11a6 6 0 0 1-12 0c0-4 4-7 6-11z'],
    Bold: ['M7 4h6a4 4 0 0 1 0 8H7m0-8v16h7a4 4 0 0 0 0-8H7'],
    Italic: ['M10 4h10M4 20h10M15 4 9 20'],
    Underline: ['M6 3v8a6 6 0 0 0 12 0V3M4 21h16'],
    LineSpacing: ['M8 5h12M8 12h12M8 19h12M3 4v16m-2-14 2-2 2 2m-4 12 2 2 2-2']
  }
  function addFontOptions(select, includeDefault = false) {
    if (includeDefault) select.add(new Option(t('appearance.slideDefault'), ''))
    for (const font of presentation.fontFamilies) {
      const option = new Option(font, font)
      option.style.fontFamily = font
      select.add(option)
    }
  }
  const profile = window.controlSettings
  const drafts = {}
  let savedDrafts = {}
  const catalog = window.createSlideCatalog({ presentation, drafts, saved: profile.controls, t })
  const { fieldsBySlide, hiddenSlides, labelFor } = catalog
  let pendingOutputOrder = null
  let draggedOutputSlide = null
  let orderBeforeDrag = null
  let outputDropAccepted = false
  let applyingOutputOrder = false
  const outputDragPreview = window.createSlideDragPreview({
    cards: () => [...get('output-slides').querySelectorAll('.output-slide-list .output-slide-card')],
    idFor: card => card.dataset.slide,
    scrollHost: () => get('output-slides').querySelector('.output-slide-list'),
    reducedMotion: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    trailingCard: () => get('output-slides').querySelector('.output-slide-blank')
  })
  const customTextParts = ['HeadingEn', 'BodyEn', 'BodyZh']
  function styleFieldPhrase(type, key) {
    return presentation.isCustomSlide(type) && customTextParts.includes(key) ? `customTextParts.${key}` : `textParts.${key}`
  }
  const initialDefaults = presentation.defaults()
  let shared = Object.fromEntries(sharedKeys.map(key => [key, initialDefaults[key]]))
  let savedShared = shared
  let currentType = 'hymns'
  let storageError = ''
  const settings = {
    autofill: true, maxHymns: 2, maxHymnal: 3, maxCommunion: 3, showHymnTitles: true, matchHymnTitleSize: false, autoFitTitles: true, serviceSchedule: [], scheduleEnabled: true
  }
  let savedSettings = { ...settings }
  const hymnLimits = { hymns: 'maxHymns', hymnal: 'maxHymnal', communion: 'maxCommunion' }
  const savesAutomatically = type => type === 'hymns' || type === 'hymnal'
  let draftSaveFailed = false
  let pendingOutput = null
  let queuedOutput = null
  let queuedLiveUpdate = null
  let googleSlidesSteps = Promise.resolve()
  let readingGoogleSlidesPreview = false
  let previewRefreshPending = false
  let previewRefreshForce = false
  let previewNavigationPolls = 0
  let previewNavigationRevision = 0
  let previewTimer
  let previewRetryAt = 0
  const previewFallbackDelay = 2000
  let revision = 0
  let scheduledSave = null
  let scheduledSaveTimer = null
  let pendingSave = null
  let saveRevision = 0
  let draftPreviewTimer = null
  let draftPreviewDirty = false
  let appearancePreviewFrame = null
  let statusFrame = null
  let projectorShape = '16/9'
  const validatedSlides = new Map()
  let liveSlide = null
  let liveType = null
  let pdfEditor = null
  let youtubeEditorSlide = null
  let youtubeRevision = 0
  let youtubeTimer = null
  let youtubeReading = false
  let youtubeBusy = false
  let youtubePlayer = null
  let youtubeGeneration = null
  let youtubePreviewState = null
  let youtubePreviewMuted = false
  let youtubePreviewGeneration = null
  let youtubePendingAction = null
  let youtubePreviewCommand = null
  let youtubeLastSeek = 0
  let youtubePreviewRate = 1
  let youtubeLastPush = null
  const youtubePreview = window.createYouTubeProjector({
    window, setTimeout, clearTimeout,
    report: state => {
      youtubePreviewState = state
      if (!state.ready) youtubePreviewMuted = false
      if (state.ready && !state.error && !youtubePreviewMuted) {
        youtubePreviewMuted = youtubePreview.command('mute', state.generation)
      }
      updateYouTubePreviewStatus()
      syncYouTubePreview()
    }
  })
  let googlePanelMoved = false

  function slideError(key = '', params) {
    const error = get('slide-status-error')
    i18n.setText(error, key, params)
    error.hidden = !key
  }
  function updateSaveButton() {
    i18n.setText(get('update-slide'), currentType === liveType ? 'editor.updateSlide' : 'editor.saveDraft')
  }
  function refreshDraftSaveStatus() {
    if (get('slide-update-actions').hidden) return
    const indicator = get('slide-status')
    const stored = savedDrafts[currentType]
    const current = presentation.normalize(slideDraft(currentType))
    // Pending Bible input stays unsaved until the full reference is applied.
    if (currentType === 'bible') {
      for (const key of bibleReferenceKeys) current[key] = get(key).value
    }
    const baseline = { ...(stored || presentation.defaults(currentType)), ...savedShared }
    if (currentType === 'bible') baseline.matchHymnTitleSize = savedSettings.matchHymnTitleSize
    baseline.autoFitTitles = savedSettings.autoFitTitles
    if (i18n.primaryLanguage) baseline.primaryLanguage = i18n.primaryLanguage
    if (hymnLimits[currentType]) {
      baseline.maxHymns = savedSettings[hymnLimits[currentType]]
      baseline.showHymnTitles = savedSettings.showHymnTitles
    }
    if (currentType === 'welcome') {
      baseline.serviceSchedule = savedSettings.serviceSchedule
      baseline.scheduleEnabled = savedSettings.scheduleEnabled
    }
    const unchanged = (stored || !presentation.isCustomSlide(currentType)) &&
      Object.entries(presentation.normalize(baseline, i18n.slideLanguage)).every(([key, value]) =>
        key === 'serviceSchedule' || key === 'richText' ? JSON.stringify(current[key]) === JSON.stringify(value) : current[key] === value)
    const state = unchanged ? 'saved' : 'unsaved'
    const differsFromLive = unchanged && currentType === 'welcome' && liveType === 'welcome' &&
      JSON.stringify(presentation.normalize(current)) !== JSON.stringify(presentation.normalize(liveSlide))
    i18n.setAttribute(indicator, 'title', unchanged ? 'editor.savedOnDevice'
      : draftSaveFailed ? storageError : 'editor.unsavedOnDevice')
    indicator.dataset.state = state
    i18n.setText(indicator, unchanged ? (differsFromLive ? 'editor.savedNotLive' : stored ? 'editor.saved' : '') : 'editor.notSaved')
  }
  function outputStatus(key, params, isError = false) {
    i18n.setText(get('output-status'), key, params)
    get('output-status').classList.toggle('error', isError)
    get('output-status').classList.toggle('warning', key === 'output.overflowWarning')
  }
  function markLive(data, selectedType = data?.selectedType ?? data?.type) {
    const previousDeck = googleSlidesDeck(liveSlide)
    liveSlide = data ? presentation.normalize(data, i18n.slideLanguage) : null
    // An empty Bible or hymns slide projects the Service title but stays selected as sent.
    liveType = selectedType ?? liveSlide?.type ?? null
    updateSaveButton()
    outputStatus('')
    i18n.setText(get('google-slides-status'), '')
    const deck = googleSlidesDeck(liveSlide)
    if (previousDeck?.href !== deck?.href) {
      googleSlidesSteps = Promise.resolve()
      previewNavigationPolls = deck ? 20 : 0
      previewNavigationRevision++
      const image = get('google-slides-preview')
      image.hidden = true
      image.removeAttribute('src')
      previewRetryAt = 0
      googleSlidesPreviewStatus(deck ? 'google.waiting' : '')
    }
    updateGoogleSlidesPanel()
    updateYouTubePanel(true)
    paintLive()
    refreshDraftSaveStatus()
    scheduleGoogleSlidesPreview(0, Boolean(deck))
    if (liveType === 'welcome' && (liveSlide.scheduleEnabled !== settings.scheduleEnabled ||
        JSON.stringify(liveSlide.serviceSchedule) !== JSON.stringify(settings.serviceSchedule))) {
      updateLiveDraft({ ...liveSlide, serviceSchedule: settings.serviceSchedule, scheduleEnabled: settings.scheduleEnabled })
    }
  }
  function paintLive() {
    const label = labelFor(liveType) || liveSlide?.customTitle?.trim() || t('slides.customUnnamed')
    const summary = get('live-summary')
    if (!liveSlide) i18n.setText(summary, 'live.closed')
    else if (liveType === 'blank') i18n.setText(summary, 'live.blank')
    else i18n.setText(summary, 'live.showing', { label })
    get('output-slides').querySelectorAll('button').forEach(button => {
      const active = button.dataset.slide === liveType
      if (button.getAttribute('aria-pressed') === String(active)) return
      button.setAttribute('aria-pressed', String(active))
      i18n.setText(button.querySelector('.output-slide-state'), active ? 'live.badge' : '')
    })
  }
  function googleSlidesDeck(slide) {
    return slide?.embedWebsite ? presentation.googleSlidesEmbedURL(slide.websiteUrl) : null
  }
  function youtubeTarget() {
    return liveType !== 'blank' && liveSlide?.embedWebsite && presentation.youtubeURL(liveSlide.websiteUrl)
      ? liveSlide : youtubeEditorSlide
  }
  function youtubeMatchesLive() {
    const target = youtubeTarget()
    return target && !pendingOutput && liveSlide && liveType === target.type &&
      liveSlide.embedWebsite && liveSlide.websiteUrl === target.websiteUrl
  }
  function canPreviewYouTube() {
    const panel = get('youtube-controls')
    return !document.hidden && !panel.hidden && !panel.closest('[data-tab-panel]').classList.contains('hidden')
  }
  function youtubeTime(player, now = Date.now(), rate = 1) {
    if (!player || !Number.isFinite(player.currentTime) || player.currentTime < 0 ||
        !Number.isFinite(player.timestamp) || player.timestamp < 0 ||
        (player.state === 1 && now - player.timestamp > 5000)) return null
    return player.currentTime + (player.state === 1 ? Math.max(0, now - player.timestamp) / 1000 * rate : 0)
  }
  function updateYouTubePreviewStatus() {
    const state = youtubePreviewState
    const key = state?.error ? 'youtube.previewPlayerError' : !state?.ready ? 'youtube.previewWaiting' : ''
    i18n.setText(get('youtube-preview-status'), key, { error: state?.error })
  }
  function releaseYouTubePreview() {
    const frame = get('youtube-preview')
    if (frame.hasAttribute('src') || youtubePlayer || youtubeReading) youtubeRevision++
    youtubePreview.select(null, null, null)
    youtubePreviewState = null
    youtubePreviewMuted = false
    youtubePreviewGeneration = null
    youtubeGeneration = null
    youtubePlayer = null
    youtubePendingAction = null
    youtubePreviewCommand = null
    youtubeLastSeek = 0
    youtubePreviewRate = 1
    youtubeLastPush = null
    frame.hidden = true
    frame.removeAttribute('src')
    i18n.setText(get('youtube-preview-status'), '')
  }
  function syncYouTubePreview(overrideAction = null) {
    const projector = youtubePlayer
    const preview = youtubePreviewState
    if (!youtubeMatchesLive() || !canPreviewYouTube() || !projector?.ready || projector.error ||
        (!overrideAction && projector.state === 3) || !preview?.ready || preview.error ||
        preview.state === 3 || youtubePreviewGeneration !== youtubeGeneration) return
    const now = Date.now()
    if (youtubePendingAction && (projector.state === (youtubePendingAction.action === 'play' ? 1 : 2) ||
        now > youtubePendingAction.until)) youtubePendingAction = null
    const action = overrideAction || youtubePendingAction?.action ||
      (projector.state === 1 ? 'play' : projector.state === 2 || projector.state === 0 ? 'pause' : null)
    if (!action) return
    const projectedTime = youtubeTime(projector, now)
    const previewTime = youtubeTime(preview, now, youtubePreviewRate)
    const correction = window.youtubeSyncCorrection(projectedTime, previewTime, action, youtubePreviewRate, youtubePreview.availableRates())
    if (correction.seek && now - youtubeLastSeek > 800) {
      if (youtubePreview.command('seek', youtubeGeneration, projectedTime)) youtubeLastSeek = now
    }
    if (correction.rate !== youtubePreviewRate && youtubePreview.command('rate', youtubeGeneration, correction.rate)) youtubePreviewRate = correction.rate
    const desiredState = action === 'play' ? 1 : 2
    if (preview.state === desiredState && (!youtubePreviewCommand || youtubePreviewCommand.action === action)) youtubePreviewCommand = null
    else if (!youtubePreviewCommand || youtubePreviewCommand.action !== action || now > youtubePreviewCommand.until) {
      if (youtubePreview.command(action, youtubeGeneration)) youtubePreviewCommand = { action, until: now + 2000 }
    }
  }
  function updateYouTubeButtons() {
    const disabled = !youtubeMatchesLive() || youtubeBusy || !youtubePlayer?.ready || Boolean(youtubePlayer.error)
    get('youtube-play').disabled = disabled || youtubePlayer?.state === 1
    get('youtube-pause').disabled = disabled || ![1, 3].includes(youtubePlayer?.state)
  }
  function updateYouTubePanel(reset = false) {
    const panel = get('youtube-controls')
    panel.hidden = !youtubeTarget()
    if (youtubeMatchesLive()) get('editor-slide-picker').after(panel)
    else get('draft-preview').after(panel)
    if (reset) {
      youtubeRevision++
      youtubePlayer = null
      i18n.setText(get('youtube-error'), '')
      releaseYouTubePreview()
    }
    if (youtubeTarget()) {
      i18n.setText(get('youtube-status'), youtubeMatchesLive() ? 'youtube.waiting' : 'youtube.notLive')
    }
    updateYouTubeButtons()
    scheduleYouTubePreview()
  }
  function selectYouTubeEditor(data) {
    const next = data?.embedWebsite && presentation.youtubeURL(data.websiteUrl)
      ? { type: data.type, websiteUrl: data.websiteUrl } : null
    const changed = next?.type !== youtubeEditorSlide?.type || next?.websiteUrl !== youtubeEditorSlide?.websiteUrl
    youtubeEditorSlide = next
    if (changed && !youtubeMatchesLive()) updateYouTubePanel(true)
  }
  function scheduleYouTubePreview(delay = 0) {
    clearTimeout(youtubeTimer)
    if (!youtubeMatchesLive() || !canPreviewYouTube()) {
      releaseYouTubePreview()
      updateYouTubeButtons()
      return
    }
    if (youtubeReading) return
    if (!window.electronAPI?.getYouTubeState) {
      i18n.setText(get('youtube-status'), 'youtube.desktopOnly')
      return
    }
    youtubeTimer = setTimeout(refreshYouTubePreview, delay)
  }
  function acceptYouTubeState(result) {
    if (!youtubeMatchesLive() || !canPreviewYouTube() ||
        !Number.isSafeInteger(result.generation) || !result.player ||
        (youtubeGeneration !== null && result.generation < youtubeGeneration)) return
    if (result.generation === youtubeGeneration && result.player.timestamp !== null &&
        youtubePlayer?.timestamp !== null && result.player.timestamp < youtubePlayer?.timestamp) return
    if (youtubeGeneration !== null && result.generation !== youtubeGeneration) {
      if (youtubePreviewRate !== 1) youtubePreview.command('rate', youtubeGeneration, 1)
      youtubePendingAction = null
      youtubePreviewCommand = null
      youtubePreviewRate = 1
      youtubeLastSeek = 0
    }
    youtubeGeneration = result.generation
    youtubePlayer = result.player
    const frame = get('youtube-preview')
    if (!frame.hasAttribute('src')) {
      const url = new URL(presentation.youtubeURL(youtubeTarget().websiteUrl))
      url.searchParams.set('mute', '1')
      url.searchParams.set('autoplay', '0')
      url.searchParams.set('controls', '0')
      frame.src = url.href
      frame.hidden = false
    }
    if (youtubePreviewGeneration !== youtubeGeneration) {
      youtubePreviewGeneration = youtubeGeneration
      youtubePreview.select(frame, frame.src, youtubeGeneration)
    }
    syncYouTubePreview()
    const player = youtubePlayer
    const status = player.error === 'timeout' ? 'youtube.timeout' : player.error ? 'youtube.playerError'
      : !player.ready ? 'youtube.waiting' : `youtube.state${player.state}`
    i18n.setText(get('youtube-status'), status, { error: player.error })
    updateYouTubeButtons()
  }
  async function refreshYouTubePreview() {
    if (!youtubeMatchesLive() || !canPreviewYouTube()) return
    const currentRevision = youtubeRevision
    const target = youtubeTarget()
    youtubeReading = true
    try {
      const result = await window.electronAPI.getYouTubeState(target.type, target.websiteUrl)
      if (currentRevision !== youtubeRevision || !youtubeMatchesLive() || !canPreviewYouTube()) return
      if (!result?.ok || !Number.isSafeInteger(result.generation) || !result.player) {
        throw new Error(result?.error || t('youtube.commandRejected'))
      }
      acceptYouTubeState(result)
    } catch (error) {
      if (currentRevision !== youtubeRevision || !youtubeMatchesLive() || !canPreviewYouTube()) return
      releaseYouTubePreview()
      i18n.setText(get('youtube-status'), 'youtube.previewError', { error: error.message })
    } finally {
      youtubeReading = false
      updateYouTubeButtons()
      scheduleYouTubePreview(youtubeLastPush !== null && Date.now() - youtubeLastPush < 2000 ? 2000 : 500)
    }
  }
  async function controlYouTube(action) {
    if (!youtubeMatchesLive() || !canPreviewYouTube() || youtubeBusy || !youtubePlayer?.ready || youtubePlayer.error) return
    const currentRevision = youtubeRevision
    const target = youtubeTarget()
    const generation = youtubeGeneration
    youtubeBusy = true
    i18n.setText(get('youtube-error'), '')
    updateYouTubeButtons()
    try {
      if (!window.electronAPI?.controlYouTube) throw new Error(t('youtube.desktopOnly'))
      const command = window.electronAPI.controlYouTube(target.type, target.websiteUrl, action, generation)
      youtubePendingAction = { action, until: Date.now() + 2500 }
      syncYouTubePreview(action)
      const result = await command
      if (currentRevision !== youtubeRevision || !youtubeMatchesLive() || !canPreviewYouTube() || youtubeGeneration !== generation) return
      if (!result?.ok) throw new Error(result?.error || t('youtube.commandRejected'))
      if (result.generation !== generation) throw new Error(t('youtube.commandRejected'))
      if (result.player) youtubePlayer = result.player
      youtubePendingAction = { action, until: Date.now() + 2500 }
      syncYouTubePreview(action)
    } catch (error) {
      if (currentRevision === youtubeRevision && youtubeMatchesLive()) {
        youtubePendingAction = null
        youtubePreviewCommand = { action, until: 0 }
        syncYouTubePreview()
        i18n.setText(get('youtube-error'), 'youtube.commandError', { error: error.message })
      }
    } finally {
      youtubeBusy = false
      updateYouTubeButtons()
      scheduleYouTubePreview(0)
    }
  }
  for (const action of ['play', 'pause']) {
    get(`youtube-${action}`).addEventListener('click', () => controlYouTube(action))
  }
  function googleSlidesPreviewStatus(key, params) {
    const notice = get('google-slides-preview-status')
    i18n.setText(notice, key, params)
    notice.hidden = !key
  }
  function canPreviewGoogleSlides() {
    const panel = get('google-slides-controls')
    return !document.hidden && !panel.hidden && !panel.closest('[data-tab-panel]').classList.contains('hidden')
  }
  function scheduleGoogleSlidesPreview(delay = 0, force = false) {
    clearTimeout(previewTimer)
    if (readingGoogleSlidesPreview) {
      previewRefreshPending = true
      previewRefreshForce ||= force
      return
    }
    if (!canPreviewGoogleSlides()) return
    if (!window.electronAPI?.getGoogleSlidesPreview) {
      googleSlidesPreviewStatus('google.openDesktop')
      return
    }
    previewTimer = setTimeout(() => refreshGoogleSlidesPreview(force), Math.max(delay, previewRetryAt - Date.now()))
  }
  async function refreshGoogleSlidesPreview(force = false) {
    if (!canPreviewGoogleSlides()) return
    const slide = liveSlide
    const navigationRevision = previewNavigationRevision
    readingGoogleSlidesPreview = true
    try {
      const image = get('google-slides-preview')
      const result = await window.electronAPI.getGoogleSlidesPreview(image.hasAttribute('src'), force)
      if (slide !== liveSlide || navigationRevision !== previewNavigationRevision) return
      if (!result?.ok || (!result.image && !result.unchanged)) throw new Error(result?.error || t('google.noImage'))
      previewRetryAt = 0
      if (result.unchanged) {
        image.hidden = false
        googleSlidesPreviewStatus('')
        return
      }
      if (image.getAttribute('src') !== result.image) image.src = result.image
      image.hidden = false
      googleSlidesPreviewStatus('')
    } catch (error) {
      if (slide !== liveSlide || navigationRevision !== previewNavigationRevision) return
      const image = get('google-slides-preview')
      if (!image.hasAttribute('src')) image.hidden = true
      googleSlidesPreviewStatus(previewNavigationPolls > 0 && !image.hasAttribute('src')
        ? 'google.waiting' : 'google.previewUnavailable', { error: error.message })
      previewRetryAt = Date.now() + (previewNavigationPolls > 0 ? 150 : 5000)
    } finally {
      readingGoogleSlidesPreview = false
      if (previewRefreshPending) {
        previewRefreshPending = false
        const pendingForce = previewRefreshForce
        previewRefreshForce = false
        scheduleGoogleSlidesPreview(0, pendingForce)
      } else if (previewNavigationPolls > 0 && slide === liveSlide) {
        previewNavigationPolls--
        scheduleGoogleSlidesPreview(150, true)
      } else if (previewRetryAt) scheduleGoogleSlidesPreview()
      else scheduleGoogleSlidesPreview(previewFallbackDelay, true)
    }
  }
  window.electronAPI?.onGoogleSlidesPreviewReady?.(() => {
    if (!googleSlidesDeck(liveSlide)) return
    previewRetryAt = 0
    previewNavigationRevision++
    previewNavigationPolls = 6
    scheduleGoogleSlidesPreview(0, true)
  })
  function updateGoogleSlidesPanel() {
    const liveDeck = googleSlidesDeck(liveSlide)
    get('google-slides-controls').hidden = !liveDeck
    if (liveDeck) {
      i18n.setText(get('google-slides-help'), 'live.showing', { label: labelFor(liveSlide.type) })
    }
    updateGoogleSlidesButtons()
  }
  let googleSlideNumberTimer = null
  function updateGoogleSlidesButtons() {
    const disabled = Boolean(pendingOutput) || !googleSlidesDeck(liveSlide)
    if (disabled) {
      clearTimeout(googleSlideNumberTimer)
      googleSlideNumberTimer = null
    }
    for (const direction of ['previous', 'next']) {
      const button = get(`google-slides-${direction}`)
      if (button.disabled !== disabled) button.disabled = disabled
    }
    get('google-slides-number').disabled = disabled
    get('google-slides-go').disabled = disabled
  }
  function navigateGoogleSlides(direction) {
    clearTimeout(googleSlideNumberTimer)
    googleSlideNumberTimer = null
    if (pendingOutput || !googleSlidesDeck(liveSlide)) return Promise.resolve({ ok: false, error: t('google.notAccepted') })
    const notice = get('google-slides-status')
    if (!window.electronAPI?.stepGoogleSlides) {
      i18n.setText(notice, 'google.needElectron')
      return Promise.resolve({ ok: false, error: t('google.needElectron') })
    }
    // Keep keyboard focus and click order, but never forward old clicks to a new deck.
    const slide = liveSlide
    googleSlidesSteps = googleSlidesSteps.then(async () => {
      if (pendingOutput || slide !== liveSlide) return { ok: false, error: t('google.notAccepted') }
      i18n.setText(notice, '')
      try {
        const result = await window.electronAPI.stepGoogleSlides(direction)
        if (slide !== liveSlide) return { ok: false, error: t('google.notAccepted') }
        if (!result?.ok) throw new Error(result?.error || t('google.notAccepted'))
        previewRetryAt = 0
        previewNavigationRevision++
        previewNavigationPolls = 6
        scheduleGoogleSlidesPreview(80, true)
        return { ok: true }
      } catch (error) {
        if (slide === liveSlide) i18n.setText(notice, 'google.navigateFailed', { error: error.message })
        return { ok: false, error: error.message }
      }
    })
    return googleSlidesSteps
  }
  for (const direction of ['previous', 'next']) {
    get(`google-slides-${direction}`).addEventListener('click', () => navigateGoogleSlides(direction))
  }
  function goToGoogleSlide() {
    clearTimeout(googleSlideNumberTimer)
    googleSlideNumberTimer = null
    const input = get('google-slides-number')
    if (input.disabled) return
    const number = Number(input.value)
    if (!Number.isSafeInteger(number) || number < 1) {
      i18n.setText(get('google-slides-status'), 'google.invalidSlide')
      input.setAttribute('aria-invalid', 'true')
      return
    }
    input.removeAttribute('aria-invalid')
    navigateGoogleSlides(number)
  }
  get('google-slides-go').addEventListener('click', goToGoogleSlide)
  get('google-slides-number').addEventListener('input', () => {
    clearTimeout(googleSlideNumberTimer)
    const slide = liveSlide
    googleSlideNumberTimer = setTimeout(() => {
      googleSlideNumberTimer = null
      if (slide === liveSlide && !pendingOutput) goToGoogleSlide()
    }, 400)
  })
  get('google-slides-number').addEventListener('keydown', event => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    goToGoogleSlide()
  })
  try {
    if (!profile.ok) throw new Error('Settings are unavailable')
    const saved = profile.controls
    if (saved) {
      for (const id of fieldsBySlide.keys()) {
        if (saved.drafts[id]) {
          const draft = { ...saved.drafts[id], type: id }
          drafts[id] = presentation.normalize(presentation.migrateLabelColors(draft, saved.labelColorVersion), i18n.slideLanguage)
        }
      }
      if (fieldsBySlide.has(saved.currentType)) currentType = saved.currentType
      const previousDraft = saved.drafts[currentType] || saved.drafts.service || saved.drafts.bible
      for (const key of sharedKeys) {
        if (typeof saved.shared?.[key] === typeof shared[key]) shared[key] = saved.shared[key]
        else if (typeof previousDraft?.[key] === typeof shared[key]) shared[key] = previousDraft[key]
      }
      for (const key of ['autofill', 'showHymnTitles', 'matchHymnTitleSize', 'autoFitTitles', 'scheduleEnabled']) {
        if (typeof saved.settings?.[key] === 'boolean') settings[key] = saved.settings[key]
      }
      for (const key of Object.values(hymnLimits)) {
        if (Number.isSafeInteger(saved.settings?.[key]) && saved.settings[key] >= 1) settings[key] = saved.settings[key]
      }
      if (saved.settings?.serviceSchedule !== undefined) {
        if (!presentation.validServiceSchedule(saved.settings.serviceSchedule)) throw new Error('Invalid saved service schedule')
        settings.serviceSchedule = saved.settings.serviceSchedule.map(entry => ({ ...entry }))
      }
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
    storageError = 'storage.restoreFailed'
    draftSaveFailed = true
  }
  if (currentType === 'service' || hiddenSlides.has(currentType)) currentType = 'bible'
  const slideIcons = {
    pdf: ['M6 3h8l4 4v14H6z', 'M14 3v5h4M9 12h6M9 16h6'],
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
  function appendSlidePicker(id, output) {
    const blank = id === 'blank'
    const label = labelFor(id)
    if (catalog.canStyle(id)) get('style-slide').add(new Option(label, id))
    const card = document.createElement('label')
    card.className = 'slide-picker-card'
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = 'slide-type'
    radio.value = id
    radio.checked = id === currentType
    const icon = lineIcon(slideIcons[id] || slideIcons.service)
    const caption = document.createElement('span')
    caption.textContent = label
    card.append(radio, icon, caption)
    if (presentation.isCustomSlide(id)) {
      radio.setAttribute('aria-label', label)
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'slide-delete'
      remove.textContent = '×'
      remove.title = t('editor.deleteSlide', { label })
      remove.setAttribute('aria-label', remove.title)
      remove.addEventListener('click', event => {
        event.preventDefault()
        event.stopPropagation()
        deleteCustomSlide(id)
      })
      card.appendChild(remove)
    }
    if (!['service', 'blank'].includes(id)) get('slide-type-first').appendChild(card)
    const show = document.createElement('button')
    show.type = 'button'
    show.className = 'slide-picker-card output-slide-card'
    if (blank) show.classList.add('output-slide-blank')
    show.dataset.slide = id
    show.setAttribute('aria-pressed', 'false')
    const state = document.createElement('span')
    state.className = 'output-slide-state'
    i18n.setText(state, '')
    show.append(icon.cloneNode(true), caption.cloneNode(true), state)
    if (!blank && id !== 'welcome') {
      const prepare = () => requestIdleCallback(() => {
        if (!show.isConnected || !show.matches(':hover, :focus-visible')) return
        fitsProjector(presentation.slideForOutput(slideDraft(id), drafts.service))
      })
      show.addEventListener('pointerenter', prepare)
      show.addEventListener('focus', prepare)
    }
    show.addEventListener('click', () => {
      if (pendingOutputOrder) return
      if (blank) return broadcast({ type: 'blank' })
      broadcast(slideDraft(id))
    })
    if (!blank) {
      show.addEventListener('dragstart', event => {
        if (!pendingOutputOrder || applyingOutputOrder) return event.preventDefault()
        outputDragPreview.cancelAnimations()
        draggedOutputSlide = id
        orderBeforeDrag = [...pendingOutputOrder]
        outputDropAccepted = false
        show.classList.add('output-dragging')
        measureOutputDragBounds()
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', id)
        }
      })
      show.addEventListener('dragend', () => {
        if (pendingOutputOrder && !outputDropAccepted && orderBeforeDrag) pendingOutputOrder = orderBeforeDrag
        const moved = draggedOutputSlide
        draggedOutputSlide = null
        orderBeforeDrag = null
        show.classList.remove('output-dragging')
        outputDragPreview.clear()
        arrangeOutputSlides()
        if (pendingOutputOrder && outputDropAccepted && moved) announceOutputPosition(moved)
        outputDropAccepted = false
      })
      show.addEventListener('keydown', event => {
        if (!pendingOutputOrder || applyingOutputOrder) return
        const direction = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1
          : ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : 0
        if (!direction) return
        event.preventDefault()
        const visible = pendingOutputOrder.filter(id => !hiddenSlides.has(id))
        pendingOutputOrder = presentation.moveOutputSlide(pendingOutputOrder, visible, id, direction)
        arrangeOutputSlides()
        show.focus()
        announceOutputPosition(id)
      })
    }
    output.appendChild(show)
  }
  function renderSlidePickers() {
    const styleType = get('style-slide').value
    const styleElement = get('style-element').value
    for (const id of ['style-slide', 'slide-type-first', 'slide-type-rest']) get(id).replaceChildren()
    if (pendingOutputOrder) pendingOutputOrder = presentation.normalizeOutputOrder(pendingOutputOrder, catalog.outputOrder)
    const output = get('output-slides')
    const list = document.createElement('div')
    list.className = 'output-slide-list'
    output.replaceChildren(list)
    for (const id of fieldsBySlide.keys()) if (!hiddenSlides.has(id)) appendSlidePicker(id, list)
    appendSlidePicker('blank', output)
    arrangeOutputSlides()
    updateOutputReorderMode()
    editorSlideOrder.refresh()
    arrangeEditorSlides(editorSlideOrder.order())
    const nextStyleType = catalog.styleTarget(styleType, currentType)
    selectStyleSlide(nextStyleType, nextStyleType === styleType ? styleElement : '')
    if (liveSlide) paintLive()
  }
  function arrangeOutputSlides() {
    const list = get('output-slides').querySelector('.output-slide-list')
    const cards = new Map(Array.from(list.children, card => [card.dataset.slide, card]))
    for (const id of pendingOutputOrder ?? catalog.outputOrder) {
      const card = cards.get(id)
      if (card) {
        card.style.removeProperty('order')
        list.appendChild(card)
      }
    }
    get('output-slides').querySelector('.output-slide-blank').style.removeProperty('order')
  }
  function previewOutputOrder() {
    outputDragPreview.preview(pendingOutputOrder, draggedOutputSlide)
  }
  function measureOutputDragBounds() {
    return outputDragPreview.measure()
  }
  function outputDragTarget(event) {
    return outputDragPreview.target(event)
  }
  function announceOutputPosition(id) {
    const visible = pendingOutputOrder.filter(slideId => !hiddenSlides.has(slideId))
    i18n.setText(get('output-reorder-position'), 'output.position', {
      label: labelFor(id), position: visible.indexOf(id) + 1, total: visible.length
    })
  }
  function updateOutputReorderMode() {
    const active = pendingOutputOrder !== null
    const output = get('output-slides')
    output.classList.toggle('output-reordering', active)
    get('output-reorder').setAttribute('aria-pressed', String(active))
    get('output-reorder').hidden = active
    get('output-reorder-actions').hidden = !active
    get('output-reorder-apply').disabled = applyingOutputOrder
    get('output-reorder-cancel').disabled = applyingOutputOrder
    output.querySelectorAll('.output-slide-card').forEach(card => {
      const blank = card.dataset.slide === 'blank'
      const label = card.querySelector('span').textContent
      card.setAttribute('aria-label', t(active && !blank ? 'output.reorderSlide' : 'output.showSlide', { label }))
      card.draggable = active && !blank && !applyingOutputOrder
      card.disabled = applyingOutputOrder || (active && blank)
      if (active && !blank) card.setAttribute('aria-describedby', 'output-reorder-help')
      else card.removeAttribute('aria-describedby')
    })
  }
  function updateCustomSlideLabel(id, label) {
    const radio = get('slideType').querySelector(`input[value="${id}"]`)
    const card = radio.closest('.slide-picker-card')
    radio.setAttribute('aria-label', label)
    card.querySelector('span').textContent = label
    const remove = card.querySelector('.slide-delete')
    remove.title = t('editor.deleteSlide', { label })
    remove.setAttribute('aria-label', remove.title)
    const output = get('output-slides').querySelector(`button[data-slide="${id}"]`)
    output.setAttribute('aria-label', t(pendingOutputOrder ? 'output.reorderSlide' : 'output.showSlide', { label }))
    output.querySelector('span').textContent = label
    get('style-slide').querySelector(`option[value="${id}"]`).textContent = label
    i18n.setText(get('editor-title'), 'editor.titleFor', { label })
    if (liveType === id) paintLive()
  }
  function splitEditorSlideRows() {
    const first = get('slide-type-first')
    if (get('slideType').classList.contains('editor-reordering')) return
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
  function arrangeEditorSlides(order) {
    const first = get('slide-type-first')
    const cards = new Map([...get('slideType').querySelectorAll('.slide-picker-card')]
      .map(card => [card.querySelector('input').value, card]))
    const focused = document.activeElement
    for (const id of order) {
      if (cards.has(id)) first.appendChild(cards.get(id))
    }
    splitEditorSlideRows()
    if (get('slideType').contains(focused) && focused !== document.activeElement) focused.focus({ preventScroll: true })
  }
  const layoutThumbnails = {
    one: [[6, 13, 48, 3], [6, 18, 40, 3], [6, 25, 48, 3], [6, 30, 34, 3]],
    centered: [[6, 13, 48, 3], [10, 18, 40, 3], [6, 25, 48, 3], [13, 30, 34, 3]],
    two: [[6, 13, 22, 3], [6, 18, 18, 3], [6, 23, 22, 3], [32, 13, 22, 3], [32, 18, 18, 3], [32, 23, 22, 3]],
    'wide-left': [[6, 13, 30, 3], [6, 18, 26, 3], [6, 23, 30, 3], [40, 13, 14, 3], [40, 18, 11, 3], [40, 23, 14, 3]],
    'wide-right': [[6, 13, 14, 3], [6, 18, 11, 3], [6, 23, 14, 3], [24, 13, 30, 3], [24, 18, 26, 3], [24, 23, 30, 3]]
  }
  function syncContentFields() {
    const layout = presentation.layouts.find(item => item.id === get('layout').value)
    get('bodyZh').closest('[data-field]').hidden = !fieldsBySlide.get(currentType).includes('bodyZh') ||
      (presentation.isCustomSlide(currentType) && layout?.columns === 1)
  }
  function changeContentLayout(input, value) {
    const draft = drafts[currentType]
    if (draft.styleBodyZhColor === presentation.defaultBodyZhColor(currentType, input.value)) {
      draft.styleBodyZhColor = presentation.defaultBodyZhColor(currentType, value)
    }
    input.value = value
    syncContentFields()
    update()
    if (get('style-slide').value === currentType && get('style-element').value === 'styleBodyZh') showTextFormatting()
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
  function welcomeChoiceThumbnail(key, value) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 60 36')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('focusable', 'false')
    function shape(tag, attributes) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [name, attribute] of Object.entries(attributes)) node.setAttribute(name, attribute)
      svg.appendChild(node)
    }
    shape('rect', { x: 0.5, y: 0.5, width: 59, height: 35, rx: 2, class: 'layout-frame' })
    if (key === 'welcomeLayout') {
      const centered = value === 'centered'
      shape('rect', centered
        ? { x: 1, y: 1, width: 58, height: 10, class: 'welcome-choice-header' }
        : { x: 1, y: 1, width: 20, height: 34, class: 'welcome-choice-header' })
      const x = centered ? 30 : 40
      shape('rect', { x: 4, y: 4, width: 8, height: 3, rx: 1, class: 'layout-title' })
      shape('rect', { x: centered ? 22 : 4, y: centered ? 5 : 15, width: centered ? 16 : 14, height: 2, rx: 1, class: 'layout-text' })
      shape('rect', { x: x - 11, y: centered ? 17 : 12, width: 22, height: 4, rx: 1, class: 'welcome-choice-time' })
      shape('rect', { x: x - 9, y: centered ? 25 : 21, width: 18, height: 2, rx: 1, class: 'layout-text' })
    } else {
      const showTime = value !== 'date-only'
      const showDate = value !== 'time-only'
      const timeY = showDate ? (value === 'date-time' ? 23 : 12) : 18
      const dateY = showTime ? (value === 'date-time' ? 12 : 23) : 18
      if (showTime) {
        shape('circle', { cx: 30, cy: timeY, r: 6, class: 'welcome-choice-symbol' })
        shape('path', { d: `M30 ${timeY - 4}v4l3 2`, class: 'welcome-choice-symbol' })
      }
      if (showDate) {
        shape('rect', { x: 24, y: dateY - 5, width: 12, height: 10, rx: 1, class: 'welcome-choice-symbol' })
        shape('path', { d: `M24 ${dateY - 2}h12 M27 ${dateY - 7}v4 M33 ${dateY - 7}v4`, class: 'welcome-choice-symbol' })
      }
    }
    return svg
  }
  const editors = {}
  for (const [key, [kind, hasPlaceholder]] of Object.entries(definitions)) {
    if (kind === 'textarea') {
      editors[key] = window.createSlideEditor(get('slide-fields'), key, update)
      if (hasPlaceholder) i18n.setAttribute(get(key), 'placeholder', `placeholders.${key}`)
      continue
    }
    if (kind === 'choice') {
      const isLayout = key === 'layout'
      const group = document.createElement('div')
      group.className = 'control-field'
      group.dataset.field = key
      group.setAttribute('role', 'radiogroup')
      group.setAttribute('aria-labelledby', `${key}-caption`)
      const text = document.createElement('span')
      text.id = `${key}-caption`
      i18n.setText(text, `fields.${key}`)
      const input = document.createElement('input')
      input.type = 'hidden'
      input.id = key
      const choices = document.createElement('div')
      choices.className = isLayout ? 'layout-choices' : 'layout-choices welcome-choices'
      for (const [value, phrase] of choiceOptions[key]) {
        const choice = document.createElement('label')
        choice.className = 'layout-choice'
        const radio = document.createElement('input')
        radio.type = 'radio'
        radio.name = `${key}-choice`
        radio.value = value
        const name = document.createElement('span')
        i18n.setText(name, phrase)
        if (isLayout) {
          i18n.setAttribute(radio, 'aria-label', `layouts.${value}`)
          i18n.setAttribute(choice, 'title', `layouts.${value}`)
          name.setAttribute('aria-hidden', 'true')
          radio.addEventListener('change', () => changeContentLayout(input, value))
        } else {
          radio.addEventListener('change', () => {
            input.value = value
            update()
            saveWelcomePreference(key, value)
          })
        }
        choice.append(radio, isLayout ? layoutThumbnail(value) : welcomeChoiceThumbnail(key, value), name)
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
    i18n.setText(text, `fields.${key}`)
    label.appendChild(text)
    const input = document.createElement('input')
    input.id = key
    input.type = kind
    if ([...titleKeys, 'customTitle'].includes(key)) window.steadySelection(input)
    if (hasPlaceholder) i18n.setAttribute(input, 'placeholder', `placeholders.${key}`)
    if (kind === 'text') input.maxLength = 200
    if (titleKeys.includes(key)) {
      i18n.setAttribute(input, 'title', 'placeholders.titleBreak')
      input.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || !event.shiftKey) return
        event.preventDefault()
        if (input.value.length >= input.maxLength) return
        input.setRangeText(presentation.titleBreak, input.selectionStart, input.selectionEnd, 'end')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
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
      i18n.setAttribute(suggestions, 'aria-label', `fields.${key}Suggestions`)
      label.appendChild(suggestions)
      input.autocomplete = 'off'
      input.setAttribute('role', 'combobox')
      input.setAttribute('aria-autocomplete', 'list')
      input.setAttribute('aria-controls', suggestions.id)
      input.setAttribute('aria-expanded', 'false')
    }
    if (sharedKeys.includes(key)) get('service-type-row').before(label)
    else get('slide-fields').appendChild(label)
    if (!bibleReferenceKeys.includes(key)) input.addEventListener('input', update)
    if ([...titleKeys, 'customTitle'].includes(key)) input.addEventListener('blur', () => {
      const trimmed = input.value.trim()
      if (trimmed !== input.value) {
        input.value = trimmed
        update()
      }
    })
  }
  const serviceLabel = document.createElement('div')
  serviceLabel.className = 'control-field'
  serviceLabel.style.position = 'relative'
  const serviceCaption = document.createElement('label')
  serviceCaption.htmlFor = 'serviceType'
  i18n.setText(serviceCaption, 'fields.serviceType')
  serviceLabel.appendChild(serviceCaption)
  const serviceInput = document.createElement('input')
  window.steadySelection(serviceInput)
  serviceInput.id = 'serviceType'
  serviceInput.maxLength = 100
  i18n.setAttribute(serviceInput, 'placeholder', 'placeholders.serviceType')
  serviceInput.autocomplete = 'off'
  serviceInput.setAttribute('role', 'combobox')
  serviceInput.setAttribute('aria-autocomplete', 'list')
  serviceInput.setAttribute('aria-controls', 'service-type-options')
  serviceInput.setAttribute('aria-expanded', 'false')
  const options = document.createElement('div')
  options.id = 'service-type-options'
  options.className = 'service-type-suggestions'
  options.setAttribute('role', 'listbox')
  i18n.setAttribute(options, 'aria-label', 'fields.serviceTypeSuggestions')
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
    const matches = window.ServiceTypes.labelsFor(i18n.slideLanguage).filter(label => label.toLowerCase().includes(query))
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
  get('showReminder').checked = shared.showReminder

  function gather() {
    const data = slideDraft(currentType)
    // Editors write into richText, which must not be shared with a saved draft.
    data.richText = { ...data.richText }
    const fields = fieldsBySlide.get(currentType)
    for (const [key, [kind]] of Object.entries(definitions)) {
      if (kind === 'textarea') {
        if (fields.includes(key)) editors[key].writeTo(data)
        continue
      }
      // The Bible Enter handler applies these directly to the draft.
      if (bibleReferenceKeys.includes(key)) continue
      const input = get(key)
      data[key] = kind === 'checkbox' ? input.checked : input.value
    }
    data.service = get('serviceType').value
    data.embedWebsite = presentation.supportsWebsite(currentType) && get('embedWebsite').checked
    data.websiteUrl = get('websiteUrl').value
    data.selectedHymn = get('selectedHymn').value
    data.showReminder = get('showReminder').checked
    return data
  }
  function slideDraft(type) {
    const data = { ...(drafts[type] || presentation.defaults(type)), ...shared, slideLanguage: i18n.slideLanguage, primaryLanguage: i18n.primaryLanguage }
    if (hymnLimits[type]) {
      data.maxHymns = settings[hymnLimits[type]]
      data.showHymnTitles = settings.showHymnTitles
    }
    if (type === 'bible') data.matchHymnTitleSize = settings.matchHymnTitleSize
    data.autoFitTitles = settings.autoFitTitles
    if (type === 'welcome') {
      data.serviceSchedule = settings.serviceSchedule
      data.scheduleEnabled = settings.scheduleEnabled
    }
    return data
  }
  function loadEditorDraft() {
    const data = presentation.normalize(slideDraft(currentType))
    drafts[currentType] = data
    shared = { ...shared, service: data.service }
    serviceInput.value = data.service
    return data
  }
  // A scheduled save is the newest state, so anything saved or compared next must build on it.
  function latestDrafts() {
    return scheduledSave?.drafts ?? pendingSave?.drafts ?? savedDrafts
  }
  function latestShared() {
    return scheduledSave?.shared ?? pendingSave?.shared ?? savedShared
  }
  function flushScheduledSave() {
    if (scheduledSave) save()
  }
  function scheduleSave(nextDrafts, nextShared) {
    scheduledSave = { drafts: nextDrafts, shared: nextShared }
    scheduledSaveTimer ??= setTimeout(flushScheduledSave, 300)
    scheduleDraftStatus()
  }
  function scheduleSlideSave(type, nextShared = shared) {
    scheduleSave({ ...latestDrafts(), [type]: { ...drafts[type], ...nextShared } }, nextShared)
  }
  function scheduleDraftPreview() {
    draftPreviewDirty = true
    if (draftPreviewTimer !== null) return
    draftPreviewTimer = setTimeout(() => {
      draftPreviewTimer = null
      preview()
    }, 50)
  }
  function scheduleAppearancePreview() {
    if (appearancePreviewFrame !== null) return
    appearancePreviewFrame = requestAnimationFrame(() => {
      appearancePreviewFrame = null
      previewAppearance()
    })
  }
  function createPreviewRefitter(frame, canvas, warning) {
    let pendingFrame = null
    const fit = () => {
      if (!frame.getClientRects().length || !canvas.children.length) return
      const fits = presentation.fit(canvas)
      i18n.setText(get(warning), fits ? '' : warning === 'layout-warning' ? 'preview.overflow' : 'appearance.fitWarning')
    }
    return (beforePaint = false) => {
      if (beforePaint === true) {
        if (pendingFrame !== null) cancelAnimationFrame(pendingFrame)
        pendingFrame = null
        fit()
        return
      }
      if (pendingFrame !== null) return
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = null
        fit()
      })
    }
  }
  function scheduleDraftStatus() {
    if (statusFrame !== null) return
    statusFrame = requestAnimationFrame(() => {
      statusFrame = null
      refreshDraftSaveStatus()
    })
  }
  function settingsSnapshot(nextDrafts, nextShared) {
    return {
      drafts: nextDrafts, shared: nextShared, currentType, settings, labelColorVersion: 2,
      ...catalog.snapshot(nextDrafts),
      language: i18n.language, slideLanguage: i18n.slideLanguage,
      primaryLanguage: i18n.primaryLanguage, secondaryLanguage: i18n.secondaryLanguage,
      panels: {
        editorExpanded: slideToggle.getAttribute('aria-expanded') === 'true',
        sidebarCollapsed: get('sidebar').hasAttribute('data-collapsed'),
        previewShape: get('preview-shape').value
      }
    }
  }
  function save(nextDrafts = latestDrafts(), nextShared = latestShared()) {
    clearTimeout(scheduledSaveTimer)
    scheduledSaveTimer = null
    scheduledSave = null
    if (storageError === 'storage.restoreFailed') {
      slideError(storageError)
      return Promise.resolve(false)
    }
    const snapshot = structuredClone(settingsSnapshot(nextDrafts, nextShared))
    const pending = { drafts: snapshot.drafts, shared: snapshot.shared }
    const currentRevision = ++saveRevision
    pendingSave = pending
    refreshDraftSaveStatus()
    let writing
    try {
      writing = profile.saveSnapshot ? profile.saveSnapshot(snapshot) : profile.save(snapshot)
    } catch (error) {
      writing = Promise.reject(error)
    }
    return writing.then(() => {
      if (currentRevision !== saveRevision) return true
      savedDrafts = snapshot.drafts
      savedShared = snapshot.shared
      savedSettings = snapshot.settings
      pendingSave = null
      if (draftSaveFailed) {
        if (get('slide-status-error').dataset.i18n === storageError) slideError()
        storageError = ''
        draftSaveFailed = false
      }
      refreshDraftSaveStatus()
      return true
    }).catch(error => {
      if (currentRevision === saveRevision) {
        draftSaveFailed = true
        console.error('Unable to save presentation drafts', error)
        storageError = 'storage.saveFailed'
        slideError(storageError)
        refreshDraftSaveStatus()
      }
      return false
    })
  }
  function saveSlide(type, nextShared = shared) {
    return save({ ...latestDrafts(), [type]: { ...drafts[type], ...nextShared } }, nextShared)
  }
  async function saveWelcomePreference(key, value) {
    const stored = latestDrafts()
    if (!await save({
      ...stored,
      welcome: { ...(stored.welcome || presentation.defaults('welcome')), [key]: value }
    }, latestShared())) return
    if (latestDrafts().welcome?.[key] !== value || liveType !== 'welcome') return
    const target = queuedLiveUpdate?.type === 'welcome' ? queuedLiveUpdate : pendingOutput ?? liveSlide
    if (target?.type === 'welcome') updateLiveDraft({ ...target, [key]: value })
  }
  function updateAppearance(type, key, input) {
    if (!input.validity.valid || (input.type === 'number' && input.value === '')) {
      input.setAttribute('aria-invalid', 'true')
      i18n.setText(get('style-status'), 'appearance.invalidSize')
      get('style-status').classList.add('error')
      return
    }
    input.removeAttribute('aria-invalid')
    i18n.setText(get('style-status'), '')
    get('style-status').classList.remove('error')
    const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value
    drafts[type] = { ...(drafts[type] || presentation.defaults(type)), [key]: value }
    if (type === 'prayer' && type === currentType) {
      editors.bodyEn.updatePrayerStyle(drafts[type])
      editors.bodyZh.updatePrayerStyle(drafts[type])
    }
    if (type === currentType) {
      readEditorDraft(false)
      scheduleDraftPreview()
    }
    else revision++
    if (savesAutomatically(type)) scheduleSlideSave(type, latestShared())
    else if (type === currentType) scheduleDraftStatus()
    scheduleAppearancePreview()
    if (storageError) {
      i18n.setText(get('style-status'), storageError)
      get('style-status').classList.add('error')
    }
  }
  function appearanceChoices(type, name, suffix, caption, value, boolean = false) {
    const emphasis = ['Bold', 'Italic', 'Underline'].includes(suffix)
    if (emphasis) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'appearance-emphasis'
      button.setAttribute('aria-label', t(caption))
      button.appendChild(lineIcon(appearanceIcons[suffix]))
      const input = document.createElement('input')
      input.type = boolean ? 'checkbox' : 'text'
      if (boolean) input.checked = value
      else input.value = value
      const sync = () => {
        const enabled = boolean ? input.checked : input.value === 'true'
        button.setAttribute('aria-pressed', String(enabled))
        button.title = `${t(caption)}: ${t(!boolean && input.value === '' ? 'appearance.slideDefault'
          : enabled ? 'appearance.on' : 'appearance.off')}`
      }
      button.addEventListener('click', () => {
        if (boolean) input.checked = !input.checked
        else input.value = input.value === 'true' ? 'false' : 'true'
        sync()
        updateAppearance(type, name, input)
      })
      sync()
      return button
    }
    const options = suffix === 'Align'
        ? [['left', 'appearance.left'], ['center', 'appearance.centre'], ['right', 'appearance.right']]
        : [['1', 'appearance.tight'], ['1.2', 'appearance.normal'], ['1.5', 'appearance.relaxed'], ['1.8', 'appearance.spacious']]
    if (!boolean) options.unshift(['', 'appearance.slideDefault'])
    const field = document.createElement('fieldset')
    field.className = 'control-field appearance-choice-field'
    const legend = document.createElement('legend')
    legend.textContent = t(caption)
    field.appendChild(legend)
    const group = document.createElement('div')
    group.className = 'appearance-choice-buttons'
    group.classList.add('appearance-choice-grid')
    if (suffix === 'Align') group.classList.add('appearance-alignment-buttons')
    const input = document.createElement('input')
    input.type = boolean ? 'checkbox' : 'text'
    if (boolean) input.checked = value
    else input.value = value
    const buttons = []
    const sync = () => {
      for (const [button, option] of buttons) {
        button.setAttribute('aria-pressed', String(option === (boolean ? String(input.checked) : input.value)))
      }
    }
    for (const [option, phrase] of options) {
      const button = document.createElement('button')
      button.type = 'button'
      button.title = `${t(caption)}: ${t(phrase)}`
      if (option === '') button.appendChild(lineIcon(['M4 10a8 8 0 1 1 1 8M4 4v6h6']))
      else if (suffix === 'Align') {
        const paths = {
          left: ['M4 5h16M4 10h10M4 15h16M4 20h10'],
          center: ['M4 5h16M7 10h10M4 15h16M7 20h10'],
          right: ['M4 5h16M10 10h10M4 15h16M10 20h10']
        }
        button.appendChild(lineIcon(paths[option]))
      } else if (appearanceIcons[suffix]) button.appendChild(lineIcon(appearanceIcons[suffix]))
      const text = document.createElement('span')
      text.textContent = t(phrase)
      button.appendChild(text)
      button.addEventListener('click', () => {
        if (boolean) input.checked = option === 'true'
        else input.value = option
        sync()
        updateAppearance(type, name, input)
      })
      buttons.push([button, option])
      group.appendChild(button)
    }
    sync()
    field.appendChild(group)
    return field
  }
  function showTextFormatting() {
    const type = get('style-slide').value
    const prefix = get('style-element').value
    const communionPart = type === 'communion' && Object.hasOwn(presentation.communionParts, prefix)
    const container = get('text-formatting')
    container.replaceChildren()
    const spacing = get('appearance-spacing')
    spacing.replaceChildren()
    i18n.setText(get('style-status'), storageError)
    get('style-status').classList.toggle('error', Boolean(storageError))
    const data = presentation.normalize({ ...(drafts[type] || {}), type })
    for (const [suffix, caption, kind] of textAppearanceFields) {
      const name = `${prefix}${suffix}`
      if (['Align', 'Bold', 'Italic', 'Underline', 'LineSpacing'].includes(suffix)) {
        const target = suffix === 'LineSpacing' ? spacing : container
        target.appendChild(appearanceChoices(type, name, suffix, caption, data[name],
          communionPart && ['Bold', 'Italic', 'Underline'].includes(suffix)))
        continue
      }
      const field = document.createElement(kind === 'number' ? 'div' : 'label')
      field.className = 'control-field'
      const label = document.createElement('span')
      label.className = 'appearance-label'
      if (appearanceIcons[suffix]) label.appendChild(lineIcon(appearanceIcons[suffix]))
      label.append(t(caption))
      const input = document.createElement(kind === 'select' ? 'select' : 'input')
      input.setAttribute('aria-label', t(caption))
      if (kind === 'select') {
        if (suffix === 'Font') addFontOptions(input, !communionPart)
      } else input.type = kind
      input.value = data[name]
      if (kind === 'number') { input.min = '50'; input.max = '200'; input.step = communionPart ? '5' : '1' }
      if (suffix === 'LetterSpacing') { input.min = '-2'; input.max = '10'; input.step = '0.5' }
      field.appendChild(label)
      if (kind === 'number') {
        const stepper = document.createElement('div')
        stepper.className = 'appearance-stepper'
        for (const direction of [-1, 1]) {
          const button = document.createElement('button')
          button.type = 'button'
          button.setAttribute('aria-label', `${t(direction < 0 ? 'appearance.decrease' : 'appearance.increase')}: ${t(caption)}`)
          button.title = button.getAttribute('aria-label')
          button.textContent = direction < 0 ? '-' : '+'
          button.addEventListener('click', event => {
            event.preventDefault()
            if (direction < 0) input.stepDown()
            else input.stepUp()
            updateAppearance(type, name, input)
          })
          stepper.appendChild(button)
          if (direction < 0) stepper.appendChild(input)
        }
        field.appendChild(stepper)
      } else field.appendChild(input)
      input.addEventListener('input', () => updateAppearance(type, name, input))
      const target = suffix === 'LetterSpacing' ? spacing : container
      target.appendChild(field)
    }
  }
  function selectStyleSlide(type, element = '') {
    get('style-slide').value = type
    const elements = get('style-element')
    elements.replaceChildren()
    for (const { key } of presentation.styleFieldsFor(type)) elements.add(new Option(t(styleFieldPhrase(type, key)), `style${key}`))
    if (type === 'communion') {
      for (const part of Object.keys(presentation.communionParts)) elements.add(new Option(t(`communionParts.${part}`), part))
    }
    if (element && Array.from(elements.options).some(option => option.value === element)) elements.value = element
    showTextFormatting()
    scheduleAppearancePreview()
  }
  function previewAppearance() {
    const frame = get('appearance-frame')
    if (!frame.getClientRects().length) return
    const type = get('style-slide').value
    const data = slideDraft(type)
    const canvas = get('appearance-slide')
    presentation.render(canvas, { ...data, embedWebsite: false })
    i18n.setText(get('appearance-fit-warning'), presentation.fit(canvas) ? '' : 'appearance.fitWarning')
  }
  get('style-slide').addEventListener('change', event => selectStyleSlide(event.target.value))
  get('style-element').addEventListener('change', showTextFormatting)
  get('reset-style-element').addEventListener('click', () => {
    const type = get('style-slide').value
    const prefix = get('style-element').value
    const defaults = presentation.defaults(type)
    const changes = Object.fromEntries(textAppearanceFields.map(([suffix]) => `${prefix}${suffix}`)
      .filter(key => Object.hasOwn(defaults, key)).map(key => [key, defaults[key]]))
    drafts[type] = { ...(drafts[type] || defaults), ...changes }
    if (type === 'prayer' && type === currentType) {
      editors.bodyEn.updatePrayerStyle(drafts[type])
      editors.bodyZh.updatePrayerStyle(drafts[type])
    }
    if (type === currentType) {
      readEditorDraft(false)
      scheduleDraftPreview()
    } else revision++
    if (savesAutomatically(type)) scheduleSlideSave(type, latestShared())
    else if (type === currentType) scheduleDraftStatus()
    showTextFormatting()
    scheduleAppearancePreview()
  })
  function preview() {
    const data = presentation.slideForOutput(slideDraft(currentType), drafts.service)
    const deck = googleSlidesDeck(data)
    const youtube = data.embedWebsite && presentation.youtubeURL(data.websiteUrl)
    selectYouTubeEditor(data)
    const previewSection = get('draft-preview')
    const canvas = get('preview-slide')
    if (googlePanelMoved !== Boolean(deck)) {
      googlePanelMoved = Boolean(deck)
      if (deck) {
        get('editor-slide-picker').after(get('google-slides-controls'))
      } else {
        previewSection.after(get('google-slides-controls'))
      }
    }
    previewSection.hidden = Boolean(deck || youtube)
    if (deck || youtube) {
      canvas.replaceChildren()
      draftPreviewDirty = false
      return true
    }

    if (!previewSection.getClientRects().length) {
      draftPreviewDirty = true
      return true
    }

    presentation.render(canvas, data)
    draftPreviewDirty = false
    const fits = presentation.fit(canvas)
    i18n.setText(get('layout-warning'), fits ? '' : 'preview.overflow')
    return fits
  }
  function configureWebsite() {
    const supported = presentation.supportsWebsite(currentType)
    const embedded = supported && get('embedWebsite').checked
    get('schedule-section').hidden = currentType !== 'welcome'
    get('slide-update-actions').hidden = embedded || savesAutomatically(currentType) || currentType === 'pdf'
    get('website-controls').hidden = !supported
    get('website-options').hidden = !embedded
    get('websiteUrl').required = embedded
    get('slide-fields').hidden = embedded || currentType === 'pdf'
    get('pdf-controls').hidden = currentType !== 'pdf'
    get('hymn-plan-editor').hidden = embedded || !hymnLimits[currentType]
  }
  function readEditorDraft(updatePreview = true) {
    revision++
    const data = gather()
    const previousTitle = drafts[currentType]?.customTitle
    drafts[currentType] = data
    shared = Object.fromEntries(sharedKeys.map(key => [key, data[key]]))
    configureWebsite()
    if (presentation.isCustomSlide(currentType) && data.customTitle.trim() !== previousTitle?.trim()) {
      updateCustomSlideLabel(currentType, labelFor(currentType))
    }
    return { data, fits: updatePreview ? preview() : undefined }
  }
  function update() {
    slideError(storageError)
    const previousShared = shared
    const { data } = readEditorDraft(false)
    scheduleDraftPreview()
    const changedShared = sharedKeys.filter(key => previousShared[key] !== shared[key])
    const automatic = savesAutomatically(data.type)
    if (automatic) scheduleSlideSave(data.type)
    else if (changedShared.length) {
      scheduleSave(latestDrafts(), {
        ...latestShared(), ...Object.fromEntries(changedShared.map(key => [key, shared[key]]))
      })
    } else {
      scheduleDraftStatus()
    }
    if (automatic && liveType === data.type) updateLiveDraft(data)
    else if (changedShared.length && liveType && sharedChangesAffectSlide(liveType, changedShared)) {
      updateLiveDraft(presentation.normalize({ ...(latestDrafts()[liveType] || presentation.defaults(liveType)), ...latestShared(),
        autoFitTitles: settings.autoFitTitles, ...(liveType === 'bible' && { matchHymnTitleSize: settings.matchHymnTitleSize }) }))
    }
  }
  function updateHymnPlan() {
    slideError(storageError)
    const { data } = readEditorDraft(false)
    scheduleDraftPreview()
    const { type, hymnNumbers, selectedHymn, maxHymns } = data
    const plan = { hymnNumbers, selectedHymn, maxHymns }
    // A hymn change must not save or project unfinished Bread and Cup edits.
    const automatic = savesAutomatically(type)
    if (automatic) scheduleSlideSave(type)
    else {
      const base = latestDrafts()
      scheduleSave({ ...base, [type]: { ...(base[type] || presentation.defaults(type)), ...plan } }, latestShared())
    }

    if (queuedOutput?.type === type) {
      queuedOutput = { ...queuedOutput, ...plan }
    } else if ((pendingOutput?.type ?? liveType) === type) {
      const target = queuedLiveUpdate?.type === type ? queuedLiveUpdate : pendingOutput ?? liveSlide
      if (!target.embedWebsite) updateLiveDraft(automatic ? data : { ...target, ...plan })
    }
  }
  function sharedChangesAffectSlide(type, keys) {
    if (keys.some(key => titleKeys.includes(key)) && ['service', 'hymns', 'bible'].includes(type)) return true
    return keys.includes('service') && !presentation.isCustomSlide(type) &&
      !['welcome', 'blank', 'pdf', 'devices', 'requests', 'announcements', 'prayer', 'times', 'communion'].includes(type)
  }
  function updateWebsite() {
    slideError(storageError)
    const data = readEditorDraft(false).data
    const { type, embedWebsite, websiteUrl } = data
    selectYouTubeEditor(data)
    scheduleDraftPreview()
    const base = latestDrafts()
    const saved = base[type] || presentation.defaults(type)
    scheduleSave({ ...base, [type]: { ...saved, embedWebsite, websiteUrl } }, latestShared())
  }
  function updateLiveDraft(data) {
    if (pendingOutput) {
      queuedLiveUpdate = data
    } else {
      broadcast(data, { fromEditor: true })
    }
  }
  get('reset-sermon').addEventListener('click', () => {
    if (!window.confirm(t('editor.resetConfirm'))) return

    for (const key of titleKeys) get(key).value = ''
    serviceInput.value = ''
    closeServiceSuggestions()
    const resetDrafts = { ...latestDrafts() }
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
    if (currentType === 'hymns') window.hymnPlanController.setPlan('', '')
    queuedLiveUpdate = null
    slideError(storageError)
    readEditorDraft()
    save(resetDrafts, { ...latestShared(), englishTitle: '', chineseTitle: '', service: '' })
  })
  function selectSlide(persist = true) {
    revision++
    updateSaveButton()
    const fields = fieldsBySlide.get(currentType)
    const choice = get('slideType').querySelector(`input[value="${currentType}"]`)
    if (choice) choice.checked = true
    i18n.setText(get('editor-title'), 'editor.titleFor', { label: labelFor(currentType) })
    const data = loadEditorDraft()
    const custom = presentation.isCustomSlide(currentType)
    i18n.setAttribute(get('bodyZh'), 'placeholder', custom ? 'placeholders.bodyEn' : 'placeholders.bodyZh')
    for (const [key, [kind]] of Object.entries(definitions)) {
      const input = get(key)
      if (kind === 'textarea') {
        if (fields.includes(key)) editors[key].load(data)
      }
      else if (kind === 'checkbox') input.checked = data[key]
      else input.value = data[key] ?? ''
      if (kind === 'choice') {
        document.querySelectorAll(`input[name="${key}-choice"]`).forEach(radio => { radio.checked = radio.value === input.value })
      }
      input.closest('[data-field]').hidden = !sharedKeys.includes(key) && !fields.includes(key)
      if (key === 'bodyEn' || key === 'bodyZh') {
        i18n.setText(input.closest('[data-field]').querySelector('span'), custom
          ? (key === 'bodyEn' ? 'fields.mainContent' : 'fields.additionalContent')
          : `fields.${key}`)
      }
    }
    syncContentFields()
    get('embedWebsite').checked = data.embedWebsite
    get('websiteUrl').value = data.websiteUrl
    get('hymnNumbers').closest('[data-field]').hidden = true
    window.hymnPlanController.setPlan(data.hymnNumbers, data.selectedHymn)
    configureWebsite()
    slideError(storageError)
    if (persist) save()
    else refreshDraftSaveStatus()
    if (catalog.canStyle(currentType)) selectStyleSlide(currentType)
    pdfEditor?.select()
    preview()
  }
  function fitsProjector(data) {
    if (data.type === 'blank' || data.type === 'pdf' || data.embedWebsite) return true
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
  async function broadcast(payload, { fromEditor = false, automated = false } = {}) {
    if (pendingOutput) {
      if (automated) return
      queuedOutput = payload.type === pendingOutput.type && payload.type !== 'pdf' ? null : payload
      return
    }
    const data = presentation.slideForOutput({ ...payload, slideLanguage: i18n.slideLanguage, primaryLanguage: i18n.primaryLanguage }, drafts.service)
    const selectedType = payload.type
    // Enter also moves between Bible fields when there is nothing new to project.
    if (fromEditor && selectedType === 'bible' && liveType === selectedType &&
        JSON.stringify(data) === JSON.stringify(liveSlide)) return
    const reportError = (key, params) => {
      if (fromEditor && currentType === selectedType) slideError(key, params)
      else outputStatus(key, params, true)
      return { ok: false, error: t(key, params) }
    }
    const isGoogleSlides = Boolean(googleSlidesDeck(data))
    if (data.embedWebsite && presentation.supportsWebsite(data.type)) {
      try {
        presentation.websiteURL(data.websiteUrl)
      } catch {
        return reportError(fromEditor ? 'output.notUpdated' : 'output.notShown', { error: t('output.invalidWebsite') })
      }
    }
    const overflow = !fitsProjector(data)
    if (!window.electronAPI?.sendVerse) {
      return reportError('output.unavailable')
    }
    pendingOutput = payload
    if (currentType === selectedType) slideError(storageError)
    updateGoogleSlidesButtons()
    updateYouTubePanel(true)
    const sentRevision = revision
    get('output-slides').setAttribute('aria-busy', 'true')
    try {
      if (data.type === 'pdf') {
        if (!data.pdfPath) throw new Error(t('pdf.noFile'))
        const metadata = await window.PDFPresenter.inspect(data.pdfPath, get('preview-slide'), data.pdfRevision)
        if (automated && (queuedOutput || hiddenSlides.has(selectedType))) return
        if (data.pdfPage > metadata.pages) throw new Error(t('pdf.invalidPage', { pages: metadata.pages }))
        data.pdfPages = metadata.pages
      }
      const result = await window.electronAPI.sendVerse(data, { selectedType, onlyIfLive: fromEditor, automated })
      if (!result?.ok) throw new Error(result?.error || t('output.notAccepted'))
      markLive(data, selectedType)
      if (overflow) outputStatus('output.overflowWarning')
      const draftChanged = revision !== sentRevision
      if (!fromEditor && !automated && !queuedOutput && isGoogleSlides && !draftChanged && !hiddenSlides.has(data.type)) {
        if (currentType !== data.type) {
          currentType = data.type
          selectSlide()
        }
        get('google-slides-title').focus()
      }
      return { ok: true }
    } catch (error) {
      console.error('Unable to update projector', error)
      return reportError(fromEditor ? 'output.updateFailed' : 'output.showFailed', { error: error.message })
    } finally {
      pendingOutput = null
      updateGoogleSlidesButtons()
      updateYouTubePanel()
      get('output-slides').removeAttribute('aria-busy')
      const nextOutput = queuedOutput
      queuedOutput = null
      const latestUpdate = queuedLiveUpdate
      queuedLiveUpdate = null
      if (nextOutput) broadcast(nextOutput)
      else if (latestUpdate && latestUpdate.type === liveType) broadcast(latestUpdate, { fromEditor: true })
    }
  }
  async function updateCurrentSlide(applyBibleInputs = true) {
    if (currentType === 'bible' && applyBibleInputs) {
      applyBibleInputsToDraft()
    }
    let draft
    if (!savesAutomatically(currentType)) {
      draft = readEditorDraft()
      const type = currentType
      const savedRevision = revision
      if (!await saveSlide(type)) return
      if (currentType !== type || revision !== savedRevision) return
      if (currentType !== liveType) return
    }
    if (!window.electronAPI?.sendVerse) {
      slideError('editor.openDesktop')
      return
    }
    if (liveType === null) {
      slideError('editor.projectorUnavailable')
      return
    }
    if (currentType !== liveType) return
    for (const input of document.querySelectorAll('#slide-fields input, #shared-fields input, #website-controls input')) {
      if (input.closest('#website-controls') && get('website-controls').hidden) continue
      if (input.id === 'websiteUrl' && !get('embedWebsite').checked) continue
      if (get('embedWebsite').checked && presentation.supportsWebsite(currentType) && input.closest('#slide-fields')) continue
      if (input.closest('[data-field]')?.hidden) continue
      if (!input.validity.valid) {
        const details = input.closest('details')
        if (details) details.open = true
        input.reportValidity()
        return
      }
    }
    if (!draft) preview()
    updateLiveDraft(draft?.data ?? slideDraft(currentType))
  }
  get('update-slide').addEventListener('click', updateCurrentSlide)
  get('output-slides').addEventListener('dragover', event => {
    if (!pendingOutputOrder || !draggedOutputSlide || applyingOutputOrder) return
    const target = outputDragTarget(event)
    if (!target && !event.target.closest('.output-slide-list')) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    const next = outputDragPreview.move(pendingOutputOrder, draggedOutputSlide, event, presentation)
    if (next === pendingOutputOrder) return
    pendingOutputOrder = next
    previewOutputOrder()
  })
  get('output-slides').addEventListener('drop', event => {
    if (!pendingOutputOrder || !draggedOutputSlide || applyingOutputOrder ||
        (!outputDragTarget(event) && !event.target.closest('.output-slide-list'))) return
    event.preventDefault()
    outputDropAccepted = true
  })
  get('output-reorder').addEventListener('click', () => {
    pendingOutputOrder = [...catalog.outputOrder]
    i18n.setText(get('output-reorder-status'), '')
    i18n.setText(get('output-reorder-position'), '')
    updateOutputReorderMode()
    get('output-reorder-apply').focus()
  })
  get('output-reorder-cancel').addEventListener('click', () => {
    pendingOutputOrder = null
    draggedOutputSlide = null
    outputDragPreview.clear()
    arrangeOutputSlides()
    updateOutputReorderMode()
    get('output-reorder').focus()
  })
  get('output-reorder-apply').addEventListener('click', async () => {
    if (!pendingOutputOrder || applyingOutputOrder) return
    const previous = catalog.outputOrder
    catalog.outputOrder = [...pendingOutputOrder]
    applyingOutputOrder = true
    updateOutputReorderMode()
    const saved = await save()
    applyingOutputOrder = false
    if (saved) {
      pendingOutputOrder = null
      draggedOutputSlide = null
      updateOutputReorderMode()
      get('output-reorder').focus()
    } else {
      catalog.outputOrder = previous
      updateOutputReorderMode()
      i18n.setText(get('output-reorder-status'), 'storage.saveFailed')
      get('output-reorder-apply').focus()
    }
  })
  for (const id of presentation.optionalSlides) {
    const label = document.createElement('label')
    label.className = 'control-field checkbox-field'
    const caption = document.createElement('span')
    i18n.setText(caption, `slides.${id}`)
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.checked = !hiddenSlides.has(id)
    label.append(input, caption)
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
  const slideToggle = get('slide-type-toggle')
  function setSlideListExpanded(expanded) {
    get('slide-type-more').inert = !expanded
    slideToggle.setAttribute('aria-expanded', String(expanded))
    i18n.setText(slideToggle, expanded ? 'editor.showLess' : 'editor.seeMore')
  }
  const panels = profile.controls?.panels
  if (typeof panels?.editorExpanded === 'boolean') setSlideListExpanded(panels.editorExpanded)
  if (Array.from(get('preview-shape').options).some(option => option.value === panels?.previewShape)) {
    get('preview-shape').value = panels.previewShape
  }
  slideToggle.addEventListener('click', () => {
    setSlideListExpanded(slideToggle.getAttribute('aria-expanded') !== 'true')
    if (slideToggle.getAttribute('aria-expanded') === 'true' && draftPreviewDirty) scheduleDraftPreview()
    save()
  })
  const editorSlideOrder = window.createEditorSlideOrder({
    document, presentation, i18n, getOrder: () => catalog.editorOrder,
    setOrder: order => { catalog.editorOrder = order },
    arrange: arrangeEditorSlides, save, labelFor, setExpanded: setSlideListExpanded
  })
  new ResizeObserver(() => requestAnimationFrame(splitEditorSlideRows)).observe(get('slide-type-first'))
  get('add-slide').addEventListener('click', addCustomSlide)
  function addCustomSlide() {
    currentType = catalog.addCustom()
    renderSlidePickers()
    selectSlide()
    const list = get('output-slides').querySelector('.output-slide-list')
    list.scrollTop = list.scrollHeight
    get('customTitle').focus()
  }
  function deleteCustomSlide(id) {
    if (!window.confirm(t('editor.deleteConfirm', { label: labelFor(id) }))) return
    catalog.removeCustom(id)
    validatedSlides.delete(id)
    if (queuedOutput?.type === id) queuedOutput = null
    delete drafts[id]
    const remaining = { ...latestDrafts() }
    delete remaining[id]
    if (currentType === id) currentType = 'bible'
    save(remaining)
    renderSlidePickers()
    selectSlide(false)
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
    const completed = window.ServiceTypes.complete(serviceInput.value, i18n.slideLanguage)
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
        slideError('editor.maxHymnsInvalid')
        input.value = settings[key]
        return
      }
      settings[key] = value
      update()
      if (!savesAutomatically(currentType)) save()
    })
  }
  get('autofill-books').addEventListener('change', () => {
    settings.autofill = get('autofill-books').checked
    save()
  })
  const hymnTitlesInput = get('show-hymn-titles')
  hymnTitlesInput.checked = settings.showHymnTitles
  hymnTitlesInput.addEventListener('change', () => {
    const showHymnTitles = hymnTitlesInput.checked
    settings.showHymnTitles = showHymnTitles
    update()
    if (!savesAutomatically(currentType)) save()
    if (hymnLimits[get('style-slide').value]) previewAppearance()
    if (queuedOutput && hymnLimits[queuedOutput.type]) queuedOutput = { ...queuedOutput, showHymnTitles }
    const type = pendingOutput?.type ?? liveType
    // update() already projects the open Service hymns or Hymnal editor when it is live.
    if (!hymnLimits[type] || (savesAutomatically(type) && type === currentType && type === liveType)) return
    // Only the title setting changes; unsent Holy Communion edits stay in the editor.
    const target = savesAutomatically(type) ? slideDraft(type)
      : queuedLiveUpdate?.type === type ? queuedLiveUpdate : pendingOutput ?? liveSlide
    if (!target.embedWebsite) updateLiveDraft({ ...target, showHymnTitles })
  })
  // Applies a sermon-title setting to the open editor and to the live or queued slide without sending unsent edits.
  function changeTitleSetting(types, changes) {
    update()
    if (!savesAutomatically(currentType)) save()
    if (types.includes(get('style-slide').value)) previewAppearance()
    if (types.includes(queuedOutput?.type)) queuedOutput = { ...queuedOutput, ...changes }
    if (types.includes(queuedLiveUpdate?.type)) queuedLiveUpdate = { ...queuedLiveUpdate, ...changes }
    const target = queuedLiveUpdate ?? pendingOutput ?? liveSlide
    if (types.includes(target?.type) && !target.embedWebsite &&
        !(savesAutomatically(target.type) && currentType === target.type && liveType === target.type)) {
      updateLiveDraft({ ...target, ...changes })
    }
  }
  const matchTitleInput = get('match-hymn-title-size')
  matchTitleInput.checked = settings.matchHymnTitleSize
  matchTitleInput.addEventListener('change', () => {
    settings.matchHymnTitleSize = matchTitleInput.checked
    changeTitleSetting(['bible'], { matchHymnTitleSize: settings.matchHymnTitleSize })
  })
  const autoFitInput = get('auto-fit-titles')
  autoFitInput.checked = settings.autoFitTitles
  autoFitInput.addEventListener('change', () => {
    settings.autoFitTitles = autoFitInput.checked
    changeTitleSetting(['service', 'hymns', 'bible'], { autoFitTitles: settings.autoFitTitles })
  })
  const verseInput = get('verse')
  let bibleBookInput = get('englishBook')
  get('slide-fields').addEventListener('input', event => {
    if (bibleReferenceKeys.includes(event.target.id)) refreshDraftSaveStatus()
  })
  get('slide-fields').addEventListener('focusin', event => {
    if (bibleBookKeys.includes(event.target.id)) bibleBookInput = event.target
  })
  function applyBibleInputsToDraft() {
    if (bibleBookKeys.every(field => !get(field).value.trim())) {
      for (const field of bibleReferenceKeys) get(field).value = ''
    }
    drafts.bible = drafts.bible || presentation.defaults('bible')
    for (const field of bibleReferenceKeys) drafts.bible[field] = get(field).value
  }
  function applyBibleReference() {
    applyBibleInputsToDraft()
    updateCurrentSlide(false)
  }
  get('slide-fields').addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const key = event.target.id
    if (currentType === 'bible' && bibleReferenceKeys.includes(key)) {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        if (event.repeat) return
        if (bibleBookKeys.includes(key) && !event.target.value.trim()) {
          for (const field of bibleReferenceKeys) get(field).value = ''
          applyBibleReference()
          event.target.focus()
          event.target.select()
          return
        }
        if (key === 'verse') applyBibleReference()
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
  })
  function setPreviewShape() {
    const ratio = get('preview-shape').value === 'auto' ? projectorShape : get('preview-shape').value
    get('preview-slide').parentElement.style.aspectRatio = ratio
    get('appearance-frame').style.aspectRatio = ratio
    get('appearance-frame').style.setProperty('--appearance-ratio', ratio)
    preview()
  }
  get('preview-shape').addEventListener('change', () => {
    setPreviewShape()
    save()
  })
  function updatePDFPage(draft) {
    if (liveType !== 'pdf') return
    const target = queuedLiveUpdate?.type === 'pdf' ? queuedLiveUpdate : pendingOutput ?? liveSlide
    if (target?.type !== 'pdf') return
    updateLiveDraft({ ...target, pdfPath: draft.pdfPath, pdfName: draft.pdfName,
      pdfRevision: draft.pdfRevision, pdfPage: draft.pdfPage, pdfPages: draft.pdfPages })
  }
  bindLiveControls?.({
    getSavedOutputs() {
      const { slides } = catalog.describeOutput()
      const saved = slides.filter(({ id }) => presentation.isSavedSlide(id, savedDrafts))
      return [...saved, { id: 'blank', label: labelFor('blank') }]
    },
    getState() {
      const { slides, liveLabel } = catalog.describeOutput(liveType)
      return {
        slides,
        live: liveSlide ? {
          type: liveType, label: liveLabel || t('slides.customUnnamed'),
          pdfPage: liveType === 'pdf' ? liveSlide.pdfPage : undefined,
          pdfPages: liveType === 'pdf' ? liveSlide.pdfPages : undefined,
          googleSlides: Boolean(googleSlidesDeck(liveSlide))
        } : null,
        busy: Boolean(pendingOutput || queuedOutput || queuedLiveUpdate)
      }
    },
    show: (id, options) => broadcast(id === 'blank' ? { type: 'blank' } : slideDraft(id), options),
    google: navigateGoogleSlides,
    pdf: async page => {
      const target = liveSlide
      const result = await broadcast({ ...target, pdfPage: page }, { fromEditor: true })
      if (result?.ok && drafts.pdf?.pdfPath === target.pdfPath &&
          drafts.pdf?.pdfRevision === target.pdfRevision) {
        drafts.pdf = { ...drafts.pdf, pdfPage: page }
        revision++
        scheduleSave({ ...latestDrafts(), pdf: drafts.pdf }, latestShared())
        if (currentType === 'pdf') {
          pdfEditor.sync()
          preview()
        }
      }
      return result
    }
  })
  window.serviceController = { updateHymnPlan, refreshDraftSaveStatus, savePreferences: () => save() }
  pdfEditor = window.initPDFControls({
    getDraft: () => presentation.normalize(slideDraft('pdf')),
    isSelected: () => currentType === 'pdf',
    onPageChange: updatePDFPage,
    setDraft: fields => {
      drafts.pdf = presentation.normalize({ ...slideDraft('pdf'), ...fields })
      revision++
      if (currentType === 'pdf') preview()
      scheduleSave({ ...latestDrafts(), pdf: drafts.pdf }, latestShared())
      if (Object.hasOwn(fields, 'pdfPath')) updatePDFPage(drafts.pdf)
    }
  })
  window.addEventListener('beforeunload', () => {
    clearTimeout(googleSlideNumberTimer)
    clearTimeout(scheduledSaveTimer)
    scheduledSaveTimer = null
    const nextDrafts = latestDrafts()
    const nextShared = latestShared()
    try {
      profile.flush(settingsSnapshot(nextDrafts, nextShared))
      saveRevision++
      pendingSave = null
      scheduledSave = null
    } catch (error) {
      console.error('Unable to flush presentation drafts before closing', error)
    }
  })
  renderSlidePickers()
  selectSlide(profile.needsMigration === true)
  window.initScheduleEditor({
    getSchedule: () => settings.serviceSchedule.map(entry => ({ ...entry })),
    getEnabled: () => settings.scheduleEnabled,
    onSave: async (schedule, enabled) => {
      if (!presentation.validServiceSchedule(schedule)) throw new Error('Invalid service schedule')
      if (typeof enabled !== 'boolean') throw new Error('Invalid service schedule setting')
      const previous = { schedule: settings.serviceSchedule, enabled: settings.scheduleEnabled }
      settings.serviceSchedule = schedule.map(entry => ({ ...entry }))
      settings.scheduleEnabled = enabled
      if (!await save()) {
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
  window.electronAPI?.onYouTubeState?.(data => {
    const target = youtubeTarget()
    if (data && data.type === target?.type && data.url === target?.websiteUrl &&
        youtubeMatchesLive() && canPreviewYouTube() && Number.isSafeInteger(data.generation) && data.player &&
        (youtubeGeneration === null || data.generation >= youtubeGeneration)) {
      youtubeLastPush = Date.now()
      acceptYouTubeState(data)
    }
  })
  window.electronAPI?.onVerse?.(data => markLive(data))
  const aspectRatioInput = get('projector-aspect-ratio')
  const aspectRatioStatus = get('projector-aspect-ratio-status')
  let savedAspectRatio = 'auto'
  function updateProjectorShape(size) {
    const aspectRatio = size?.aspectRatio ?? 'auto'
    if (!size?.width || !size?.height || !presentation.projectorRatios.includes(aspectRatio)) {
      throw new Error(t('aspect.unavailable'))
    }
    savedAspectRatio = aspectRatio
    aspectRatioInput.value = savedAspectRatio
    projectorShape = savedAspectRatio === 'auto' ? `${size.width}/${size.height}` : savedAspectRatio
    setPreviewShape()
  }
  function reportAspectRatio(key, isError = false) {
    i18n.setText(aspectRatioStatus, key)
    aspectRatioStatus.classList.toggle('error', isError)
  }
  function reportAspectRatioError(error) {
    i18n.setPlainText(aspectRatioStatus, error.message)
    aspectRatioStatus.classList.add('error')
  }
  if (window.electronAPI?.getProjectorSize) {
    window.electronAPI.onProjectorSize?.(size => {
      try {
        updateProjectorShape(size)
      } catch (error) {
        reportAspectRatioError(error)
      }
    })
    window.electronAPI.getProjectorSize().then(size => {
      updateProjectorShape(size)
      aspectRatioInput.disabled = !window.electronAPI.setProjectorAspectRatio
      if (aspectRatioInput.disabled) reportAspectRatio('aspect.restart', true)
    }).catch(error => {
      console.error('Unable to read projector dimensions', error)
      reportAspectRatioError(error)
    })
    aspectRatioInput.addEventListener('change', async () => {
      aspectRatioInput.disabled = true
      reportAspectRatio('aspect.applying')
      try {
        const result = await window.electronAPI.setProjectorAspectRatio(aspectRatioInput.value)
        if (!result?.ok) throw new Error(result?.error || t('aspect.notAccepted'))
        updateProjectorShape(result.size)
        reportAspectRatio('aspect.saved')
      } catch (error) {
        aspectRatioInput.value = savedAspectRatio
        reportAspectRatioError(error)
      } finally {
        aspectRatioInput.disabled = false
      }
    })
  } else {
    reportAspectRatio('aspect.desktopOnly')
  }
  const refitDraftPreview = createPreviewRefitter(get('preview-slide').parentElement, get('preview-slide'), 'layout-warning')
  const refitAppearancePreview = createPreviewRefitter(get('appearance-frame'), get('appearance-slide'), 'appearance-fit-warning')
  new ResizeObserver(() => refitDraftPreview()).observe(get('preview-slide').parentElement)
  new ResizeObserver(() => refitAppearancePreview()).observe(get('appearance-frame'))
  function tickWelcomePreview(id, redraw) {
    const canvas = get(id)
    if (canvas.getClientRects().length && presentation.updateWelcomeClock(canvas, slideDraft('welcome'))) redraw()
  }
  setInterval(() => {
    if (document.hidden) return
    if (currentType === 'welcome') tickWelcomePreview('preview-slide', preview)
    if (get('style-slide').value === 'welcome') tickWelcomePreview('appearance-slide', previewAppearance)
  }, 1000)
  // Static and tracked text is re-translated by I18n.apply; rebuild what is composed from slide labels.
  document.addEventListener('language-change', () => {
    const previous = drafts[currentType]
    if (previous.slideLanguage !== i18n.slideLanguage) {
      const data = loadEditorDraft()
      if (currentType === 'welcome' && data.welcomeZh !== previous.welcomeZh) editors.welcomeZh.load(data)
      if (currentType === 'prayer' && data.bodyZh !== previous.bodyZh) editors.bodyZh.load(data)
      // Bible input can be ahead of the draft until Enter is pressed.
      if (currentType === 'bible' && get('chineseBook').value === previous.chineseBook) get('chineseBook').value = data.chineseBook
    }
    if (liveSlide && !liveSlide.embedWebsite) {
      liveSlide = presentation.normalize({ ...liveSlide, primaryLanguage: i18n.primaryLanguage }, i18n.slideLanguage)
    }
    scheduleDraftPreview()
    scheduleAppearancePreview()
    refreshDraftSaveStatus()
    save()
    renderSlidePickers()
    selectStyleSlide(get('style-slide').value, get('style-element').value)
    updateGoogleSlidesPanel()
    updateYouTubePanel()
    i18n.setText(get('editor-title'), 'editor.titleFor', { label: labelFor(currentType) })
  })
  document.addEventListener('visibilitychange', () => {
    scheduleGoogleSlidesPreview()
    scheduleYouTubePreview()
    if (!document.hidden && draftPreviewDirty) scheduleDraftPreview()
  })
  document.addEventListener('admin-tab-change', () => {
    scheduleGoogleSlidesPreview()
    scheduleYouTubePreview()
    if (draftPreviewDirty) scheduleDraftPreview()
    scheduleAppearancePreview()
  })
  document.fonts.ready.then(() => {
    refitDraftPreview()
    refitAppearancePreview()
  })
  document.fonts.addEventListener('loadingdone', () => validatedSlides.clear())
  document.fonts.addEventListener('loadingerror', () => validatedSlides.clear())
  document.fonts.addEventListener('loadingdone', refitDraftPreview)
  document.fonts.addEventListener('loadingdone', refitAppearancePreview)
}
