(function (root) {
  const commonJS = typeof module !== 'undefined' && module.exports
  const i18n = commonJS ? require('./i18n/i18n') : root.I18n
  const logoCache = new WeakMap()
  const titleBreak = '\u23CE'
  const logoAspect = 462 / 2100
  const scheduleIndexes = new WeakMap()
  const dateFormatters = {
    weekday: new Intl.DateTimeFormat('en-GB', { weekday: 'long' }),
    month: new Intl.DateTimeFormat('en-GB', { month: 'long' }),
    time12: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }),
    time24: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  }
  const websiteSlides = ['requests', 'announcements', 'communion', 'prayer', 'devices', 'times']
  const optionalSlides = ['requests', 'announcements', 'times', 'pdf', 'devices']
  const projectorRatios = ['auto', '16/9', '4/3', '16/10', '21/9', '3/2', '5/4']
  function projectorFrameSize(width, height, aspectRatio) {
    if (aspectRatio === 'auto') return { width, height }
    const [across, down] = aspectRatio.split('/').map(Number)
    return { width: Math.min(width, height * across / down), height: Math.min(height, width * down / across) }
  }
  const layouts = [
    { id: 'one', label: 'One column', columns: 1, className: 'text-columns-stacked' },
    { id: 'centered', label: 'One column, centred', columns: 1, className: 'text-columns-stacked text-columns-centered' },
    { id: 'two', label: 'Two equal columns', columns: 2, className: '' },
    { id: 'wide-left', label: 'Two columns, wider left', columns: 2, className: 'text-columns-wide-left' },
    { id: 'wide-right', label: 'Two columns, wider right', columns: 2, className: 'text-columns-wide-right' }
  ]
  const isCustomSlide = type => typeof type === 'string' && /^custom-[1-9]\d{0,14}$/.test(type)
  // A deleted custom slide's number can be reused, so it only exists while its draft is saved.
  const isSavedSlide = (type, drafts) => !isCustomSlide(type) || Object.hasOwn(drafts, type)
  const supportsWebsite = type => websiteSlides.includes(type) || isCustomSlide(type)
  function normalizeOutputOrder(order, slideIds) {
    const remaining = new Set(slideIds)
    const result = []
    for (const id of Array.isArray(order) ? order : []) {
      if (remaining.delete(id)) result.push(id)
    }
    return [...result, ...remaining]
  }
  function moveOutputSlide(order, visibleIds, id, direction) {
    const index = visibleIds.indexOf(id)
    const target = visibleIds[index + direction]
    if (index < 0 || !target || ![-1, 1].includes(direction)) return order
    const result = order.filter(item => item !== id)
    const targetIndex = result.indexOf(target)
    if (targetIndex < 0) return order
    result.splice(targetIndex + (direction > 0 ? 1 : 0), 0, id)
    return result
  }
  function reorderOutputSlide(order, id, target, after) {
    if (id === target || !order.includes(id) || !order.includes(target)) return order
    const result = order.filter(item => item !== id)
    result.splice(result.indexOf(target) + (after ? 1 : 0), 0, id)
    return result
  }
  function isGoogleSlidesURL(url) {
    return url.origin === 'https://docs.google.com' && !url.username && !url.password &&
      /^\/presentation\/d\/e\/[^/]+\/(?:pub|embed)\/?$/.test(url.pathname)
  }
  function googleSlidesEmbedURL(value) {
    return URL.canParse(value) && isGoogleSlidesURL(new URL(value)) ? new URL(websiteURL(value)) : null
  }
  function websiteURL(value) {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Use an HTTPS website URL without embedded credentials.')
    if (isGoogleSlidesURL(url)) {
      url.pathname = url.pathname.replace(/\/pub\/?$/, '/embed').replace(/\/$/, '')
      url.searchParams.set('rm', 'minimal')
    }
    return url.href
  }
  function youtubeEmbedURL(url, autoplay) {
    const youtubeHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
      'youtube-nocookie.com', 'www.youtube-nocookie.com']
    let id
    if (url.hostname === 'youtu.be') id = url.pathname.slice(1)
    else if (youtubeHosts.includes(url.hostname)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v')
      else id = /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1]
    }
    if (!/^[\w-]{11}$/.test(id || '')) return null
    const embedded = new URL(`https://${url.hostname.endsWith('youtube-nocookie.com') ? 'www.youtube-nocookie.com' : 'www.youtube.com'}/embed/${id}`)
    embedded.search = url.search
    embedded.searchParams.delete('v')
    const time = embedded.searchParams.get('t')
    if (time && !embedded.searchParams.has('start')) {
      const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time)
      if (match && (match[1] || match[2] || match[3])) {
        embedded.searchParams.set('start', String(Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0)))
      }
    }
    embedded.searchParams.delete('t')
    embedded.searchParams.set('autoplay', autoplay ? '1' : '0')
    embedded.searchParams.set('cc_load_policy', '0')
    embedded.searchParams.set('enablejsapi', '1')
    return embedded.href
  }
  function youtubeURL(value) {
    try {
      return youtubeEmbedURL(new URL(websiteURL(value)), true)
    } catch {
      return null
    }
  }
  function directVideoURL(url) {
    return /\.(?:mp4|webm|ogv|ogg|mov|m4v)$/i.test(url.pathname)
  }
  const slides = [
    { id: 'welcome', label: 'Welcome / clock', fields: ['welcomeEn', 'welcomeZh', 'clock24', 'welcomeLayout', 'welcomeDisplay'] },
    { id: 'service', label: 'Service title', fields: ['englishTitle', 'chineseTitle'] },
    { id: 'hymns', label: 'Service hymns', fields: ['englishTitle', 'chineseTitle', 'hymnNumbers'] },
    { id: 'bible', label: 'Bible reference', fields: ['englishTitle', 'chineseTitle', 'englishBook', 'chineseBook', 'chapter', 'verse'] },
    { id: 'hymnal', label: 'Hymnal', fields: ['hymnNumbers'] },
    { id: 'requests', label: 'Prayer requests', fields: ['layout', 'bodyEn', 'bodyZh'] },
    { id: 'announcements', label: 'Announcements', fields: ['layout', 'bodyEn', 'bodyZh'] },
    { id: 'communion', label: 'Holy Communion', fields: ['hymnNumbers', 'bread', 'cup'] },
    { id: 'prayer', label: 'How do I pray?', fields: ['bodyEn', 'bodyZh'] },
    { id: 'devices', label: 'Silence devices', fields: [] },
    { id: 'times', label: 'Service times', fields: ['layout', 'bodyEn', 'bodyZh'] },
    { id: 'pdf', label: 'PDF document', fields: [] }
  ]
  const layoutSlides = slides.filter(slide => slide.fields.includes('layout')).map(slide => slide.id)
  const headings = {
    hymnal: 'projection.hymnal', requests: 'projection.requests',
    announcements: 'projection.announcements', communion: 'projection.communion',
    prayer: 'projection.prayer', times: 'projection.times'
  }
  const textStyleFields = {
    welcome: [
      { key: 'WelcomeEn', label: 'Welcome (English)', color: '#000000' },
      { key: 'WelcomeZh', label: 'Welcome (Chinese)', color: '#23356f' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#000000' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#000000' },
      { key: 'Clock', label: 'Clock', color: '#ffffff' },
      { key: 'Date', label: 'Date', color: '#ffffff' }
    ],
    service: [
      { key: 'TitleEn', label: 'Title (English)', color: '#000000' },
      { key: 'TitleZh', label: 'Title (Chinese)', color: '#23356f' },
      { key: 'ServiceLabel', label: 'Service label', color: '#000000' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' }
    ],
    hymns: [
      { key: 'TitleEn', label: 'Title (English)', color: '#000000' },
      { key: 'TitleZh', label: 'Title (Chinese)', color: '#23356f' },
      { key: 'ServiceLabel', label: 'Service label', color: '#000000' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' },
      { key: 'HymnsLabelEn', label: 'Hymns label (English)', color: '#000000' },
      { key: 'HymnsLabelZh', label: 'Hymns label (Chinese)', color: '#000000' },
      { key: 'HymnNumbers', label: 'Hymn numbers', color: '#000000' }
    ],
    bible: [
      { key: 'TitleEn', label: 'Title (English)', color: '#000000' },
      { key: 'TitleZh', label: 'Title (Chinese)', color: '#23356f' },
      { key: 'EnglishBook', label: 'Bible book (English)', color: '#000000' },
      { key: 'ChineseBook', label: 'Bible book (Chinese)', color: '#23356f' },
      { key: 'Chapter', label: 'Chapter', color: '#000000' },
      { key: 'Verse', label: 'Verse', color: '#000000' },
      { key: 'BibleLabelEn', label: 'Bible label (English)', color: '#000000' },
      { key: 'BibleLabelZh', label: 'Bible label (Chinese)', color: '#000000' },
      { key: 'ServiceLabel', label: 'Service label', color: '#000000' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' }
    ],
    hymnal: [
      { key: 'HeadingEn', label: 'Heading (English)', color: '#000000' },
      { key: 'HeadingZh', label: 'Heading (Chinese)', color: '#000000' },
      { key: 'ServiceLabel', label: 'Service label', color: '#000000' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' },
      { key: 'HymnNumbers', label: 'Hymn numbers', color: '#000000' }
    ],
    requests: [
      { key: 'HeadingEn', label: 'Heading (English)', color: '#000000' },
      { key: 'HeadingZh', label: 'Heading (Chinese)', color: '#000000' },
      { key: 'BodyEn', label: 'Text (English)', color: '#000000' },
      { key: 'BodyZh', label: 'Text (Chinese)', color: '#000000' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' }
    ],
    announcements: [
      { key: 'HeadingEn', label: 'Heading (English)', color: '#000000' },
      { key: 'HeadingZh', label: 'Heading (Chinese)', color: '#000000' },
      { key: 'BodyEn', label: 'Text (English)', color: '#000000' },
      { key: 'BodyZh', label: 'Text (Chinese)', color: '#000000' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' }
    ],
    communion: [
      { key: 'HeadingEn', label: 'Heading (English)', color: '#000000' },
      { key: 'HeadingZh', label: 'Heading (Chinese)', color: '#000000' },
      { key: 'CommunionHymnsLabelEn', label: 'Hymns label (English)', color: '#23356f' },
      { key: 'CommunionHymnsLabelZh', label: 'Hymns label (Chinese)', color: '#23356f' },
      { key: 'BreadLabel', label: 'Bread label', color: '#23356f' },
      { key: 'CupLabel', label: 'Cup label', color: '#23356f' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' }
    ],
    prayer: [
      { key: 'HeadingEn', label: 'Heading (English)', color: '#000000' },
      { key: 'HeadingZh', label: 'Heading (Chinese)', color: '#000000' },
      { key: 'BodyEn', label: 'Text (English)', color: '#000000' },
      { key: 'BodyZh', label: 'Text (Chinese)', color: '#000000' },
      { key: 'PrayerEmphasisEn', label: 'Prayer emphasis (English)', color: '#23356f' },
      { key: 'PrayerEmphasisZh', label: 'Prayer emphasis (Chinese)', color: '#23356f' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' }
    ],
    devices: [
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' }
    ],
    times: [
      { key: 'HeadingEn', label: 'Heading (English)', color: '#000000' },
      { key: 'HeadingZh', label: 'Heading (Chinese)', color: '#000000' },
      { key: 'BodyEn', label: 'Text (English)', color: '#000000' },
      { key: 'BodyZh', label: 'Text (Chinese)', color: '#000000' },
      { key: 'ReminderEn', label: 'Device reminder (English)', color: '#ffffff' },
      { key: 'ReminderZh', label: 'Device reminder (Chinese)', color: '#ffffff' }
    ]
  }
  const communionParts = { communionHymns: 'Communion hymns', bread: 'Bread', cup: 'Cup' }
  const customStyleFields = textStyleFields.announcements.filter(field => field.key !== 'HeadingZh').map(field => ({
    ...field, label: { HeadingEn: 'Slide title', BodyEn: 'Main content', BodyZh: 'Additional content' }[field.key] || field.label
  }))
  const styleFieldsFor = type => isCustomSlide(type) ? customStyleFields : (textStyleFields[type] || [])
  const fontFamilies = ['Source Sans Pro', 'Playfair Display', 'Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Microsoft JhengHei']
  const communionStyles = Object.fromEntries(Object.keys(communionParts).flatMap(part => [
    [`${part}Font`, 'Source Sans Pro'], [`${part}Size`, 100], [`${part}Color`, '#000000'],
    [`${part}Bold`, false], [`${part}Italic`, false], [`${part}Underline`, false],
    [`${part}Align`, ''], [`${part}LineSpacing`, ''], [`${part}LetterSpacing`, 0]
  ]))
  const alignments = ['', 'left', 'center', 'right']
  const textSizes = ['75%', '90%', '110%', '125%', '150%', '175%', '200%']
  const textLimit = 3000
  const multilineFields = ['bodyEn', 'bodyZh', 'welcomeEn', 'welcomeZh', 'bread', 'cup']
  const lineSpacings = ['', '1', '1.2', '1.5', '1.8']
  const styleDefaults = new Map([...Object.values(textStyleFields), customStyleFields].map(fields => [
    fields, Object.fromEntries(fields.flatMap(field => [
      [`style${field.key}Font`, ''], [`style${field.key}Size`, 100], [`style${field.key}Color`, field.color],
      [`style${field.key}Bold`, ''], [`style${field.key}Italic`, ''], [`style${field.key}Underline`, ''],
      [`style${field.key}Align`, ''], [`style${field.key}LineSpacing`, ''], [`style${field.key}LetterSpacing`, 0]
    ]))
  ]))

  function defaults(type = 'bible', language = i18n.slideLanguage) {
    const slideLanguage = i18n.resolveSlideLanguage(language)
    return {
      ...communionStyles, type, slideLanguage, primaryLanguage: 'en', richText: {}, embedWebsite: false, websiteUrl: '', englishTitle: '', chineseTitle: '', englishBook: '', chineseBook: '',
      chapter: '', verse: '', service: '', hymnNumbers: '', selectedHymn: '', maxHymns: type === 'hymns' ? 2 : 3,
      showHymnTitles: true, matchHymnTitleSize: false, autoFitTitles: true, bread: '', cup: '',
      welcomeEn: i18n.translate('en', 'projection.welcome'), welcomeZh: i18n.translate(slideLanguage, 'projection.welcome'),
      clock24: false, welcomeLayout: 'side', welcomeDisplay: 'time-date',
      ...(type === 'welcome' ? { serviceSchedule: [], scheduleEnabled: true } : {}),
      ...(type === 'pdf' ? { pdfPath: '', pdfName: '', pdfPage: 1, pdfPages: 0, pdfRevision: 0 } : {}),
      reminderEn: i18n.translate('en', 'projection.reminder'), reminderZh: i18n.translate(slideLanguage, 'projection.reminder'),
      showReminder: !['communion', 'prayer'].includes(type), textSize: 100,
      ...(isCustomSlide(type) ? { customTitle: '', layout: 'one' } : layoutSlides.includes(type) ? { layout: 'two' } : {}),
      bodyEn: type === 'prayer' ? i18n.translate('en', 'projection.prayerBody') : '',
      bodyZh: type === 'prayer' ? i18n.translate(slideLanguage, 'projection.prayerBody') : '',
      ...styleDefaults.get(styleFieldsFor(type))
    }
  }

  function defaultBodyZhColor(type, layout) {
    const stacked = layoutSlides.includes(type) && layouts.find(item => item.id === layout)?.columns === 1
    return stacked ? '#23356f' : '#000000'
  }

  function migrateLabelColors(data, version = 0) {
    const result = { ...data }
    const fields = []
    if (version < 1 && data.type === 'bible') fields.push('BibleLabelEn', 'BibleLabelZh')
    if (version < 1 && data.type === 'hymns') fields.push('HymnsLabelEn', 'HymnsLabelZh')
    if (version < 2 && (layoutSlides.includes(data.type) || isCustomSlide(data.type)) &&
        defaultBodyZhColor(data.type, data.layout) === '#000000') fields.push('BodyZh')
    for (const field of fields) {
      const key = `style${field}Color`
      if (typeof result[key] === 'string' && result[key].toLowerCase() === '#23356f') result[key] = '#000000'
    }
    return result
  }

  function textAttributes(attrs = {}) {
    const attributes = {}
    for (const name of ['bold', 'italic', 'underline', 'strike']) {
      if (attrs[name] === true) attributes[name] = true
    }
    for (const name of ['color', 'background']) {
      if (typeof attrs[name] === 'string' && /^#[0-9a-f]{6}$/i.test(attrs[name])) attributes[name] = attrs[name]
    }
    if (textSizes.includes(attrs.size)) attributes.size = attrs.size
    if (attrs.align && alignments.includes(attrs.align)) attributes.align = attrs.align
    if (Number.isInteger(attrs.indent) && attrs.indent >= 1 && attrs.indent <= 8) attributes.indent = attrs.indent
    if (['bullet', 'ordered'].includes(attrs.list)) attributes.list = attrs.list
    else if ([1, 2, 3].includes(attrs.header)) attributes.header = attrs.header
    return attributes
  }

  // Quotes can span several user-formatted runs, but never cross a paragraph.
  function* prayerRuns(ops) {
    const text = ops.map(op => op.insert).join('')
    const quotes = text.matchAll(/[“「].*?[”」]/g)
    let quote = quotes.next().value
    let offset = 0
    for (const { insert, attributes } of ops) {
      const end = offset + insert.length
      while (offset < end) {
        const emphasis = Boolean(quote && offset >= quote.index)
        const boundary = emphasis ? quote.index + quote[0].length : quote?.index ?? end
        const next = Math.min(end, boundary)
        yield { insert: text.slice(offset, next), attributes, emphasis }
        offset = next
        if (emphasis && offset === boundary) quote = quotes.next().value
      }
    }
  }

  // Keep plain text authoritative. Only accept matching text inserts, never HTML or embedded objects.
  function normalizeRichText(data) {
    const result = {}
    if (!data.richText) return result
    for (const key of multilineFields) {
      const ops = data.richText[key]
      if (!Array.isArray(ops) || ops.length > textLimit + 1 || data[key].length > textLimit ||
          !ops.every(op => typeof op?.insert === 'string' && op.insert.length && op.insert.length <= textLimit + 1) ||
          ops.map(op => op.insert).join('') !== `${data[key]}\n`) continue
      const clean = ops.map(({ insert, attributes: attrs }) => {
        const attributes = textAttributes(attrs || {})
        return Object.keys(attributes).length ? { insert, attributes } : { insert }
      })
      if (clean.some(op => op.attributes)) result[key] = clean
    }
    return result
  }

  function localizeDefault(data, key, phrase) {
    const other = data.slideLanguage === 'zh-Hans' ? 'zh-Hant' : 'zh-Hans'
    if (data[key] !== i18n.translate(other, phrase)) return
    const text = i18n.translate(data.slideLanguage, phrase)
    // The paired defaults differ only by script, so formatted runs keep their character offsets.
    if (data.richText[key]) {
      if (text.length !== data[key].length) return
      let offset = 0
      for (const op of data.richText[key]) {
        const end = offset + op.insert.length
        op.insert = `${text}\n`.slice(offset, end)
        offset = end
      }
    }
    data[key] = text
  }

  function normalize(data = {}, language = data.slideLanguage) {
    const type = slides.some(slide => slide.id === data.type) || isCustomSlide(data.type) || data.type === 'blank' ? data.type : 'bible'
    const result = defaults(type, language)
    for (const key of Object.keys(result)) {
      if (key === 'type' || key === 'slideLanguage' || key === 'reminderEn' || key === 'reminderZh') continue
      if (typeof data[key] === typeof result[key]) result[key] = data[key]
    }
    for (const key of ['englishTitle', 'chineseTitle', 'customTitle']) {
      if (typeof result[key] === 'string') result[key] = result[key].trim()
    }
    result.richText = normalizeRichText(result)
    if (type === 'pdf') {
      result.pdfPages = Number.isSafeInteger(result.pdfPages) && result.pdfPages >= 0 ? result.pdfPages : 0
      result.pdfPage = Number.isSafeInteger(result.pdfPage) && result.pdfPage >= 1 ? result.pdfPage : 1
      result.pdfRevision = Number.isSafeInteger(result.pdfRevision) && result.pdfRevision >= 0 ? result.pdfRevision : 0
      if (result.pdfPages) result.pdfPage = Math.min(result.pdfPage, result.pdfPages)
    }
    if (!['en', result.slideLanguage].includes(result.primaryLanguage)) result.primaryLanguage = 'en'
    localizeDefault(result, 'welcomeZh', 'projection.welcome')
    if (type === 'prayer') localizeDefault(result, 'bodyZh', 'projection.prayerBody')
    if (type === 'welcome') {
      if (!['side', 'centered'].includes(result.welcomeLayout)) result.welcomeLayout = 'side'
      if (!['time-date', 'date-time', 'date-only', 'time-only'].includes(result.welcomeDisplay)) result.welcomeDisplay = 'time-date'
      if (data.serviceSchedule !== undefined && !validServiceSchedule(data.serviceSchedule)) {
        console.error('Invalid service schedule in slide data')
        result.serviceSchedule = []
      } else {
        result.serviceSchedule = (data.serviceSchedule || []).map(entry => ({ ...entry }))
      }
    }
    if ('layout' in result && !layouts.some(layout => layout.id === result.layout)) result.layout = defaults(type).layout
    for (const field of styleFieldsFor(type)) {
      const fontKey = `style${field.key}Font`
      const sizeKey = `style${field.key}Size`
      const colorKey = `style${field.key}Color`
      if (!fontFamilies.includes(result[fontKey])) result[fontKey] = ''
      result[sizeKey] = Number.isFinite(result[sizeKey])
        ? Math.min(200, Math.max(50, result[sizeKey])) : 100
      if (typeof data[colorKey] !== 'string' || !/^#[0-9a-f]{6}$/i.test(data[colorKey])) {
        result[colorKey] = field.key === 'BodyZh' ? defaultBodyZhColor(type, result.layout) : field.color
      }
      if (!alignments.includes(result[`style${field.key}Align`])) result[`style${field.key}Align`] = ''
      if (!lineSpacings.includes(result[`style${field.key}LineSpacing`])) result[`style${field.key}LineSpacing`] = ''
      for (const suffix of ['Bold', 'Italic', 'Underline']) {
        const key = `style${field.key}${suffix}`
        if (!['', 'true', 'false'].includes(result[key])) result[key] = ''
      }
      const letterSpacingKey = `style${field.key}LetterSpacing`
      result[letterSpacingKey] = Number.isFinite(result[letterSpacingKey])
        ? Math.min(10, Math.max(-2, result[letterSpacingKey])) : 0
    }
    if (!supportsWebsite(type)) result.embedWebsite = false
    for (const part of Object.keys(communionParts)) {
      if (!fontFamilies.includes(result[`${part}Font`])) result[`${part}Font`] = communionStyles[`${part}Font`]
      if (!/^#[0-9a-f]{6}$/i.test(result[`${part}Color`])) result[`${part}Color`] = '#000000'
      result[`${part}Size`] = Number.isFinite(result[`${part}Size`])
        ? Math.min(200, Math.max(50, result[`${part}Size`])) : 100
      if (!alignments.includes(result[`${part}Align`])) result[`${part}Align`] = ''
      if (!lineSpacings.includes(result[`${part}LineSpacing`])) result[`${part}LineSpacing`] = ''
      const letterSpacingKey = `${part}LetterSpacing`
      result[letterSpacingKey] = Number.isFinite(result[letterSpacingKey])
        ? Math.min(10, Math.max(-2, result[letterSpacingKey])) : 0
    }
    // Accept the original Bible payload as well as the new slide payload.
    if (typeof data.english === 'string') result.englishBook = data.english
    if (typeof data.chinese === 'string') result.chineseBook = data.chinese
    const book = bookNames.get(result.chineseBook)
    const service = serviceNames.get(result.service)
    if (book) result.chineseBook = chineseText(book, result.slideLanguage)
    if (service) result.service = chineseText(service, result.slideLanguage)
    result.textSize = Math.min(120, Math.max(70, result.textSize || 100))
    result.maxHymns = Number.isFinite(result.maxHymns) ? Math.max(1, Math.floor(result.maxHymns)) : defaults(type).maxHymns
    const numbers = hymnNumbers(result.hymnNumbers)
    if (data.selectedHymn !== '' && !numbers.includes(result.selectedHymn)) result.selectedHymn = numbers[0] || ''
    return result
  }

  function hymnNumbers(value) {
    return value.split(/[,\r\n]+/).map(number => number.trim()).filter(Boolean)
  }

  function chineseText(titles, language = i18n.slideLanguage) {
    return language === 'zh-Hans' && titles.zhHans ? titles.zhHans : titles.zh
  }

  // Only exact preset names change script. Custom text is not transliterated.
  let bookNames = new Map()
  let serviceNames = new Map()
  function setSlidePresets(books, services) {
    const index = entries => new Map(entries.flatMap(pair => [[pair.zh, pair], [pair.zhHans, pair]]))
    bookNames = index(Object.values(books))
    serviceNames = index(services)
  }
  if (commonJS) setSlidePresets(require('./data/books.json'), require('./service-types').labelPairs)

  // Titles come from the bundled hymn list each window loads, so slide payloads only carry the on/off choice.
  let hymnTitles = new Map()
  function setHymnTitles(library) {
    const text = value => typeof value === 'string' ? value.trim() : ''
    const entries = library !== null && typeof library === 'object' ? Object.entries(library) : []
    hymnTitles = new Map(entries.flatMap(([number, title]) => {
      const titles = title !== null && typeof title === 'object'
        ? { en: text(title.en), zh: text(title.zh), zhHans: text(title.zhHans) } : null
      return titles && (titles.en || titles.zh || titles.zhHans) ? [[number, titles]] : []
    }))
  }
  function hymnTitle(number, language = i18n.slideLanguage) {
    const titles = hymnTitles.get(number)
    if (!titles) return null
    const zh = chineseText(titles, language)
    return titles.en || zh ? { en: titles.en, zh } : null
  }

  function slideForOutput(payload, serviceDraft) {
    const data = normalize(payload)
    const emptyBible = data.type === 'bible' &&
      ![data.englishBook, data.chineseBook, data.chapter, data.verse].some(part => part.trim())
    const emptyHymns = data.type === 'hymns' && !hymnNumbers(data.hymnNumbers).length
    if (!emptyBible && !emptyHymns) return data
    return normalize({
      ...serviceDraft, type: 'service', slideLanguage: data.slideLanguage,
      englishTitle: data.englishTitle, chineseTitle: data.chineseTitle,
      service: data.service, showReminder: data.showReminder, autoFitTitles: data.autoFitTitles
    })
  }

  function visibleHymns(payload) {
    return hymnWindow(normalize(payload))
  }

  function hymnWindow(data) {
    const numbers = hymnNumbers(data.hymnNumbers)
    const index = numbers.indexOf(data.selectedHymn)
    const start = Math.max(0, Math.min(index, numbers.length - data.maxHymns))
    return numbers.slice(start, start + data.maxHymns).map(number => ({
      number, selected: number === data.selectedHymn
    }))
  }

  function formatDate(now, includeYear = true) {
    return `${dateFormatters.weekday.format(now)} ${now.getDate()} ` +
      `${dateFormatters.month.format(now)}${includeYear ? ` ${now.getFullYear()}` : ''}`
  }

  function clock(data, now = new Date()) {
    return {
      time: (data.clock24 ? dateFormatters.time24 : dateFormatters.time12).format(now),
      date: formatDate(now)
    }
  }

  function localDateKey(now) {
    return `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`
  }

  function localSecondKey(now) {
    return `${localDateKey(now)}-${now.getHours()}-${now.getMinutes()}-${now.getSeconds()}`
  }

  function validServiceSchedule(schedule) {
    function validDate(value) {
      if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false
      const [year, month, day] = value.split('-').map(Number)
      const date = new Date(Date.UTC(year, month - 1, day))
      return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    }
    return Array.isArray(schedule) && schedule.every(entry => {
      if (!entry || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 100 ||
          typeof entry.start !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.start)) return false
      return entry.date !== undefined
        ? validDate(entry.date) && entry.day === undefined
        : Number.isInteger(entry.day) && entry.day >= 0 && entry.day <= 6
    })
  }

  // A session keeps showing as the next one until 10 minutes after its start time, then the following one shows.
  const SESSION_BUFFER_MS = 10 * 60 * 1000

  function nextService(schedule, now = new Date()) {
    if (Array.isArray(schedule) && schedule.length === 0) return null
    if (!validServiceSchedule(schedule)) throw new Error('Invalid service schedule')
    const signature = JSON.stringify(schedule)
    let index = scheduleIndexes.get(schedule)
    if (index?.signature !== signature) {
      // skips[date] = how many consecutive weeks (starting at date) have special events, so weekly lookups jump over them.
      const dates = [...new Set(schedule.filter(entry => entry.date).map(entry => entry.date))].sort().reverse()
      const skips = new Map()
      for (const date of dates) {
        const [year, month, day] = date.split('-').map(Number)
        const following = new Date(year, month - 1, day + 7, 12)
        const key = `${following.getFullYear()}-${String(following.getMonth() + 1).padStart(2, '0')}-${String(following.getDate()).padStart(2, '0')}`
        skips.set(date, 1 + (skips.get(key) || 0))
      }
      index = { signature, skips, entries: schedule.map(entry => ({
        ...entry, time: entry.start.split(':').map(Number)
      })) }
      scheduleIndexes.set(schedule, index)
    }
    const localDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    // A session is still current while it started less than 10 minutes ago, so look for the earliest start after this.
    const cutoff = new Date(now.getTime() - SESSION_BUFFER_MS)
    let next = null
    for (const entry of index.entries) {
      const [hour, minute] = entry.time
      const start = new Date(cutoff)
      start.setHours(0, 0, 0, 0)
      if (entry.date) {
        const [year, month, day] = entry.date.split('-').map(Number)
        start.setFullYear(year, month - 1, day)
      } else {
        start.setDate(start.getDate() + (entry.day - start.getDay() + 7) % 7)
      }
      start.setHours(hour, minute, 0, 0)
      if (!entry.date) {
        if (start <= cutoff) {
          start.setDate(start.getDate() + 7)
          start.setHours(hour, minute, 0, 0)
        }
        if (index.skips.has(localDate(start))) {
          start.setDate(start.getDate() + 7 * index.skips.get(localDate(start)))
          start.setHours(hour, minute, 0, 0)
        }
      }
      if (start > cutoff && (!next || start < next.start)) next = { name: entry.name.trim(), start }
    }
    return next
  }

  function render(host, payload, now = new Date(), { autoplayVideo = false } = {}) {
    const data = normalize(payload)
    if (data.type === 'pdf' && root.PDFPresenter) {
      host.className = 'slide-canvas slide-pdf'
      root.PDFPresenter.render(host, data)
      return
    }
    root.PDFPresenter?.release(host)
    if (data.embedWebsite) {
      const existing = host.querySelector?.('.slide-website')
      if (existing && existing.dataset.url === data.websiteUrl && host.className === `slide-canvas slide-${data.type} slide-embedded`) return
    }
    host.replaceChildren()
    host.className = `slide-canvas slide-${data.type}`
    if (data.type === 'bible' && data.matchHymnTitleSize) host.className += ' match-hymn-title'
    if (!data.autoFitTitles && !data.embedWebsite) host.className += ' titles-no-autofit'
    host.lang = data.slideLanguage
    host.style.setProperty('--text-scale', data.textSize / 100)
    if (data.type === 'blank') return

    function element(tag, className, text, parent = host) {
      const node = host.ownerDocument.createElement(tag)
      node.className = className
      if (text !== undefined) node.textContent = text
      parent.appendChild(node)
      return node
    }
    function textStyle(node, key, useHymnColor = false) {
      node.className = `${node.className} renderer-text-field`
      const font = data[`style${key}Font`]
      if (['TitleEn', 'HeadingEn', 'BibleLabelEn', 'HymnsLabelEn', 'EnglishBook'].includes(key) && (!font || font === 'Source Sans Pro')) {
        node.className += ' optical-english-heading'
      }
      if (font) node.style.fontFamily = `"${font}", var(--slide-font)`
      node.style.setProperty('--field-scale', data[`style${key}Size`] / 100)
      if (useHymnColor) node.style.setProperty('--hymn-color', data[`style${key}Color`])
      else node.style.color = data[`style${key}Color`]
      if (data[`style${key}Bold`]) node.style.fontWeight = data[`style${key}Bold`] === 'true'
        ? data[`style${key}Font`] === 'Source Sans Pro' ? '600' : '700'
        : '400'
      else if (key === 'ServiceLabel' && (!font || font === 'Source Sans Pro')) node.style.fontWeight = '300'
      if (data[`style${key}Italic`]) node.style.fontStyle = data[`style${key}Italic`] === 'true' ? 'italic' : 'normal'
      if (data[`style${key}Underline`]) node.style.textDecoration = data[`style${key}Underline`] === 'true' ? 'underline' : 'none'
      if (data[`style${key}Align`]) node.style.textAlign = data[`style${key}Align`]
      if (data[`style${key}LineSpacing`]) node.style.lineHeight = data[`style${key}LineSpacing`]
      if (data[`style${key}LetterSpacing`]) node.style.letterSpacing = `${data[`style${key}LetterSpacing`]}px`
      return node
    }
    function formattedText(parent, key, emphasisKey) {
      const ops = data.richText[key] || (emphasisKey && [{ insert: `${data[key]}\n` }])
      if (!ops) return false
      const counters = []
      let runs = []
      function line(format) {
        const paragraph = element('p', 'rich-line', undefined, parent)
        const depth = format.indent || 0
        if (format.align) paragraph.style.textAlign = format.align
        if (depth) paragraph.style.marginInlineStart = `${depth * 1.5}em`
        if (format.header) paragraph.classList.add(`rich-heading-${format.header}`)
        if (format.list) {
          counters.length = depth + 1
          const marker = element('span', 'rich-marker', undefined, paragraph)
          if (format.list === 'bullet') marker.textContent = '•'
          else {
            counters[depth] = (counters[depth] || 0) + 1
            const numbering = ['decimal', 'lower-alpha', 'lower-roman'][depth % 3]
            marker.classList.add(numbering)
            marker.style.counterReset = `ordinal ${counters[depth]}`
          }
        } else counters.length = 0
        if (!runs.length) element('span', '', '\u00a0', paragraph)
        for (const { text, attributes: attrs, emphasis } of runs) {
          const target = emphasis ? textStyle(element('span', 'prayer-emphasis', undefined, paragraph), emphasisKey) : paragraph
          const span = element('span', '', text, target)
          if (attrs.bold) span.style.fontWeight = '700'
          if (attrs.italic) span.style.fontStyle = 'italic'
          if (attrs.underline || attrs.strike) span.style.textDecoration = [attrs.underline && 'underline', attrs.strike && 'line-through'].filter(Boolean).join(' ')
          if (attrs.color) span.style.color = attrs.color
          if (attrs.background) span.style.backgroundColor = attrs.background
          if (attrs.size) span.style.fontSize = attrs.size
        }
        runs = []
      }
      // Quill stores paragraph formats on the terminating newline, not on the text.
      for (const { insert, attributes = {}, emphasis } of emphasisKey ? prayerRuns(ops) : ops) {
        const parts = insert.split('\n')
        parts.forEach((text, index) => {
          if (text) runs.push({ text, attributes, emphasis })
          if (index < parts.length - 1) line(attributes)
        })
      }
      return true
    }
    function bilingual(parent, en, zh, className = '', keys = ['TitleEn', 'TitleZh']) {
      const block = element('div', `bilingual ${className}`, undefined, parent)
      for (const [text, name, key] of languageOrder([[en, 'english-line', keys[0]], [zh, 'chinese-line', keys[1]]])) {
        if (className !== 'slide-title' || text.trim()) textStyle(element('div', name, titleLines(text), block), key)
      }
      return block
    }
    // The single-line title boxes mark a manual line break with a visible symbol.
    function titleLines(text) {
      return text.replace(new RegExp(`\\s*${titleBreak}\\s*`, 'g'), '\n')
    }
    function languageOrder(items) {
      return data.primaryLanguage === 'en' ? items : [...items].reverse()
    }
    function fixedLabel(parent, className, phrase, keys) {
      const label = element('div', className, undefined, parent)
      const labels = languageOrder([['en', 'fixed-label-en', keys[0]], [data.slideLanguage, 'fixed-label-zh', keys[1]]])
      for (const [index, [language, name, key]] of labels.entries()) {
        textStyle(element('span', name, `${i18n.translate(language, phrase)}${index === 0 ? ' ' : ''}`, label), key)
      }
      return label
    }
    if (data.embedWebsite) {
      host.className += ' slide-embedded'
      let url
      try {
        url = websiteURL(data.websiteUrl)
      } catch (error) {
        const message = element('div', 'website-error', `Unable to embed website: ${error.message}`)
        message.setAttribute('role', 'alert')
        return
      }
      const parsed = new URL(url)
      const youtube = youtubeEmbedURL(parsed, autoplayVideo)
      if (!youtube && directVideoURL(parsed)) {
        const video = element('video', 'slide-website slide-video')
        video.dataset.url = data.websiteUrl
        video.controls = true
        video.preload = 'metadata'
        video.src = url
        video.addEventListener('error', () => {
          if (host.querySelector('.slide-website') !== video) return
          const message = element('div', 'website-error', 'Video failed to load. Check the URL, format and internet connection.')
          message.setAttribute('role', 'alert')
        })
        if (autoplayVideo) video.play().catch(error => console.error('Unable to autoplay video', error))
        return
      }
      const frame = element('iframe', 'slide-website')
      frame.title = `${isCustomSlide(data.type)
        ? data.customTitle.trim() || i18n.translate(data.slideLanguage, 'slides.customUnnamed')
        : slides.find(slide => slide.id === data.type).label} website`
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-presentation')
      frame.setAttribute('referrerpolicy', 'no-referrer')
      frame.setAttribute('allow', youtube && autoplayVideo ? 'autoplay; fullscreen' : 'fullscreen')
      frame.dataset.url = data.websiteUrl
      frame.addEventListener('error', () => {
        element('div', 'website-error', 'Website failed to load. Check the embed URL and internet connection.')
      })
      frame.src = youtube || url
      return
    }
    function hymn(parent) {
      const list = element('div', 'hymn-number', undefined, parent)
      const lines = data.type === 'communion' ? element('div', 'communion-hymn-lines', undefined, list) : list
      if (data.type === 'communion') {
        stylePart(lines, 'communionHymns')
        lines.style.setProperty('--hymn-color', data.communionHymnsColor)
      } else {
        textStyle(list, 'HymnNumbers', true)
      }
      for (const entry of hymnWindow(data)) {
        const line = element('div', `hymn-line${entry.selected || !data.selectedHymn ? ' hymn-current' : ''}`, entry.number, lines)
        if (data.type === 'communion' && data.communionHymnsBold) {
          line.style.fontWeight = data.communionHymnsFont === 'Source Sans Pro' ? '600' : '700'
        }
      }
      // Only a single highlighted hymn gets a caption; a cleared selection highlights every number.
      const title = data.showHymnTitles && data.selectedHymn ? hymnTitle(data.selectedHymn, data.slideLanguage) : null
      if (title) {
        const caption = element('div', 'hymn-caption', undefined, lines)
        for (const [text, name] of languageOrder([[title.en, 'hymn-caption-en'], [title.zh, 'hymn-caption-zh']])) {
          if (text) element('div', name, text, caption)
        }
      }
    }
    function stylePart(node, part) {
      node.style.fontFamily = data[`${part}Font`]
      node.style.setProperty('--communion-part-size', `${data[`${part}Size`] / 100}em`)
      node.style.color = data[`${part}Color`]
      node.style.fontWeight = data[`${part}Bold`]
        ? data[`${part}Font`] === 'Source Sans Pro' ? '600' : '700'
        : '400'
      node.style.fontStyle = data[`${part}Italic`] ? 'italic' : 'normal'
      node.style.textDecoration = data[`${part}Underline`] ? 'underline' : 'none'
      if (data[`${part}Align`]) node.style.textAlign = data[`${part}Align`]
      if (data[`${part}LineSpacing`]) node.style.lineHeight = data[`${part}LineSpacing`]
      if (data[`${part}LetterSpacing`]) node.style.letterSpacing = `${data[`${part}LetterSpacing`]}px`
    }

    let logo = logoCache.get(host)
    if (logo) host.appendChild(logo)
    else {
      logo = element('img', 'slide-logo')
      logoCache.set(host, logo)
    }
    if (logo.lang !== data.slideLanguage) {
      logo.lang = data.slideLanguage
      logo.src = data.slideLanguage === 'zh-Hans' ? '../assets/logo_tjc_eng_zh_hans.png' : '../assets/logo_tjc_eng_cn.png'
      logo.alt = `True Jesus Church ${i18n.translate(data.slideLanguage, 'app.logoAlt')}`
    }
    if (data.type === 'welcome') {
      host.className += ` welcome-layout-${data.welcomeLayout} welcome-display-${data.welcomeDisplay}`
      const sidebar = element('div', 'welcome-sidebar')
      sidebar.appendChild(logo)
      const message = element('div', 'bilingual welcome-message', undefined, sidebar)
      for (const [key, className, style] of languageOrder([['welcomeEn', 'english-line', 'WelcomeEn'], ['welcomeZh', 'chinese-line', 'WelcomeZh']])) {
        const node = textStyle(element('div', className, undefined, message), style)
        if (!formattedText(node, key)) node.textContent = data[key]
      }
      if (data.showReminder) {
        const reminder = element('div', 'welcome-reminder', undefined, data.welcomeLayout === 'side' ? sidebar : host)
        deviceIcons(reminder, element)
        bilingual(reminder, data.reminderEn, data.reminderZh, '', ['ReminderEn', 'ReminderZh'])
      }
      const panel = element('div', 'welcome-clock')
      const values = clock(data, now)
      const time = textStyle(element('div', 'clock-time', values.time, panel), 'Clock')
      time.hidden = data.welcomeDisplay === 'date-only'
      time.dataset.scheduleSecond = localSecondKey(now)
      const date = textStyle(element('div', 'clock-date', values.date, panel), 'Date')
      date.hidden = data.welcomeDisplay === 'time-only'
      date.dataset.date = localDateKey(now)
      const next = data.scheduleEnabled ? nextService(data.serviceSchedule, now) : null
      if (next) {
        const section = element('div', 'welcome-next-service', undefined, panel)
        section.dataset.name = next.name
        section.dataset.start = String(next.start.getTime())
        const label = element('div', 'welcome-next-label', undefined, section)
        languageOrder(['en', data.slideLanguage]).forEach((language, index) => {
          if (index) element('span', '', ' · ', label)
          element('span', language === 'en' ? 'fixed-label-en' : 'fixed-label-zh',
            i18n.translate(language, 'projection.nextSession'), label)
        })
        element('div', 'welcome-next-name', next.name, section)
        const time = next.start.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: !data.clock24 })
        element('div', 'welcome-next-time', `${formatDate(next.start, false)} · ${time}`, section)
      }
      return
    }
    if (data.type === 'devices') {
      const panel = element('div', 'device-reminder')
      bilingual(element('div', 'device-banner', undefined, panel), data.reminderEn, data.reminderZh, '', ['ReminderEn', 'ReminderZh'])
      deviceIcons(panel, element)
      return
    }

    const custom = isCustomSlide(data.type)
    const showServiceLabel = data.service && !custom && !['requests', 'announcements', 'prayer', 'times', 'communion'].includes(data.type)
    const footer = showServiceLabel && data.showReminder && data.type !== 'service' ? element('div', 'slide-footer') : host
    if (showServiceLabel) {
      textStyle(element('div', 'slide-service-label', data.service, footer), 'ServiceLabel')
    }
    if (data.showReminder) {
      const reminder = element('div', 'slide-reminder', undefined, footer)
      deviceIcons(reminder, element, true)
      const text = element('span', 'reminder-text', undefined, reminder)
      for (const [value, name, key] of languageOrder([[data.reminderEn, 'reminder-en', 'ReminderEn'], [data.reminderZh, 'reminder-zh', 'ReminderZh']])) {
        textStyle(element('span', name, `${value} `, text), key)
      }
    }
    if (data.type === 'service') {
      bilingual(host, data.englishTitle, data.chineseTitle, 'service-title')
      return
    }
    if (['hymns', 'bible'].includes(data.type)) {
      bilingual(host, data.englishTitle, data.chineseTitle, 'slide-title')
    } else if (custom) {
      const heading = element('div', 'slide-heading custom-slide-heading')
      textStyle(element('span', '', data.customTitle, heading), 'HeadingEn')
    } else {
      fixedLabel(host, 'slide-heading', headings[data.type], ['HeadingEn', 'HeadingZh'])
    }
    element('div', 'slide-rule')
    const content = element('div', 'slide-content')
    if (data.type === 'bible') {
      fixedLabel(content, 'bible-label', 'projection.bible', ['BibleLabelEn', 'BibleLabelZh'])
      const reference = element('div', 'bible-reference', undefined, content)
      const englishBook = data.englishBook.trim()
      const chineseBook = data.chineseBook.trim()
      if (englishBook || chineseBook) {
        const books = element('div', 'bible-books', undefined, reference)
        for (const [text, name, key] of languageOrder([[englishBook, 'english-line', 'EnglishBook'], [chineseBook, 'chinese-line', 'ChineseBook']])) {
          if (text) textStyle(element('div', name, text, books), key)
        }
      }
      const numbers = [data.chapter.trim(), data.verse.trim()]
      const bibleNumbers = element('div', 'bible-numbers', undefined, reference)
      if (numbers[0]) textStyle(element('span', 'bible-chapter', numbers[0], bibleNumbers), 'Chapter')
      if (numbers[0] && numbers[1]) element('span', 'bible-number-separator', ':', bibleNumbers)
      if (numbers[1]) textStyle(element('span', 'bible-verse', numbers[1], bibleNumbers), 'Verse')
    } else if (['hymns', 'hymnal'].includes(data.type)) {
      if (data.type === 'hymns') fixedLabel(content, 'content-heading hymns-label', 'projection.hymns', ['HymnsLabelEn', 'HymnsLabelZh'])
      hymn(content)
    } else if (data.type === 'communion') {
      const left = element('div', 'communion-hymns', undefined, content)
      fixedLabel(left, 'content-heading hymns-label', 'projection.hymns', ['CommunionHymnsLabelEn', 'CommunionHymnsLabelZh'])
      hymn(left)
      const right = element('div', 'communion-elements', undefined, content)
      for (const [label, value] of [['BREAD', data.bread], ['CUP', data.cup]]) {
        const part = element('div', 'communion-part', undefined, right)
        const labelKey = label === 'BREAD' ? 'BreadLabel' : 'CupLabel'
        fixedLabel(part, 'content-heading communion-element-label', label === 'BREAD' ? 'projection.bread' : 'projection.cup', [labelKey, labelKey])
        const node = element('div', 'communion-text', undefined, part)
        const key = label.toLowerCase()
        stylePart(node, key)
        if (!formattedText(node, key)) node.textContent = value
      }
    } else {
      content.classList.add('text-columns')
      const layout = layouts.find(item => item.id === data.layout)
      for (const name of layout?.className.split(' ').filter(Boolean) || []) content.classList.add(name)
      // Custom slides in a one-column layout keep their additional content in the draft without showing it.
      const blocks = custom && layout?.columns === 1 ? [['en', data.bodyEn]] : [['en', data.bodyEn], ['zh', data.bodyZh]]
      for (const [language, text] of languageOrder(blocks)) {
        if (!text.trim()) continue
        const column = element('div', `text-column text-${language}`, undefined, content)
        textStyle(column, language === 'en' ? 'BodyEn' : 'BodyZh')
        const emphasisKey = data.type === 'prayer' ? (language === 'en' ? 'PrayerEmphasisEn' : 'PrayerEmphasisZh') : null
        if (formattedText(column, language === 'en' ? 'bodyEn' : 'bodyZh', emphasisKey)) continue
        text.split('\n').forEach(line => element('p', '', line || '\u00a0', column))
      }
    }
  }

  function deviceIcons(parent, element, decorative = false) {
    const icons = [
      ['Silenced phone', 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M10 5h4 M11 19h2'],
      ['Muted notifications', 'M6 9a6 6 0 0 1 12 0c0 3.5 1 5.5 2.5 7l.5 1H3l.5-1C5 14.5 6 12.5 6 9z M10 20a2 2 0 0 0 4 0']
    ]
    const strike = 'M3 3l18 18'
    const container = element('div', 'silence-icons', undefined, parent)
    if (decorative) container.setAttribute('aria-hidden', 'true')
    for (const [label, path] of icons) {
      const doc = parent.ownerDocument
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('role', 'img')
      svg.setAttribute('aria-label', label)
      svg.setAttribute('fill', 'none')
      svg.setAttribute('stroke', 'currentColor')
      svg.setAttribute('stroke-width', '1.65')
      svg.setAttribute('stroke-linecap', 'round')
      svg.setAttribute('stroke-linejoin', 'round')
      for (const [d, className] of [[path], [strike, 'silence-icon-gap'], [strike, 'silence-icon-strike']]) {
        const shape = doc.createElementNS('http://www.w3.org/2000/svg', 'path')
        shape.setAttribute('d', d)
        if (className) shape.setAttribute('class', className)
        svg.appendChild(shape)
      }
      container.appendChild(svg)
    }
  }

  function overflows(node) {
    return node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1
  }

  function fitFontSize(node, minimum, isOverflowing = () => overflows(node)) {
    node.style.fontSize = ''
    let size = parseFloat(getComputedStyle(node).fontSize)
    if (!isOverflowing() || size <= minimum) return
    node.style.fontSize = `${minimum}px`
    if (isOverflowing()) return
    let low = 1
    let high = Math.ceil(size - minimum)
    while (low < high) {
      const step = Math.floor((low + high) / 2)
      node.style.fontSize = `${Math.max(minimum, size - step)}px`
      if (isOverflowing()) low = step + 1
      else high = step
    }
    node.style.fontSize = `${Math.max(minimum, size - low)}px`
  }

  function fitContentFont(node) {
    fitFontSize(node, 12)
  }

  // The Chinese prayer steps are shorter than the English, so let them grow, then spread them, until the column ends where the English one does.
  function fillChineseColumn(host, scale) {
    const column = host.querySelector('.text-column.text-zh')
    const english = host.querySelector('.text-column.text-en')
    if (!column || !english) return
    const steps = Array.from(column.children).filter(child => child.textContent.trim())
    for (const step of steps) step.style.marginBottom = ''
    fitFontSize(column, 12)
    // A size chosen in Personalisation is respected.
    if (parseFloat(getComputedStyle(column).getPropertyValue('--field-scale')) !== 1) return
    // Trailing blank paragraphs do not count as content.
    const bottom = node => Array.from(node.children).reduce((lowest, child) =>
      child.textContent.trim() ? Math.max(lowest, child.getBoundingClientRect().bottom) : lowest, 0)
    const limit = bottom(english)
    const fits = () => !overflows(column) && bottom(column) <= limit
    let fitting = parseFloat(getComputedStyle(column).fontSize)
    if (!limit || !fits()) return
    let tooBig = fitting * 1.3
    column.style.fontSize = `${tooBig}px`
    if (fits()) fitting = tooBig
    else {
      for (let iteration = 0; iteration < 8; iteration++) {
        const size = (fitting + tooBig) / 2
        column.style.fontSize = `${size}px`
        if (fits()) fitting = size
        else tooBig = size
      }
    }
    column.style.fontSize = `${fitting}px`
    const slack = (limit - bottom(column)) / scale
    if (steps.length > 1 && slack > 1) {
      const gap = parseFloat(getComputedStyle(steps[0]).marginBottom) + Math.min(slack / (steps.length - 1), 16)
      for (const step of steps.slice(0, -1)) step.style.marginBottom = `${gap}px`
    }
  }

  function fitClockTime(host) {
    const time = host.querySelector('.clock-time')
    if (!time || time.hidden) return
    time.style.fontSize = ''
    const style = getComputedStyle(time)
    let size = parseFloat(style.fontSize)
    const date = host.classList?.contains('welcome-layout-side') ? host.querySelector('.clock-date') : null
    const dateWidth = date && !date.hidden ? date.clientWidth : 0
    if (dateWidth) {
      time.style.width = 'max-content'
      const matchedSize = size * dateWidth / time.clientWidth
      size = style.getPropertyValue('--field-scale').trim() === '1' ? matchedSize * 0.95 : Math.min(size, matchedSize)
      time.style.fontSize = `${size}px`
    }
    const doesOverflow = () => overflows(time) || (dateWidth && time.clientWidth > dateWidth + 1)
    if (doesOverflow() && size > 24) {
      // Same result as stepping down 1px at a time from the starting size, found with a binary search.
      const start = size
      let low = 1
      let high = Math.ceil(start - 24)
      while (low < high) {
        const step = Math.floor((low + high) / 2)
        time.style.fontSize = `${start - step}px`
        if (doesOverflow()) low = step + 1
        else high = step
      }
      time.style.fontSize = `${start - low}px`
    }
    time.style.width = ''
  }

  function updateWelcomeClock(host, data, now = new Date()) {
    if (data.type !== 'welcome') return false
    const time = host.querySelector('.clock-time')
    if (!time) return true
    const timeValue = (data.clock24 ? dateFormatters.time24 : dateFormatters.time12).format(now)
    if (time.textContent !== timeValue) time.textContent = timeValue
    const scheduleSecond = localSecondKey(now)
    if (time.dataset.scheduleSecond === scheduleSecond) return false
    time.dataset.scheduleSecond = scheduleSecond

    const section = host.querySelector('.welcome-next-service')
    const next = data.scheduleEnabled ? nextService(data.serviceSchedule, now) : null
    if (next?.name !== section?.dataset.name || (next && section.dataset.start !== String(next.start.getTime()))) return true

    const date = host.querySelector('.clock-date')
    const dateKey = localDateKey(now)
    if (date && date.dataset.date !== dateKey) {
      date.textContent = formatDate(now)
      date.dataset.date = dateKey
      if (!date.hidden) fitContentFont(date)
      fitClockTime(host)
    }
    return false
  }

  const opticalContexts = new WeakMap()
  function matchHeadingHeights(host) {
    // Fixed labels (slide headings, BIBLE VERSE, HYMNS) are all sized like the Hymnal heading, whatever their own letters are.
    const headingReference = language => typeof i18n !== 'undefined' && language ? i18n.translate(language, 'projection.hymnal') : undefined
    const fields = host.querySelectorAll('.optical-english-heading')
    if (!fields.length) return
    let context = opticalContexts.get(host.ownerDocument)
    if (!context) {
      context = host.ownerDocument.createElement('canvas').getContext('2d')
      if (!context) return
      opticalContexts.set(host.ownerDocument, context)
    }
    for (const english of fields) {
      const chinese = english.parentElement.querySelector('.chinese-line, .fixed-label-zh')
      english.style.removeProperty('--optical-scale')
      if (!chinese || !english.textContent.trim() || !chinese.textContent.trim()) continue
      const height = (node, text) => {
        const style = getComputedStyle(node)
        context.font = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`
        const metrics = context.measureText(text ?? node.textContent.trim())
        return metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent
      }
      const fixed = chinese.classList?.contains('fixed-label-zh')
      const englishHeight = height(english, fixed ? headingReference('en') : undefined)
      const chineseHeight = height(chinese, fixed ? headingReference(host.lang) : undefined)
      if (englishHeight > 0 && chineseHeight > 0) english.style.setProperty('--optical-scale', chineseHeight / englishHeight)
    }
  }

  // Optical top and bottom of all text in a node, so spacing follows the visible glyphs rather than the line boxes.
  function textInkBounds(node, scale) {
    const doc = node.ownerDocument
    const context = opticalContexts.get(doc)
    if (!context || !doc.createTreeWalker) return null
    const range = doc.createRange()
    const walker = doc.createTreeWalker(node, 4)
    let top = Infinity
    let bottom = -Infinity
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const value = text.textContent.trim()
      const parent = text.parentElement
      if (!value || parent.closest('[hidden]')) continue
      const style = getComputedStyle(parent)
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const metrics = context.measureText(value)
      range.selectNodeContents(text)
      const bounds = range.getBoundingClientRect()
      if (!bounds.height) continue
      top = Math.min(top, bounds.top + (metrics.fontBoundingBoxAscent - metrics.actualBoundingBoxAscent) * scale)
      bottom = Math.max(bottom, bounds.bottom - (metrics.fontBoundingBoxDescent - metrics.actualBoundingBoxDescent) * scale)
    }
    return Number.isFinite(top) && Number.isFinite(bottom) ? { top, bottom } : null
  }

  // The logo image is letterboxed and has a transparent top edge, so measure where its artwork actually starts.
  function logoInkTop(node) {
    const bounds = node.getBoundingClientRect()
    if (!node.classList?.contains('slide-logo')) return bounds.top
    const drawn = Math.min(bounds.height, bounds.width * logoAspect)
    return bounds.top + (bounds.height - drawn) / 2 + drawn * .013
  }

  // Centre the visible hymn text between the divider and the highest footer item, including the HYMNS label.
  function balanceHymnContent(host, rule, content, scale) {
    content.style.paddingTop = ''
    content.style.paddingBottom = ''
    const ink = textInkBounds(content, scale)
    if (!ink) return
    const footerTop = Math.min(...Array.from(host.querySelectorAll('.slide-footer, .slide-service-label, .slide-reminder, .slide-logo'))
      .filter(node => !node.hidden).map(logoInkTop), host.getBoundingClientRect().bottom)
    const shift = ((footerTop - ink.bottom) - (ink.top - rule.getBoundingClientRect().bottom)) / 2 / scale
    if (Math.abs(shift) < .5) return
    if (shift > 0) content.style.paddingTop = `${shift * 2}px`
    else content.style.paddingBottom = `${-shift * 2}px`
  }

  const pairedFontSizes = new WeakMap()
  function titleInkBottom(title, scale) {
    const fields = Array.from(title.querySelectorAll('.renderer-text-field')).filter(node => node.textContent.trim())
    if (!fields.length) return title.getBoundingClientRect().bottom
    const context = opticalContexts.get(title.ownerDocument)
    if (!context) return title.getBoundingClientRect().bottom
    return Math.max(...fields.map(node => {
      const style = getComputedStyle(node)
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const metrics = context.measureText(node.textContent.trim())
      const lineHeight = parseFloat(style.lineHeight)
      const fontHeight = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent
      if (!Number.isFinite(lineHeight) || !Number.isFinite(fontHeight)) return node.getBoundingClientRect().bottom
      const padding = (lineHeight - fontHeight) / 2 + metrics.fontBoundingBoxDescent - metrics.actualBoundingBoxDescent
      return node.getBoundingClientRect().bottom - padding * scale
    }))
  }

  function matchBilingualHeights(host) {
    // Fixed labels (slide headings, BIBLE VERSE, HYMNS) are all sized like the Hymnal heading, whatever their own letters are.
    const headingReference = language => typeof i18n !== 'undefined' && language ? i18n.translate(language, 'projection.hymnal') : undefined
    const pairs = [
      ['.english-line', '.chinese-line'],
      ['.fixed-label-en', '.fixed-label-zh'],
      ['.text-en', '.text-zh'],
      ['.hymn-caption-en', '.hymn-caption-zh']
    ]
    let context = opticalContexts.get(host.ownerDocument)
    for (const [englishSelector, chineseSelector] of pairs) {
      for (const english of host.querySelectorAll(englishSelector)) {
        const chinese = english.parentElement.querySelector(chineseSelector)
        if (!chinese) continue
        const previous = pairedFontSizes.get(chinese)
        if (previous && chinese.style.fontSize === previous.applied) chinese.style.fontSize = previous.original
        chinese.style.top = ''
        chinese.style.position = ''
        pairedFontSizes.delete(chinese)
        if (!english.textContent.trim() || !chinese.textContent.trim()) continue
        if (!context) {
          context = host.ownerDocument.createElement('canvas').getContext('2d')
          if (!context) return
          opticalContexts.set(host.ownerDocument, context)
        }
        const fixed = englishSelector === '.fixed-label-en'
        const metrics = (node, text) => {
          const style = getComputedStyle(node)
          context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
          return context.measureText(text ?? node.textContent.trim())
        }
        const englishReference = fixed ? headingReference('en') : undefined
        const chineseReference = fixed ? headingReference(host.lang) : undefined
        const englishMetrics = metrics(english, englishReference)
        const chineseMetrics = metrics(chinese, chineseReference)
        const englishHeight = englishMetrics.actualBoundingBoxAscent + englishMetrics.actualBoundingBoxDescent
        const chineseHeight = chineseMetrics.actualBoundingBoxAscent + chineseMetrics.actualBoundingBoxDescent
        if (englishHeight > 0 && chineseHeight > 0) {
          const original = chinese.style.fontSize
          const title = english.parentElement.classList?.contains('slide-title')
            || english.parentElement.classList?.contains('service-title')
            || english.parentElement.classList?.contains('slide-heading')
          const englishStyle = getComputedStyle(english)
          const chineseStyle = getComputedStyle(chinese)
          const englishScale = parseFloat(englishStyle.getPropertyValue?.('--field-scale')) || 1
          const chineseScale = parseFloat(chineseStyle.getPropertyValue?.('--field-scale')) || 1
          const size = parseFloat(chineseStyle.fontSize) * englishHeight / chineseHeight
            * chineseScale / englishScale * (title ? 1.06 : 1)
          chinese.style.fontSize = `${size}px`
          pairedFontSizes.set(chinese, { original, applied: chinese.style.fontSize })
          if (fixed) {
            const adjusted = metrics(chinese, chineseReference)
            chinese.style.position = 'relative'
            chinese.style.top = `${englishMetrics.actualBoundingBoxDescent - adjusted.actualBoundingBoxDescent}px`
          }
        }
      }
    }
  }

  function fit(host) {
    const frame = host.parentElement
    if (!frame.clientWidth || !frame.clientHeight) return true
    // Embedded players need the actual viewport, not a scaled 720px iframe.
    if (host.className?.split(' ').includes('slide-embedded')) {
      host.style.width = '100%'
      host.style.height = '100%'
      host.style.transform = 'translate(-50%, -50%)'
      return true
    }
    host.style.width = ''
    let width = frame.clientWidth
    let frameHeight = frame.clientHeight
    if (frame.getBoundingClientRect) {
      const bounds = frame.getBoundingClientRect()
      const style = getComputedStyle(frame)
      width = bounds.width - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0)
      frameHeight = bounds.height - (parseFloat(style.borderTopWidth) || 0) - (parseFloat(style.borderBottomWidth) || 0)
    }
    const height = 720 * frameHeight / width
    host.style.height = `${height}px`
    const scale = width / 720
    host.style.transform = `translate(-50%, -50%) scale(${scale})`
    if (host.className === 'slide-canvas slide-pdf') {
      root.PDFPresenter?.resize(host)
      return true
    }
    matchHeadingHeights(host)
    matchBilingualHeights(host)
    const time = host.querySelector('.clock-time')
    const title = host.querySelector('.slide-title, .slide-heading, .service-title')
    const rule = host.querySelector('.slide-rule')
    const content = host.querySelector('.slide-content')
    let titleLimit
    let titleOverflows
    let titleOverflowsAtSize
    // Line wrapping makes the fit non-monotonic, so after the quick search try every larger size and keep the biggest that fits.
    const fitTitleSize = minimum => {
      fitFontSize(title, minimum, titleOverflowsAtSize)
      const chosen = parseFloat(title.style?.fontSize)
      if (!chosen) return
      title.style.fontSize = ''
      const natural = parseFloat(getComputedStyle(title).fontSize)
      for (let size = Math.floor(natural); size > chosen; size--) {
        title.style.fontSize = `${size}px`
        if (!titleOverflowsAtSize()) return
      }
      title.style.fontSize = `${chosen}px`
    }
    const serviceTitle = title && !rule && title.classList.contains('service-title')
    // Only sermon titles (Service title, Service hymns, Bible reference) can opt out of automatic sizing.
    const sermonTitle = title && (title.classList?.contains('service-title') || title.classList?.contains('slide-title'))
    const autoFit = !(sermonTitle && host.classList?.contains('titles-no-autofit'))
    if (title) {
      if (rule) {
        rule.hidden = false
        rule.style.top = ''
        titleLimit = rule.getBoundingClientRect().top
        if (title.classList?.contains('slide-title')
          && (host.classList.contains('slide-hymns') || host.classList.contains('match-hymn-title'))) {
          title.style.fontSize = ''
          titleLimit = host.getBoundingClientRect().top + Math.max(height * .301, 122) * scale
        }
      }
      titleOverflows = () => rule
        ? title.getBoundingClientRect().bottom > titleLimit - 8 * scale
        : serviceTitle && (() => {
          const canvas = host.getBoundingClientRect()
          const logo = host.querySelector('.slide-logo')
          const serviceLabel = host.querySelector('.slide-service-label')
          const footer = host.querySelector('.slide-footer')
          const reminder = host.querySelector('.slide-reminder')
          const safeTop = Math.max(canvas.top + 16 * scale,
            logo && !logo.hidden ? logo.getBoundingClientRect().bottom + 16 * scale : canvas.top,
            serviceLabel && !serviceLabel.hidden ? serviceLabel.getBoundingClientRect().bottom + 16 * scale : canvas.top)
          const safeBottom = Math.min(canvas.bottom - 16 * scale,
            footer && !footer.hidden ? footer.getBoundingClientRect().top - 16 * scale : canvas.bottom,
            reminder && !reminder.hidden ? reminder.getBoundingClientRect().top - 16 * scale : canvas.bottom)
          const bounds = title.getBoundingClientRect()
          return bounds.left < canvas.left || bounds.right > canvas.right
            || bounds.top < safeTop || bounds.bottom > safeBottom || overflows(title)
        })()
      // The Chinese line is sized from the English in pixels, so it must follow every trial size or the title shrinks far too much.
      titleOverflowsAtSize = () => {
        matchBilingualHeights(host)
        return titleOverflows()
      }
      if (!serviceTitle && autoFit) fitTitleSize(14)
      if (rule && content) {
        const hasTitle = Boolean(title.textContent.trim())
        const titleBottom = (titleInkBottom(title, scale) - host.getBoundingClientRect().top) / scale
        const ruleTop = titleBottom + (hasTitle ? 12 : 0)
        rule.hidden = !hasTitle
        rule.style.top = `${ruleTop}px`
        content.style.top = `${ruleTop + 14}px`
      }
    }
    for (const selector of ['.welcome-message', '.welcome-reminder', '.welcome-next-service', '.device-banner', '.slide-service-label']) {
      const node = host.querySelector(selector)
      if (!node) continue
      fitFontSize(node, selector === '.device-banner' ? 14 : 8)
    }
    const reminder = host.querySelector('.slide-reminder')
    if (reminder) {
      const text = reminder.querySelector('.reminder-text')
      // Fit both languages together so custom font sizes and spacing stay proportional.
      text.style.zoom = ''
      const overflow = reminder.scrollWidth - reminder.clientWidth
      if (overflow > 0) text.style.zoom = (text.offsetWidth - overflow - 1) / text.offsetWidth
    }
    if (rule && !rule.hidden && host.classList.contains('slide-hymns')) {
      const footer = host.querySelector('.slide-footer, .slide-service-label') || reminder || host.querySelector('.slide-logo')
      const inset = content.getBoundingClientRect().top - rule.getBoundingClientRect().bottom
      const footerHeight = host.getBoundingClientRect().bottom - footer.getBoundingClientRect().top
      content.style.bottom = `${(footerHeight + inset) / scale}px`
    }
    const communionBodies = Array.from(host.querySelectorAll('.communion-text, .communion-hymn-lines'))
    if (communionBodies.length) communionBodies.forEach(fitContentFont)
    else if (content) fitContentFont(content)
    for (const node of host.querySelectorAll('.renderer-text-field')) {
      if (node === time || node.hidden || node.classList.contains('slide-service-label')
        || (serviceTitle && node.parentElement === title)
        || (!autoFit && title.contains?.(node))) continue
      fitFontSize(node, 12)
    }
    // Fit the paired titles together after the surrounding text has its final dimensions.
    if (serviceTitle && autoFit) fitTitleSize(1)
    if (time) fitClockTime(host)
    matchBilingualHeights(host)
    if (title && rule && content && !rule.hidden) {
      const ruleTop = (titleInkBottom(title, scale) - host.getBoundingClientRect().top) / scale + 12
      rule.style.top = `${ruleTop}px`
      content.style.top = `${ruleTop + 14}px`
      if (communionBodies.length) communionBodies.forEach(fitContentFont)
      else fitContentFont(content)
      matchBilingualHeights(host)
    }
    if (host.classList?.contains('slide-prayer')) fillChineseColumn(host, scale)
    if (rule && !rule.hidden && content && host.classList?.contains('slide-hymns')) balanceHymnContent(host, rule, content, scale)
    const titleFits = !title || (rule
      ? rule.hidden || titleInkBottom(title, scale) <= rule.getBoundingClientRect().top
      : !serviceTitle || !titleOverflows())
    return titleFits && !communionBodies.some(overflows) &&
      !Array.from(host.querySelectorAll('.slide-content, .bilingual, .bible-numbers, .device-banner, .slide-reminder, .clock-date, .slide-service-label, .clock-time, .welcome-sidebar, .welcome-reminder, .welcome-clock, .welcome-next-service')).some(node => !node.hidden && overflows(node))
  }

  const api = { titleBreak, slides, optionalSlides, projectorRatios, projectorFrameSize, layouts, isCustomSlide, isSavedSlide, supportsWebsite, normalizeOutputOrder, moveOutputSlide, reorderOutputSlide, textStyleFields, styleFieldsFor, defaults, defaultBodyZhColor, migrateLabelColors, normalize, slideForOutput, chineseText, setSlidePresets, hymnNumbers, setHymnTitles, hymnTitle, visibleHymns, communionParts, communionStyles, fontFamilies, websiteSlides, websiteURL, googleSlidesEmbedURL, youtubeURL, clock, validServiceSchedule, nextService, render, updateWelcomeClock, fit, textSizes, textLimit, textAttributes, prayerRuns }
  if (commonJS) module.exports = api
  else root.Presentation = api
})(typeof window !== 'undefined' ? window : globalThis)
