const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const presentation = require('../src/presentation')
const { createSlideCatalog } = require('../src/tabs/slide-catalog')

test('all twelve reference slides have distinct editable fields and defaults', () => {
  assert.equal(presentation.slides.length, 12)
  assert.equal(new Set(presentation.slides.map(slide => slide.id)).size, 12)
  for (const slide of presentation.slides) {
    const defaults = presentation.defaults(slide.id)
    assert.equal(defaults.type, slide.id)
    for (const field of slide.fields) assert.ok(field in defaults, field)
  }
  assert.equal(presentation.defaults('communion').showReminder, false)
  assert.equal(presentation.defaults('prayer').showReminder, false)
  assert.equal(presentation.defaults('bible').showReminder, true)
  assert.equal(presentation.defaults('prayer').bodyEn.split('\n').length, 6)
  assert.equal(presentation.defaults('prayer').bodyZh.split('\n').length, 6)
})

test('projector output order handles hidden, added and deleted slides independently of editor order', () => {
  const defaults = ['welcome', 'service', 'hymns', 'bible', 'hymnal']
  assert.deepEqual(presentation.normalizeOutputOrder(undefined, defaults), defaults)
  let order = presentation.normalizeOutputOrder(['bible', 'stale', 'bible', 'welcome'], [...defaults, 'custom-1'])
  assert.deepEqual(order, ['bible', 'welcome', 'service', 'hymns', 'hymnal', 'custom-1'])
  order = presentation.moveOutputSlide(order, ['bible', 'service', 'hymns', 'hymnal', 'custom-1'], 'service', -1)
  assert.deepEqual(order, ['service', 'bible', 'welcome', 'hymns', 'hymnal', 'custom-1'])
  order = presentation.moveOutputSlide(order, ['service', 'bible', 'hymns', 'hymnal', 'custom-1'], 'bible', 1)
  assert.deepEqual(order, ['service', 'welcome', 'hymns', 'bible', 'hymnal', 'custom-1'])
  assert.deepEqual(presentation.moveOutputSlide(order, ['service', 'bible'], 'service', -1), order)
  assert.deepEqual(presentation.reorderOutputSlide(order, 'hymnal', 'service', false),
    ['hymnal', 'service', 'welcome', 'hymns', 'bible', 'custom-1'])
  assert.deepEqual(presentation.reorderOutputSlide(order, 'service', 'bible', true),
    ['welcome', 'hymns', 'bible', 'service', 'hymnal', 'custom-1'])
  assert.deepEqual(presentation.reorderOutputSlide(order, 'service', 'missing', false), order)
  assert.deepEqual(presentation.reorderOutputSlide(['welcome', 'hidden', 'service', 'bible'], 'bible', 'welcome', false),
    ['bible', 'welcome', 'hidden', 'service'])
  assert.deepEqual(presentation.reorderOutputSlide(['welcome', 'hidden', 'service', 'bible'], 'welcome', 'bible', true),
    ['hidden', 'service', 'bible', 'welcome'])
  assert.deepEqual(presentation.reorderOutputSlide(order, 'service', 'service', true), order)
  assert.deepEqual(presentation.normalizeOutputOrder(order, [...defaults, 'custom-2']),
    ['service', 'welcome', 'hymns', 'bible', 'hymnal', 'custom-2'])
})

test('both saved orders keep hidden slides but omit unsaved and deleted custom slides', () => {
  const drafts = { 'custom-2': { customTitle: 'Choir' } }
  const saved = {
    drafts, hiddenSlides: ['pdf'], outputOrder: ['pdf', 'custom-2', 'welcome'], editorOrder: ['custom-2', 'bible', 'pdf']
  }
  const catalog = createSlideCatalog({ presentation, drafts, saved, t: key => key })
  const added = catalog.addCustom()
  assert.equal(added, 'custom-1')
  const snapshot = catalog.snapshot(drafts)
  for (const key of ['editorOrder', 'outputOrder']) {
    assert.deepEqual(snapshot[key].slice(0, 3), saved[key])
    assert.equal(snapshot[key].includes(added), false)
  }
  drafts[added] = { customTitle: ' Not a draft any more ' }
  drafts['custom-2'].customTitle = 'New choir name'
  const output = catalog.describeOutput('pdf')
  assert.equal(output.liveLabel, 'slides.pdf')
  assert.equal(output.slides.some(slide => slide.id === 'pdf'), false)
  assert.equal(output.slides[0].label, 'New choir name')
  assert.equal(output.slides.at(-1).label, 'Not a draft any more')
  catalog.removeCustom('custom-2')
  const next = catalog.snapshot(drafts)
  for (const key of ['editorOrder', 'outputOrder']) {
    assert.equal(next[key].at(-1), added)
    assert.equal(next[key].includes('custom-2'), false)
  }
})

test('Personalisation keeps a valid target when a slide is hidden or deleted while editing PDF', () => {
  const catalog = createSlideCatalog({ presentation, drafts: {}, t: key => key })
  assert.equal(catalog.styleTarget('devices', 'pdf'), 'devices')
  catalog.hiddenSlides.add('devices')
  assert.equal(catalog.styleTarget('devices', 'pdf'), 'bible')
  assert.equal(catalog.styleTarget('devices', 'welcome'), 'welcome')
  const id = catalog.addCustom()
  assert.equal(catalog.styleTarget(id, 'pdf'), id)
  catalog.removeCustom(id)
  assert.equal(catalog.styleTarget(id, 'pdf'), 'bible')
})

test('reorder position is screen-reader-only while save errors remain visible', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/tabs/service.html'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  const controls = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  assert.match(html, /id="output-reorder-position" class="output-position-announcement" role="status"/)
  assert.ok(html.indexOf('id="output-slides"') < html.indexOf('id="output-reorder"'))
  assert.match(css, /\.output-position-announcement\s*\{[^}]*clip:\s*rect\(0, 0, 0, 0\)/)
  assert.match(controls, /get\('output-reorder-position'\), 'output\.position'/)
  assert.match(controls, /get\('output-reorder-status'\), 'storage\.saveFailed'/)
})

test('identity fonts are bundled and loaded by both admin and projector pages', () => {
  const root = path.join(__dirname, '../src')
  const identityStyles = fs.readFileSync(path.join(root, 'styles/identity.css'), 'utf8')
  const fonts = [
    'source-sans-pro/SourceSansPro-Light.woff2',
    'source-sans-pro/SourceSansPro-Regular.woff2',
    'source-sans-pro/SourceSansPro-Semibold.woff2',
    'playfair-display/PlayfairDisplay-Regular.woff2',
    'playfair-display/PlayfairDisplay-Bold.woff2'
  ]
  for (const font of fonts) {
    assert.ok(fs.existsSync(path.join(root, 'fonts', font)), font)
    assert.ok(identityStyles.includes(font), font)
    assert.equal(fs.readFileSync(path.join(root, 'fonts', font)).subarray(0, 4).toString(), 'wOF2')
  }
  assert.ok(fonts.reduce((sum, font) => sum + fs.statSync(path.join(root, 'fonts', font)).size, 0) < 500_000)
  assert.match(identityStyles, /SourceSansPro-Light\.woff2[\s\S]*?font-weight: 300;/)
  assert.match(identityStyles, /SourceSansPro-Semibold\.woff2[\s\S]*?font-weight: 600 900;/)
  assert.doesNotMatch(identityStyles, /SourceSansPro-Bold\.otf/)
  assert.equal(fs.existsSync(path.join(root, 'fonts/source-sans-pro/SourceSansPro-Bold.otf')), false)
  for (const page of ['admin.html', 'projector.html']) {
    assert.match(fs.readFileSync(path.join(root, page), 'utf8'), /styles\/identity\.css/)
  }
  assert.equal(presentation.defaults('communion').breadFont, 'Source Sans Pro')
  assert.equal(presentation.normalize({ type: 'communion', breadFont: 'Arial' }).breadFont, 'Arial')
})

test('Welcome messages default to regular weight while allowing bold overrides', () => {
  const styles = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(styles, /\.welcome-message \.english-line\s*\{[^}]*font-weight:\s*400;/)
  assert.match(styles, /\.welcome-message \.chinese-line\s*\{[^}]*font-weight:\s*400;/)
  const { host, nodes } = makeHost()
  presentation.render(host, { type: 'welcome', welcomeEn: 'Welcome', welcomeZh: '歡迎', styleWelcomeEnBold: 'true', styleWelcomeZhBold: 'true' })
  assert.equal(nodes.find(node => node.textContent === 'Welcome').style.fontWeight, '700')
  assert.equal(nodes.find(node => node.textContent === '歡迎').style.fontWeight, '700')
})

test('slide rerenders reuse the decoded logo element for the same canvas', () => {
  const { host } = makeHost()
  presentation.render(host, { type: 'bible' })
  const logo = host.children.find(node => node.className === 'slide-logo')
  const original = logo.src
  presentation.render(host, { type: 'hymnal', slideLanguage: 'zh-Hans' })
  assert.equal(host.children.find(node => node.className === 'slide-logo'), logo)
  assert.notEqual(logo.src, original)
  assert.equal(logo.alt, 'True Jesus Church 真耶稣教会')
  presentation.render(host, { type: 'hymnal', slideLanguage: 'zh-Hant' })
  assert.equal(logo.src, original)
})

test('text style metadata and flat defaults cover visible fields without changing existing defaults', () => {
  for (const slide of presentation.slides) {
    const fields = presentation.textStyleFields[slide.id] || []
    assert.equal(new Set(fields.map(field => field.key)).size, fields.length)
    const defaults = presentation.defaults(slide.id)
    for (const field of fields) {
      assert.equal(defaults[`style${field.key}Size`], 100)
      assert.equal(defaults[`style${field.key}Color`], field.color)
      assert.equal(defaults[`style${field.key}Bold`], '')
      assert.equal(defaults[`style${field.key}Italic`], '')
      assert.equal(defaults[`style${field.key}Underline`], '')
    }
  }
  assert.equal(presentation.defaults('bible').styleTitleEnColor, '#000000')
  assert.equal(presentation.defaults('bible').styleTitleZhColor, '#23356f')
  for (const [type, keys] of [
    ['bible', ['BibleLabelEn', 'BibleLabelZh']],
    ['hymns', ['HymnsLabelEn', 'HymnsLabelZh']]
  ]) {
    for (const key of keys) {
      assert.equal(presentation.defaults(type)[`style${key}Color`], '#000000')
      assert.equal(presentation.normalize({ type, [`style${key}Color`]: '#123456' })[`style${key}Color`], '#123456')
    }
  }
  for (const type of ['hymnal', 'requests', 'announcements', 'communion', 'prayer', 'times']) {
    assert.equal(presentation.defaults(type).styleHeadingEnColor, '#000000')
    assert.equal(presentation.defaults(type).styleHeadingZhColor, '#000000')
  }
  assert.equal(presentation.defaults('welcome').styleReminderZhColor, '#000000')
  assert.equal(presentation.defaults('welcome').styleWelcomeZhColor, '#23356f')
  assert.equal(presentation.defaults('service').styleReminderZhColor, '#ffffff')
  assert.equal(presentation.defaults('welcome').styleClockSize, 100)
  assert.equal(presentation.defaults('welcome').styleDateColor, '#ffffff')
  assert.equal('styleCommunionHymnsSize' in presentation.defaults('communion'), false)
  assert.equal('styleBreadSize' in presentation.defaults('communion'), false)
  assert.equal('styleCupSize' in presentation.defaults('communion'), false)
  assert.equal(presentation.defaults('communion').styleBreadLabelSize, 100)
})

test('text style normalization clamps sizes and restores invalid colors to slide defaults', () => {
  const data = presentation.normalize({
    type: 'bible', styleTitleEnSize: 250, styleTitleZhSize: 20,
    styleTitleEnColor: '#12abEF', styleTitleZhColor: 'red',
    styleVerseSize: Infinity, styleChapterSize: '150'
  })

  assert.equal(data.styleTitleEnSize, 200)
  assert.equal(data.styleTitleZhSize, 50)
  assert.equal(data.styleTitleEnColor, '#12abEF')
  assert.equal(data.styleTitleZhColor, '#23356f')
  assert.equal(data.styleVerseSize, 100)
  assert.equal(data.styleChapterSize, 100)
  assert.deepEqual(presentation.normalize(data), data)
  assert.equal(presentation.normalize({ type: 'welcome', styleReminderEnColor: '#bad' }).styleReminderEnColor, '#000000')
})

test('legacy hymn and Bible label defaults migrate once without changing other colours', () => {
  for (const [type, english, chinese] of [
    ['bible', 'styleBibleLabelEnColor', 'styleBibleLabelZhColor'],
    ['hymns', 'styleHymnsLabelEnColor', 'styleHymnsLabelZhColor']
  ]) {
    const draft = { type, [english]: '#23356F', [chinese]: '#123456', styleTitleZhColor: '#23356f' }
    const migrated = presentation.migrateLabelColors(draft)
    assert.equal(migrated[english], '#000000')
    assert.equal(migrated[chinese], '#123456')
    assert.equal(migrated.styleTitleZhColor, '#23356f')
    assert.equal(draft[english], '#23356F')
    assert.equal(presentation.migrateLabelColors(draft, 1)[english], '#23356F')
  }
  const communion = { type: 'communion', styleCommunionHymnsLabelEnColor: '#23356f' }
  assert.deepEqual(presentation.migrateLabelColors(communion), communion)
})

test('legacy two-column drafts adopt black once without resetting personalised colours', () => {
  for (const type of ['announcements', 'requests', 'times', 'custom-1']) {
    const draft = { type, layout: 'wide-right', styleBodyZhColor: '#23356f', styleBodyEnColor: '#123456' }
    assert.deepEqual(presentation.migrateLabelColors(draft, 1), { ...draft, styleBodyZhColor: '#000000' })
    assert.deepEqual(presentation.migrateLabelColors(draft, 2), draft)
    const custom = { ...draft, styleBodyZhColor: '#456789' }
    assert.deepEqual(presentation.migrateLabelColors(custom, 1), custom)
  }
  const stacked = { type: 'times', layout: 'one', styleBodyZhColor: '#23356f' }
  assert.deepEqual(presentation.migrateLabelColors(stacked, 1), stacked)
})

test('text appearance controls normalize safely and render per field', () => {
  const data = presentation.normalize({
    type: 'custom-1', customTitle: 'Sunday gathering', bodyEn: 'Bring lunch',
    styleHeadingEnBold: 'true', styleHeadingEnItalic: 'true', styleHeadingEnUnderline: 'true',
    styleHeadingEnAlign: 'right', styleHeadingEnLineSpacing: '1.5', styleHeadingEnLetterSpacing: 2,
    styleBodyEnAlign: 'center', styleBodyEnLineSpacing: '1.8', styleBodyEnLetterSpacing: -1
  })
  assert.equal(data.styleHeadingEnAlign, 'right')
  assert.equal(data.styleHeadingEnLineSpacing, '1.5')
  assert.equal(data.styleHeadingEnLetterSpacing, 2)
  assert.equal(presentation.normalize({
    type: 'custom-1', styleHeadingEnAlign: 'justify', styleHeadingEnLineSpacing: '9',
    styleHeadingEnLetterSpacing: 20
  }).styleHeadingEnAlign, '')
  const normalized = presentation.normalize({
    type: 'custom-1', styleHeadingEnAlign: 'justify', styleHeadingEnLineSpacing: '9',
    styleHeadingEnLetterSpacing: 20
  })
  assert.equal(normalized.styleHeadingEnLineSpacing, '')
  assert.equal(normalized.styleHeadingEnLetterSpacing, 10)
  const regular = presentation.normalize({ type: 'custom-1', styleHeadingEnBold: 'false' })
  assert.equal(regular.styleHeadingEnBold, 'false')

  const { host, nodes } = makeHost()
  presentation.render(host, data)
  const heading = nodes.find(node => node.textContent === 'Sunday gathering')
  const body = nodes.find(node => node.className.split(' ').includes('text-column'))
  assert.equal(heading.style.fontWeight, '700')
  assert.equal(heading.style.fontStyle, 'italic')
  assert.equal(heading.style.textDecoration, 'underline')
  assert.equal(heading.style.textAlign, 'right')
  assert.equal(heading.style.lineHeight, '1.5')
  assert.equal(heading.style.letterSpacing, '2px')
  assert.equal(body.style.textAlign, 'center')
  assert.equal(body.style.lineHeight, '1.8')
  assert.equal(body.style.letterSpacing, '-1px')

  const regularSlide = makeHost()
  presentation.render(regularSlide.host, { type: 'custom-1', customTitle: 'Sunday gathering', styleHeadingEnBold: 'false' })
  assert.equal(regularSlide.nodes.find(node => node.textContent === 'Sunday gathering').style.fontWeight, '400')
})

function makeHost() {
  const nodes = []
  const document = {
    createElement(tag) {
      const node = {
        tag, ownerDocument: document, className: '', textContent: '', children: [], style: {
          setProperty(key, value) { this[key] = value }
        }, dataset: {},
        appendChild(child) { this.children.push(child); this.lastChild = child },
        removeChild(child) {
          this.children.splice(this.children.indexOf(child), 1)
          this.lastChild = this.children.at(-1)
        },
        setAttribute(key, value) { this[key] = value },
        addEventListener() {}
      }
      node.classList = { add: name => { node.className += ` ${name}` } }
      nodes.push(node)
      return node
    },
    createElementNS(namespace, tag) {
      return this.createElement(tag)
    }
  }
  const host = {
    ownerDocument: document, children: [], style: { setProperty() {} },
    replaceChildren() { this.children = []; nodes.length = 0 },
    appendChild(child) { this.children.push(child) },
    querySelector(selector) {
      const className = selector.slice(1)
      return nodes.find(node => node.className.split(' ').includes(className)) || null
    }
  }
  return { host, nodes }
}

test('formatted drafts round-trip through output with inline styles, paragraphs and list numbering', () => {
  const draft = {
    type: 'announcements', bodyEn: 'Today\nOne\nTwo\n\nMore', bodyZh: '聚會',
    richText: {
      bodyEn: [
        { insert: 'Today' }, { insert: '\n', attributes: { header: 2, align: 'center' } },
        { insert: 'On', attributes: { bold: true, italic: true, color: '#123456', size: '125%' } },
        { insert: 'e' }, { insert: '\n', attributes: { list: 'ordered' } },
        { insert: 'Two' }, { insert: '\n', attributes: { list: 'ordered' } },
        { insert: '\nMore' }, { insert: '\n', attributes: { list: 'ordered', indent: 1 } }
      ],
      bodyZh: [
        { insert: '聚會', attributes: { underline: true, strike: true, background: '#fff29a' } },
        { insert: '\n', attributes: { list: 'bullet' } }
      ]
    }
  }
  const data = presentation.slideForOutput(JSON.parse(JSON.stringify(presentation.normalize(draft))))
  assert.deepEqual(data.richText, draft.richText)
  const { host, nodes } = makeHost()
  presentation.render(host, data)
  assert.equal(host.querySelector('.rich-heading-2').style.textAlign, 'center')
  const markers = nodes.filter(node => node.className.startsWith('rich-marker'))
  assert.deepEqual(markers.map(node => node.style.counterReset || node.textContent), ['ordinal 1', 'ordinal 2', 'ordinal 1', '•'])
  assert.equal(markers[2].className, 'rich-marker lower-alpha')
  assert.equal(nodes.find(node => node.textContent === 'More').style.fontSize, undefined)
  const selected = nodes.find(node => node.textContent === 'On').style
  assert.equal(selected.fontWeight, '700')
  assert.equal(selected.fontStyle, 'italic')
  assert.equal(selected.color, '#123456')
  assert.equal(selected.fontSize, '125%')
  assert.equal(nodes.find(node => node.textContent === 'e').style.color, undefined)
  const chinese = nodes.find(node => node.textContent === '聚會').style
  assert.equal(chinese.textDecoration, 'underline line-through')
  assert.equal(chinese.backgroundColor, '#fff29a')
})

test('discard mismatched, embedded or unsupported formatting without losing plain text', () => {
  const data = { type: 'requests', bodyEn: '<img>', bodyZh: '代禱' }
  for (const ops of [
    null, [{ insert: 'old\n', attributes: { bold: true } }],
    [{ insert: { image: 'x' } }], [{ insert: { formula: 'x' } }], [{ insert: { video: 'https://example.test' } }]
  ]) {
    const normalized = presentation.normalize({ ...data, richText: { bodyEn: ops } })
    assert.deepEqual(normalized.richText, {})
    assert.equal(normalized.bodyEn, data.bodyEn)
  }
  const richText = {
    bodyEn: [{ insert: '<img>', attributes: { bold: true, color: 'url(x)', size: '900%', link: 'x' } },
      { insert: '\n', attributes: { indent: 900, list: 'html', align: 'bad', header: 8 } }],
    englishTitle: [{ insert: '\n', attributes: { list: 'ordered' } }]
  }
  const normalized = presentation.normalize({ ...data, richText })
  assert.deepEqual(normalized.richText, { bodyEn: [{ insert: '<img>', attributes: { bold: true } }, { insert: '\n' }] })
  const { host, nodes } = makeHost()
  presentation.render(host, normalized)
  assert.equal(nodes.find(node => node.textContent === '<img>').tag, 'span')
})

test('prayer editor and slide derive emphasis without treating it as saved formatting', () => {
  const prayer = presentation.defaults('prayer')
  for (const [key, phrases] of [
    ['bodyEn', ['“In the name of the Lord Jesus Christ I pray.”', '“Hallelujah!”', '“Amen.”']],
    ['bodyZh', ['「奉主耶穌聖名禱告」', '「哈利路亞，讚美主耶穌」', '「阿們」']]
  ]) {
    const runs = [...presentation.prayerRuns([{ insert: prayer[key] }])]
    assert.equal(runs.map(run => run.insert).join(''), prayer[key])
    assert.deepEqual(runs.filter(run => run.emphasis).map(run => run.insert), phrases)
  }
  const runs = [...presentation.prayerRuns([{ insert: '“First\nSecond” 「阿們」' }])]
  assert.deepEqual(runs.filter(run => run.emphasis).map(run => run.insert), ['「阿們」'])
  assert.deepEqual(presentation.textAttributes({ prayerEmphasis: true, underline: true }), { underline: true })
})

test('changing script preserves formatted defaults in both directions and never rewrites custom or cleared text', () => {
  for (const [type, key, firstWords] of [['welcome', 'welcomeZh', '欢迎'], ['prayer', 'bodyZh', '带着']]) {
    const original = presentation.defaults(type)
    const text = original[key]
    original.richText[key] = [
      { insert: text.slice(0, 2), attributes: { bold: true } },
      { insert: `${text.slice(2)}\n` }
    ]
    const simplified = presentation.normalize(original, 'zh-Hans')
    assert.deepEqual(simplified.richText[key][0], { insert: firstWords, attributes: { bold: true } })
    assert.equal(simplified.richText[key].map(op => op.insert).join(''), `${simplified[key]}\n`)
    assert.equal(original.richText[key][0].insert, text.slice(0, 2))
    assert.deepEqual(presentation.normalize(simplified, 'zh-Hant'), original)
    for (const custom of ['', `${text} 自訂`]) {
      const richText = { [key]: [{ insert: `${custom}\n`, attributes: { italic: true } }] }
      const draft = presentation.normalize({ type, [key]: custom, richText }, 'zh-Hans')
      assert.equal(draft[key], custom)
      assert.deepEqual(draft.richText, richText)
    }
  }
})

test('formatted welcome and communion text retains line breaks and prayer quotes span multiple runs', () => {
  for (const [type, key] of [['welcome', 'welcomeZh'], ['communion', 'bread'], ['communion', 'cup']]) {
    const { host, nodes } = makeHost()
    presentation.render(host, {
      type, [key]: '主\n', richText: { [key]: [{ insert: '主', attributes: { bold: true } }, { insert: '\n\n' }] }
    })
    assert.equal(nodes.find(node => node.textContent === '主').style.fontWeight, '700')
    assert.equal(nodes.filter(node => node.className === 'rich-line').length, 2)
  }
  const { host, nodes } = makeHost()
  presentation.render(host, {
    type: 'prayer', bodyEn: 'Say “Amen.”', bodyZh: '',
    richText: { bodyEn: [{ insert: 'Say “A' }, { insert: 'men', attributes: { bold: true } }, { insert: '.”\n' }] }
  })
  const quotes = nodes.filter(node => node.className.includes('prayer-emphasis'))
  assert.equal(quotes.flatMap(node => node.children).map(node => node.textContent).join(''), '“Amen.”')
})

test('weekly schedules keep a session until ten minutes after it starts, then roll to the next and across weeks', () => {
  const schedule = [
    { name: 'Sabbath Service 安息日聚會', day: 6, start: '10:00' },
    { name: 'Bible Study', day: 6, start: '14:00' },
    { name: 'Sunday service', day: 0, start: '09:00' }
  ]
  const saturday = new Date(2026, 11, 19, 9, 59, 59)
  assert.equal(presentation.nextService(schedule, saturday).name, 'Sabbath Service 安息日聚會')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 10)).name, 'Sabbath Service 安息日聚會')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 10, 9, 59, 999)).name, 'Sabbath Service 安息日聚會')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 10, 10)).name, 'Bible Study')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 12)).name, 'Bible Study')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 14, 9, 59, 999)).name, 'Bible Study')
  const sunday = presentation.nextService(schedule, new Date(2026, 11, 19, 14, 10))
  assert.equal(sunday.name, 'Sunday service')
  assert.equal(sunday.start.getDate(), 20)
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 20, 9, 5)).name, 'Sunday service')
  const next = presentation.nextService(schedule, new Date(2026, 11, 20, 10))
  assert.equal(next.name, 'Sabbath Service 安息日聚會')
  assert.equal(next.start.getDate(), 26)
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 24, 9)).start.getDate(), 26)
  assert.equal(presentation.nextService([], saturday), null)
  assert.equal(presentation.validServiceSchedule([{ name: 'Bad', day: 7, start: '25:00' }]), false)
  assert.throws(() => presentation.nextService([{ name: '', day: 1, start: '09:00' }], saturday), /Invalid/)
})

test('dated special events replace weekly services for their entire local calendar day', () => {
  const schedule = [
    { name: 'Weekly', day: 6, start: '09:00' },
    { name: 'Evening weekly', day: 6, start: '19:00' },
    { name: 'Conference', date: '2026-12-19', start: '14:00' },
    { name: 'Second session', date: '2026-12-19', start: '16:00' },
    { name: 'Christmas gathering', date: '2026-12-26', start: '12:00' }
  ]
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 8)).name, 'Conference')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 14)).name, 'Conference')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 15)).name, 'Second session')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 16, 9)).name, 'Second session')
  const next = presentation.nextService(schedule, new Date(2026, 11, 19, 17))
  assert.equal(next.name, 'Christmas gathering')
  assert.deepEqual([next.start.getFullYear(), next.start.getMonth(), next.start.getDate()], [2026, 11, 26])
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 26, 12, 9)).name, 'Christmas gathering')
  const weeklyAfter = presentation.nextService(schedule, new Date(2026, 11, 26, 13))
  assert.equal(weeklyAfter.name, 'Weekly')
  assert.deepEqual([weeklyAfter.start.getFullYear(), weeklyAfter.start.getMonth(), weeklyAfter.start.getDate()], [2027, 0, 2])
  assert.equal(presentation.nextService([{ name: 'Past', date: '2026-12-19', start: '14:00' }], new Date(2026, 11, 20)), null)
  assert.equal(presentation.validServiceSchedule([{ name: 'Leap', date: '2028-02-29', start: '12:00' }]), true)
  for (const date of ['2027-02-29', '2026-13-01', '2026-04-31', '2026-1-01']) {
    assert.equal(presentation.validServiceSchedule([{ name: 'Invalid', date, start: '10:00' }]), false)
  }
  assert.equal(presentation.validServiceSchedule([{ name: 'Ambiguous', day: 6, date: '2026-12-19', start: '10:00' }]), false)
  assert.deepEqual(presentation.normalize({ type: 'welcome', serviceSchedule: schedule }).serviceSchedule, schedule)
  const dstWeek = [
    { name: 'Weekly', day: 0, start: '09:00' },
    { name: 'Special', date: '2026-03-08', start: '11:00' }
  ]
  const duringSpecial = presentation.nextService(dstWeek, new Date(2026, 2, 8, 11, 5))
  assert.equal(duringSpecial.name, 'Special')
  assert.equal(duringSpecial.start.getDate(), 8)
  assert.equal(duringSpecial.start.getHours(), 11)
  const afterSpecial = presentation.nextService(dstWeek, new Date(2026, 2, 8, 12))
  assert.equal(afterSpecial.name, 'Weekly')
  assert.equal(afterSpecial.start.getDate(), 15)
  assert.equal(afterSpecial.start.getHours(), 9)
})

test('each session stays current for exactly ten minutes after its start, including the final special session', () => {
  const schedule = [
    { name: 'First', date: '2026-12-19', start: '14:00' },
    { name: 'Second', date: '2026-12-19', start: '14:03' }
  ]
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 13)).name, 'First')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 14, 4)).name, 'First')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 14, 9, 59, 999)).name, 'First')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 14, 10)).name, 'Second')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 14, 12, 59, 999)).name, 'Second')
  assert.equal(presentation.nextService(schedule, new Date(2026, 11, 19, 14, 13)), null)
  const weekly = [{ name: 'Weekly', day: 6, start: '14:00' }]
  assert.equal(presentation.nextService(weekly, new Date(2026, 11, 19, 14, 5)).start.getDate(), 19)
  assert.equal(presentation.nextService(weekly, new Date(2026, 11, 19, 14, 10)).start.getDate(), 26)
  assert.equal(presentation.nextService(weekly, new Date(2026, 11, 22, 1, 59)).start.getDate(), 26)
  assert.equal(presentation.nextService(weekly, new Date(2026, 11, 23, 2)).start.getDate(), 26)
  const lateNight = [{ name: 'Vigil', day: 5, start: '23:55' }]
  assert.equal(presentation.nextService(lateNight, new Date(2026, 11, 19, 0, 3)).start.getDate(), 18)
  assert.equal(presentation.nextService(lateNight, new Date(2026, 11, 19, 0, 5)).start.getDate(), 25)
  const duplicate = [
    { name: 'First listed', day: 6, start: '14:00' },
    { name: 'Same start', day: 6, start: '14:00' }
  ]
  assert.equal(presentation.nextService(duplicate, new Date(2026, 11, 19, 14, 1)).name, 'First listed')
})

test('Welcome renders the next weekly service and preserves schedules through normalization', () => {
  const schedule = [{ name: 'Bible Study 查經', day: 6, start: '14:00' }]
  const data = presentation.normalize(JSON.parse(JSON.stringify({ type: 'welcome', serviceSchedule: schedule })))
  assert.deepEqual(data.serviceSchedule, schedule)
  const slide = makeHost()
  presentation.render(slide.host, data, new Date(2026, 11, 19, 10))
  assert.equal(slide.host.querySelector('.welcome-next-label').children.map(node => node.textContent).join(''), 'NEXT SESSION · 下一個聚會')
  assert.ok(slide.nodes.some(node => node.className === 'welcome-next-name' && node.textContent === 'Bible Study 查經'))
  const simplified = makeHost()
  presentation.render(simplified.host, { ...data, slideLanguage: 'zh-Hans' }, new Date(2026, 11, 19, 10))
  assert.equal(simplified.host.querySelector('.welcome-next-label').children.map(node => node.textContent).join(''), 'NEXT SESSION · 下一个聚会')
  assert.equal(simplified.host.querySelector('.welcome-next-name').textContent, 'Bible Study 查經')
  const nextTime = slide.nodes.find(node => node.className === 'welcome-next-time')
  assert.equal(nextTime.children.length, 0)
  assert.match(nextTime.textContent, /^Saturday 19 December · /)
  const empty = makeHost()
  presentation.render(empty.host, { type: 'welcome' })
  assert.equal(empty.nodes.some(node => node.className === 'welcome-next-service'), false)
  const disabled = makeHost()
  presentation.render(disabled.host, { ...data, scheduleEnabled: false }, new Date(2026, 11, 19, 10))
  assert.equal(disabled.nodes.some(node => node.className === 'welcome-next-service'), false)
  assert.deepEqual(presentation.normalize({ ...data, scheduleEnabled: false }).serviceSchedule, schedule)
  assert.equal(presentation.normalize({ ...data, scheduleEnabled: false }).scheduleEnabled, false)
})

test('individual fonts survive draft storage and leave unconfigured text on its original font', () => {
  const savedDraft = JSON.stringify({
    type: 'bible', englishTitle: 'Title', chineseTitle: '題目', englishBook: 'John',
    styleTitleEnFont: 'Georgia', styleEnglishBookFont: 'Playfair Display',
    styleTitleZhFont: 'Unsupported font'
  })
  const draft = presentation.normalize(JSON.parse(savedDraft))
  assert.equal(draft.styleTitleZhFont, '')
  const { host, nodes } = makeHost()
  presentation.render(host, draft)
  const fontFor = text => nodes.find(node => node.textContent === text).style.fontFamily
  assert.equal(fontFor('Title'), '"Georgia", var(--slide-font)')
  assert.equal(fontFor('John'), '"Playfair Display", var(--slide-font)')
  assert.equal(fontFor('題目'), undefined)

  nodes.length = 0
  presentation.render(host, { ...draft, styleTitleEnFont: '' })
  assert.equal(fontFor('Title'), undefined)
  assert.equal(fontFor('John'), '"Playfair Display", var(--slide-font)')
})

test('title normalization trims surrounding whitespace while preserving internal spaces and body text', () => {
  for (const type of ['bible', 'hymns', 'service', 'custom-1']) {
    const data = presentation.normalize({ type, englishTitle: ' \t Sunday  Service \n',
      chineseTitle: '\u3000 安息日 聚會 \u3000', customTitle: '  Custom  slide  ', bodyEn: '  Body text  ' })
    assert.equal(data.englishTitle, 'Sunday  Service')
    assert.equal(data.chineseTitle, '安息日 聚會')
    if (type === 'custom-1') {
      assert.equal(data.customTitle, 'Custom  slide')
      assert.equal(data.bodyEn, '  Body text  ')
    }
    assert.equal(presentation.normalize({ type, englishTitle: ' \t\n ' }).englishTitle, '')
  }
})

test('Bible reference titles match Service hymns only when the option is on, otherwise they stay smaller', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const sizes = (lines, scale, match) => ['hymns', 'bible'].map(type => {
    const classes = new Set(['slide-title'])
    const title = {
      style: {}, textContent: 'Shared sermon title',
      classList: {
        contains: name => classes.has(name),
        add: name => classes.add(name),
        toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name) }
      },
      getBoundingClientRect() {
        const size = parseFloat(this.style.fontSize) || (type === 'hymns' || match ? 36 : 28)
        return { bottom: (16 + size * lines) * scale }
      }
    }
    const rule = { style: {}, getBoundingClientRect: () => {
      const top = (parseFloat(rule.style.top) || (type === 'hymns' ? 122 : 97)) * scale
      return { top, bottom: top + scale }
    } }
    const content = { style: {}, getBoundingClientRect: () => ({ top: parseFloat(content.style.top) * scale }) }
    const host = {
      parentElement: { clientWidth: 720 * scale, clientHeight: 405 * scale }, style: {},
      classList: { contains: name => name === `slide-${type}` || (match && type === 'bible' && name === 'match-hymn-title') },
      getBoundingClientRect: () => ({ top: 0, bottom: 405 * scale }),
      querySelector: selector => selector === '.slide-title, .slide-heading, .service-title' ? title
        : selector === '.slide-rule' ? rule : selector === '.slide-content' ? content
          : selector === '.slide-footer, .slide-service-label' ? { getBoundingClientRect: () => ({ top: 370 * scale }) } : null,
      querySelectorAll: () => []
    }
    const context = vm.createContext({
      getComputedStyle: () => ({ fontSize: String(type === 'hymns' || match ? 36 : 28) }),
      matchHeadingHeights() {}, matchBilingualHeights() {}, overflows: () => false,
      titleInkBottom: () => title.getBoundingClientRect().bottom,
      fitContentFont() {}, balanceHymnContent() {}
    })

    vm.runInContext(source.slice(source.indexOf('  function fitFontSize('), source.indexOf('  function fitClockTime(')), context)
    vm.runInContext(source.slice(source.indexOf('  function fit(host)'), source.indexOf('  const api =')), context)
    context.fit(host)
    const initial = type === 'hymns' || match ? 36 : 28
    const size = parseFloat(title.style.fontSize) || initial
    context.fit(host)
    assert.equal(parseFloat(title.style.fontSize) || initial, size)
    return size
  })
  for (const scale of [0.5, 1, 2]) {
    const long = sizes(4, scale, true)
    assert.equal(long[0], long[1])
    assert.ok(long.every(size => size < 36))
    assert.deepEqual(sizes(1, scale, true), [36, 36])
    assert.deepEqual(sizes(1, scale, false), [36, 28])
  }
})

test('the Bible reference title-size option defaults off and only marks Bible slides', () => {
  assert.equal(presentation.normalize({ type: 'bible' }).matchHymnTitleSize, false)
  assert.equal(presentation.normalize({ type: 'bible', matchHymnTitleSize: 'true' }).matchHymnTitleSize, false)
  const render = (type, matchHymnTitleSize) => {
    const h = makeHost()
    presentation.render(h.host, { type, matchHymnTitleSize, englishTitle: 'Title' })
    return h.host.className
  }
  assert.match(render('bible', true), /\bmatch-hymn-title\b/)
  assert.doesNotMatch(render('bible', false), /match-hymn-title/)
  assert.doesNotMatch(render('hymns', true), /match-hymn-title/)
})

test('default English headings and Bible books receive optical sizing without changing custom fonts or body text', () => {
  for (const primaryLanguage of ['en', 'zh-Hant']) {
    const h = makeHost()
    presentation.render(h.host, { type: 'bible', primaryLanguage,
      englishTitle: 'Title', chineseTitle: '題目', englishBook: 'Genesis', chineseBook: '創世記' })
    for (const text of ['Title', 'Genesis', 'BIBLE VERSE']) {
      assert.match(h.nodes.find(node => node.textContent.trim() === text).className, /optical-english-heading/)
    }
    for (const text of ['題目', '創世記']) {
      assert.doesNotMatch(h.nodes.find(node => node.textContent === text).className, /optical-english-heading/)
    }
  }
  const custom = makeHost()
  presentation.render(custom.host, { type: 'bible', englishTitle: 'Title', englishBook: 'Genesis',
    styleTitleEnFont: 'Georgia', styleEnglishBookFont: 'Playfair Display' })
  for (const text of ['Title', 'Genesis']) {
    assert.doesNotMatch(custom.nodes.find(node => node.textContent === text).className, /optical-english-heading/)
  }
  const styles = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(styles, /\.optical-english-heading\s*\{ font-size: calc\(1em \* var\(--optical-scale, 1\) \* var\(--field-scale, 1\)\); \}/)
})

test('optical heading matching uses actual glyph heights and updates when the words change', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const properties = {}
  const chinese = { textContent: '創世記' }
  const english = { textContent: 'Genesis', parentElement: { querySelector: () => chinese },
    style: { removeProperty: key => { delete properties[key] }, setProperty: (key, value) => { properties[key] = value } } }
  let canvases = 0
  const document = { createElement: () => {
    canvases++
    return { getContext: () => ({ measureText: text => ({
      actualBoundingBoxAscent: text === '創世記' ? 90 : text === 'Genesis' ? 70 : 85,
      actualBoundingBoxDescent: 0
    }) }) }
  } }
  const context = vm.createContext({ WeakMap, getComputedStyle: () => ({ fontStyle: 'normal', fontWeight: '600', fontFamily: 'Source Sans Pro' }) })
  vm.runInContext(source.slice(source.indexOf('  const opticalContexts'), source.indexOf('  function fit(host)')), context)
  const host = { ownerDocument: document, querySelectorAll: () => [english] }
  context.matchHeadingHeights(host)
  assert.equal(properties['--optical-scale'], 90 / 70)
  english.textContent = 'Sunday Service'
  context.matchHeadingHeights(host)
  assert.equal(properties['--optical-scale'], 90 / 85)
  assert.equal(canvases, 1)
  chinese.textContent = ''
  context.matchHeadingHeights(host)
  assert.equal(properties['--optical-scale'], undefined)
})

test('all bilingual pair types match Chinese glyph height to English, including custom fonts and reversed order', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  for (const selector of ['.english-line', '.fixed-label-en', '.text-en', '.hymn-caption-en']) {
    const chinese = { textContent: '中文', style: { fontSize: '' } }
    const english = { textContent: 'English', parentElement: { querySelector: () => chinese } }
    const context = vm.createContext({
      opticalContexts: new WeakMap(),
      pairedFontSizes: new WeakMap(),
      getComputedStyle: node => ({ fontStyle: 'normal', fontWeight: '400',
        fontSize: node === english ? '30px' : '40px', fontFamily: 'Georgia' })
    })
    vm.runInContext(source.slice(source.indexOf('  function matchBilingualHeights('), source.indexOf('  function fit(host)')), context)
    const host = {
      ownerDocument: { createElement: () => ({ getContext: () => ({
        measureText: text => ({ actualBoundingBoxAscent: text === 'English' ? 24 : 36, actualBoundingBoxDescent: 0 })
      }) }) },
      querySelectorAll: query => query === selector ? [english] : []
    }
    context.matchBilingualHeights(host)
    assert.equal(chinese.style.fontSize, `${40 * 24 / 36}px`)
    context.matchBilingualHeights(host)
    assert.equal(chinese.style.fontSize, `${40 * 24 / 36}px`)
    english.textContent = ''
    context.matchBilingualHeights(host)
    assert.equal(chinese.style.fontSize, '')
  }
})

test('inline hymn and Bible labels align visible glyph bottoms without stretching', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  for (const text of ['HYMNS', 'BIBLE VERSE']) {
    const chinese = { textContent: '經文', style: { fontSize: '' } }
    const english = { textContent: text, parentElement: { querySelector: () => chinese } }
    const canvas = { measureText: value => ({
      actualBoundingBoxAscent: value === text ? 20 : 18,
      actualBoundingBoxDescent: value === text ? 0 : 2
    }) }
    const context = vm.createContext({
      opticalContexts: new WeakMap(), pairedFontSizes: new WeakMap(),
      getComputedStyle: () => ({ fontStyle: 'normal', fontWeight: '600', fontSize: '30px', fontFamily: 'Arial' })
    })
    vm.runInContext(source.slice(source.indexOf('  function matchBilingualHeights('), source.indexOf('  function fit(host)')), context)
    const host = {
      ownerDocument: { createElement: () => ({ getContext: () => canvas }) },
      querySelectorAll: selector => selector === '.fixed-label-en' ? [english] : []
    }
    context.matchBilingualHeights(host)
    assert.equal(chinese.style.fontSize, '30px')
    assert.equal(chinese.style.top, '-2px')
    assert.equal(chinese.style.position, 'relative')
    assert.equal(chinese.style.transform, undefined)
    chinese.textContent = ''
    context.matchBilingualHeights(host)
    assert.equal(chinese.style.top, '')
    assert.equal(chinese.style.position, '')
  }
})

test('the footer reminder is one line of mixed text that is never resized or offset per language', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const english = { textContent: 'Turn Off/Silence', appendChild() {} }
  const chinese = { textContent: '請靜音', style: {}, appendChild() {} }
  english.parentElement = { querySelector: () => chinese }
  const context = vm.createContext({
    opticalContexts: new WeakMap(), pairedFontSizes: new WeakMap(),
    getComputedStyle: () => ({ fontStyle: 'normal', fontWeight: '400', fontSize: '10px', fontFamily: 'Arial' })
  })
  vm.runInContext(source.slice(source.indexOf('  function matchBilingualHeights('), source.indexOf('  function fit(host)')), context)
  const host = {
    ownerDocument: { createElement: () => ({ getContext: () => ({
      measureText: () => ({ actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    }) }) },
    querySelectorAll: selector => selector === '.reminder-en' ? [english] : []
  }
  context.matchBilingualHeights(host)
  assert.deepEqual(Object.keys(chinese.style), [])
  const css = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(css, /\.slide-reminder \.reminder-text \{ display: block; \}/)
})

test('Chinese titles receive a six percent optical increase without changing body text', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  for (const name of ['slide-title', 'service-title', 'slide-heading', 'body']) {
    const chinese = { textContent: '中文', style: { fontSize: '' } }
    const english = { textContent: 'Title', parentElement: {
      querySelector: () => chinese, classList: { contains: value => value === name }
    } }
    const context = vm.createContext({
      opticalContexts: new WeakMap(), pairedFontSizes: new WeakMap(),
      getComputedStyle: () => ({ fontStyle: 'normal', fontWeight: '600', fontSize: '30px', fontFamily: 'Arial' })
    })
    vm.runInContext(source.slice(source.indexOf('  function matchBilingualHeights('), source.indexOf('  function fit(host)')), context)
    const host = {
      ownerDocument: { createElement: () => ({ getContext: () => ({
        measureText: () => ({ actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 0 })
      }) }) },
      querySelectorAll: selector => selector === '.english-line' ? [english] : []
    }
    context.matchBilingualHeights(host)
    assert.equal(chinese.style.fontSize, `${30 * (name === 'body' ? 1 : 1.06)}px`)
  }
})

test('a fitted heading is checked against its relocated divider, not its original position', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const title = {
    textContent: 'HYMNAL 詩頌', classList: { contains: () => false },
    getBoundingClientRect: () => ({ bottom: 64 })
  }
  const rule = {
    hidden: false, style: { top: '' },
    getBoundingClientRect: () => ({ top: parseFloat(rule.style.top) || 54 })
  }
  const content = { style: {}, hidden: false }
  let contentOverflows = false
  const host = {
    parentElement: { clientWidth: 720, clientHeight: 405 },
    style: {}, className: 'slide-canvas slide-hymnal',
    classList: { contains: () => false },
    getBoundingClientRect: () => ({ top: 0 }),
    querySelector: selector => selector === '.slide-title, .slide-heading, .service-title' ? title
      : selector === '.slide-rule' ? rule : selector === '.slide-content' ? content : null,
    querySelectorAll: selector => selector.startsWith('.slide-content,') ? [content] : []
  }
  const context = vm.createContext({
    matchHeadingHeights() {}, matchBilingualHeights() {}, fitFontSize() {}, fitContentFont() {},
    titleInkBottom: () => 55, overflows: node => node === content && contentOverflows
  })
  vm.runInContext(source.slice(source.indexOf('  function fit(host)'), source.indexOf('  const api =')), context)
  assert.equal(context.fit(host), true)
  assert.equal(rule.style.top, '67px')
  assert.equal(content.style.top, '81px')
  assert.equal(context.fit(host), true)
  contentOverflows = true
  assert.equal(context.fit(host), false)
})

test('bilingual matching preserves independent Chinese and English size choices', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  for (const [enScale, zhScale] of [[1, 2], [2, 1], [1, .5]]) {
    const chinese = { textContent: '詩頌', scale: zhScale, style: { fontSize: '' } }
    const english = { textContent: 'HYMNAL', scale: enScale, parentElement: {
      querySelector: () => chinese, classList: { contains: name => name === 'slide-heading' }
    } }
    const context = vm.createContext({
      opticalContexts: new WeakMap(), pairedFontSizes: new WeakMap(),
      getComputedStyle: node => ({ fontStyle: 'normal', fontWeight: '600',
        fontSize: node.style?.fontSize || `${20 * node.scale}px`, fontFamily: 'Arial',
        getPropertyValue: () => String(node.scale) })
    })
    vm.runInContext(source.slice(source.indexOf('  function matchBilingualHeights('), source.indexOf('  function fit(host)')), context)
    const host = {
      ownerDocument: { createElement: () => ({ getContext: () => ({
        measureText: text => ({ actualBoundingBoxAscent: text === 'HYMNAL' ? 20 * enScale : 20 * zhScale, actualBoundingBoxDescent: 0 })
      }) }) },
      querySelectorAll: selector => selector === '.english-line' ? [english] : []
    }
    context.matchBilingualHeights(host)
    assert.equal(parseFloat(chinese.style.fontSize), 20 * zhScale * 1.06)
  }
})

test('hymns labels use the same optical sizing as Bible verse labels', () => {
  for (const type of ['hymns', 'bible']) {
    const h = makeHost()
    presentation.render(h.host, { type, showReminder: false })
    assert.ok(h.host.querySelector('.fixed-label-en').className.includes('optical-english-heading'))
  }
})

test('Communion Bread and Cup labels include Chinese in projector language order', () => {
  for (const slideLanguage of ['zh-Hant', 'zh-Hans']) {
    for (const primaryLanguage of ['en', slideLanguage]) {
      const h = makeHost()
      presentation.render(h.host, { type: 'communion', slideLanguage, primaryLanguage })
      const labels = h.nodes.filter(node => node.className.includes('communion-element-label'))
      assert.equal(labels.length, 2)
      const bread = slideLanguage === 'zh-Hans' ? '饼' : '餅'
      assert.deepEqual(labels.map(node => node.children.map(child => child.textContent.trim())),
        primaryLanguage === 'en' ? [['BREAD', bread], ['CUP', '杯']] : [[bread, 'BREAD'], ['杯', 'CUP']])
    }
  }
})

test('title divider spacing excludes invisible font descent and line leading', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const document = {}
  const field = { textContent: '拿答與亞比戶獻上凡火', getBoundingClientRect: () => ({ bottom: 200 }) }
  const context = vm.createContext({
    opticalContexts: new WeakMap([[document, { measureText: () => ({
      fontBoundingBoxAscent: 26, fontBoundingBoxDescent: 7, actualBoundingBoxDescent: 3
    }) }]]),
    getComputedStyle: () => ({ fontStyle: 'normal', fontWeight: '600', fontSize: '26px', fontFamily: 'Arial', lineHeight: '39px' })
  })
  vm.runInContext(source.slice(source.indexOf('  function titleInkBottom('), source.indexOf('  function matchBilingualHeights(')), context)
  const title = { ownerDocument: document, querySelectorAll: () => [field], getBoundingClientRect: () => ({ bottom: 200 }) }
  assert.equal(context.titleInkBottom(title, 2), 186)
  field.textContent = ''
  assert.equal(context.titleInkBottom(title, 2), 200)
})

test('renderer styles bilingual text, fixed labels, Bible numbers and selected hymn colors', () => {
  const bible = makeHost()
  presentation.render(bible.host, {
    type: 'bible', englishTitle: 'Title', chineseTitle: '題目',
    englishBook: 'John', chineseBook: '約翰福音', chapter: '3', verse: '16',
    service: 'Morning Service', showReminder: true,
    styleTitleEnSize: 125, styleTitleEnColor: '#123456',
    styleTitleZhColor: '#654321', styleServiceLabelSize: 140,
    styleServiceLabelColor: '#aabbcc', styleBibleLabelEnColor: '#112233',
    styleChapterSize: 150, styleChapterColor: '#234567',
    styleVerseSize: 75, styleVerseColor: '#765432'
  })
  const find = (nodes, className) => nodes.find(node => node.className.split(' ').includes(className))
  assert.equal(find(bible.nodes, 'english-line').style['--field-scale'], 1.25)
  assert.equal(find(bible.nodes, 'english-line').style.color, '#123456')
  assert.equal(find(bible.nodes, 'chinese-line').style.color, '#654321')
  assert.equal(find(bible.nodes, 'slide-service-label').style['--field-scale'], 1.4)
  assert.equal(find(bible.nodes, 'slide-service-label').style.color, '#aabbcc')
  assert.equal(find(bible.nodes, 'slide-service-label').style.fontWeight, '300')
  assert.equal(find(bible.nodes, 'fixed-label-en').style.color, '#112233')
  assert.deepEqual(find(bible.nodes, 'slide-content').children.map(node => node.className.split(' ')[0]), ['bible-label', 'bible-reference'])
  assert.equal(find(bible.nodes, 'bible-chapter').style['--field-scale'], 1.5)
  assert.equal(find(bible.nodes, 'bible-verse').style['--field-scale'], 0.75)
  assert.equal(find(bible.nodes, 'reminder-zh').style.color, '#ffffff')
  const customizedServiceLabel = makeHost()
  presentation.render(customizedServiceLabel.host, { type: 'bible', service: 'Sabbath', styleServiceLabelFont: 'Arial' })
  assert.equal(customizedServiceLabel.nodes.find(node => node.className.includes('slide-service-label')).style.fontWeight, undefined)
  for (const [chapter, verse, expected] of [['3', '16', '3:16'], ['3', '', '3'], ['', '16', '16'], ['', '', '']]) {
    const reference = makeHost()
    presentation.render(reference.host, { type: 'bible', chapter, verse })
    assert.equal(find(reference.nodes, 'bible-numbers').children.map(node => node.textContent).join(''), expected)
  }

  const hymns = makeHost()
  presentation.render(hymns.host, {
    type: 'hymns', hymnNumbers: '1,2', selectedHymn: '1',
    styleHymnsLabelZhSize: 135, styleHymnNumbersSize: 120,
    styleHymnNumbersColor: '#456789'
  })
  assert.ok(find(hymns.nodes, 'hymns-label'))
  assert.deepEqual(find(hymns.nodes, 'slide-content').children.map(node => node.className.split(' ')[0]), ['content-heading', 'hymn-number'])
  assert.equal(find(hymns.nodes, 'fixed-label-zh').style['--field-scale'], 1.35)
  assert.equal(find(hymns.nodes, 'hymn-number').style['--field-scale'], 1.2)
  assert.equal(find(hymns.nodes, 'hymn-number').style['--hymn-color'], '#456789')
  assert.match(find(hymns.nodes, 'hymn-line').className, /hymn-current/)
  assert.equal(hymns.nodes.find(node => node.className.includes('hymn-line') && !node.className.includes('hymn-current')).textContent, '2')

  const welcome = makeHost()
  presentation.render(welcome.host, {
    type: 'welcome', styleClockSize: 125, styleClockColor: '#abcdef',
    styleDateSize: 80, styleDateColor: '#fedcba'
  }, new Date(2026, 11, 13, 15, 7, 9))
  assert.equal(find(welcome.nodes, 'clock-time').style['--field-scale'], 1.25)
  assert.equal(find(welcome.nodes, 'clock-time').style.color, '#abcdef')
  assert.equal(find(welcome.nodes, 'clock-date').style['--field-scale'], 0.8)
  assert.equal(find(welcome.nodes, 'clock-date').style.color, '#fedcba')
})

test('Bible reference groups the available book names beside the numbers', () => {
  for (const [englishBook, chineseBook, bookLines] of [
    ['  John ', '約翰福音', ['John', '約翰福音']],
    [' ', '約翰福音', ['約翰福音']],
    ['John', '', ['John']],
    ['', '', []]
  ]) {
    const { host, nodes } = makeHost()
    presentation.render(host, {
      type: 'bible', englishBook, chineseBook, chapter: '3', verse: '16',
      styleChineseBookColor: '#123456'
    })
    const find = (list, className) => list.find(node => node.className.split(' ').includes(className))
    const reference = find(nodes, 'bible-reference')
    const [books, numbers] = bookLines.length ? reference.children : [null, reference.children[0]]
    assert.deepEqual(books?.children.map(node => node.textContent) || [], bookLines)
    assert.equal(numbers.children.map(node => node.textContent).join(''), '3:16')
    if (chineseBook) assert.equal(nodes.find(node => node.textContent === chineseBook).style.color, '#123456')
  }
})

test('Silence devices always shows both languages and shares the muted-device icons with Welcome', () => {
  const devices = makeHost()
  presentation.render(devices.host, {
    type: 'devices', showReminder: false, styleReminderZhColor: '#bde9f5'
  })
  const panel = devices.nodes.find(node => node.className === 'device-reminder')
  const [message, icons] = panel.children
  const [english, chinese] = message.children[0].children
  const { reminderEn, reminderZh } = presentation.defaults('devices')
  assert.equal(english.textContent, reminderEn)
  assert.equal(chinese.textContent, reminderZh)
  assert.equal(chinese.style.color, '#bde9f5')
  const pictograms = icons.children.map(icon => icon['aria-label'])
  assert.deepEqual(pictograms, ['Silenced phone', 'Muted notifications'])

  const welcome = makeHost()
  presentation.render(welcome.host, { type: 'welcome', showReminder: true })
  assert.deepEqual(welcome.nodes.filter(node => node.role === 'img').map(icon => icon['aria-label']), pictograms)
})

test('slide footer shows both device icons alongside both reminder languages', () => {
  for (const type of ['service', 'bible', 'communion']) {
    const slide = makeHost()
    presentation.render(slide.host, { type, showReminder: true })
    const reminder = slide.nodes.find(node => node.className === 'slide-reminder')
    const [icons, text] = reminder.children
    assert.equal(icons['aria-hidden'], 'true')
    assert.deepEqual(icons.children.map(icon => icon['aria-label']), ['Silenced phone', 'Muted notifications'])
    assert.deepEqual(text.children.map(node => node.textContent.trim()), [
      presentation.defaults().reminderEn, presentation.defaults().reminderZh
    ])
    const hidden = makeHost()
    presentation.render(hidden.host, { type, showReminder: false })
    assert.equal(hidden.nodes.some(node => node.className === 'slide-reminder'), false)
  }
})

test('the Bible service label sits with the reminder only when the footer is visible', () => {
  const service = 'Sabbath Service'
  const slide = makeHost()
  presentation.render(slide.host, { type: 'bible', service, showReminder: true })
  const footer = slide.nodes.find(node => node.className === 'slide-footer')
  assert.equal(footer.children[0].textContent, service)
  assert.equal(footer.children[1].className, 'slide-reminder')

  for (const payload of [{ type: 'bible', showReminder: false }, { type: 'service', showReminder: true }]) {
    const standalone = makeHost()
    presentation.render(standalone.host, { ...payload, service })
    assert.ok(standalone.host.children.some(node => node.textContent === service &&
      node.className.includes('slide-service-label')))
  }
})

test('custom slides keep independent titles and both content blocks through normalization', () => {
  const data = presentation.normalize({
    type: 'custom-2', customTitle: 'Sunday gathering', englishTitle: 'Shared title',
    bodyEn: 'Bring lunch', bodyZh: '12:30 PM', layout: 'one', embedWebsite: false
  })
  assert.equal(data.type, 'custom-2')
  assert.equal(data.embedWebsite, false)
  assert.deepEqual(presentation.normalize(data), data)
  assert.equal(presentation.normalize({ type: 'custom-0' }).type, 'bible')
  const classes = {
    one: ['text-columns-stacked'], centered: ['text-columns-stacked', 'text-columns-centered'],
    two: [], 'wide-left': ['text-columns-wide-left'], 'wide-right': ['text-columns-wide-right']
  }
  assert.deepEqual(presentation.layouts.map(layout => layout.id), Object.keys(classes))
  for (const [layout, expected] of Object.entries(classes)) {
    assert.equal(presentation.normalize({ ...data, layout }).layout, layout)
    const { host, nodes } = makeHost()
    presentation.render(host, { ...data, layout })
    assert.equal(nodes.find(node => node.className.includes('slide-heading')).children[0].textContent, 'Sunday gathering')
    const content = nodes.find(node => node.className.includes('text-columns'))
    assert.deepEqual(content.className.split(' ').filter(name => name.startsWith('text-columns-')), expected)
    assert.deepEqual(content.children.map(column => column.children[0].textContent),
      expected.includes('text-columns-stacked') ? ['Bring lunch'] : ['Bring lunch', '12:30 PM'])
  }
})

test('two-column content renders in black by default while stacked translations retain navy', () => {
  for (const type of ['announcements', 'requests', 'times', 'custom-1']) {
    for (const { id: layout, columns } of presentation.layouts) {
      const { host, nodes } = makeHost()
      presentation.render(host, { type, layout, bodyEn: 'Notice', bodyZh: '通知' })
      const colors = nodes.filter(node => node.className.split(' ').includes('text-column')).map(node => node.style.color)
      if (columns === 2) assert.deepEqual(colors, ['#000000', '#000000'])
      else if (type === 'custom-1') assert.deepEqual(colors, ['#000000'])
      else assert.deepEqual(colors, ['#000000', '#23356f'])
    }
  }
})

test('only slides with a content layout accept column settings, regardless of visibility options', () => {
  for (const type of ['requests', 'announcements', 'times']) {
    assert.equal(presentation.normalize({ type, layout: 'invalid' }).layout, 'two')
    assert.equal(presentation.normalize({ type, layout: 'one' }).layout, 'one')
  }
  for (const type of ['prayer', 'pdf', 'devices']) {
    assert.equal(presentation.normalize({ type, layout: 'one' }).layout, undefined)
  }
  const { host, nodes } = makeHost()
  presentation.render(host, { ...presentation.defaults('announcements'), bodyEn: 'Notice', bodyZh: '通知', layout: 'one' })
  assert.equal(nodes.find(node => node.className.includes('text-columns')).children.length, 2)
})

test('normalization preserves blank output, independent languages and legacy references', () => {
  assert.equal(presentation.normalize({ type: 'blank' }).type, 'blank')
  const data = presentation.normalize({ english: 'John', chinese: '約翰福音', chapter: '3', verse: '16–18' })
  assert.equal(data.type, 'bible')
  assert.equal(data.englishBook, 'John')
  assert.equal(data.chineseBook, '約翰福音')
  assert.equal(data.verse, '16–18')
  assert.equal(presentation.normalize({ englishTitle: 'Hello', chineseTitle: '' }).chineseTitle, '')
})

test('normalization guards field types and clamps text size', () => {
  assert.equal('notes' in presentation.normalize({ notes: 'Old saved additional text' }), false)
  assert.equal(presentation.normalize({ textSize: 500 }).textSize, 120)
  assert.equal(presentation.normalize({ textSize: 20 }).textSize, 70)
  assert.equal(presentation.normalize({ showReminder: 'false' }).showReminder, true)
  assert.equal(presentation.normalize({ bodyEn: { unsafe: true } }).bodyEn, '')
  const reminders = presentation.normalize({ reminderEn: 'Custom English', reminderZh: 'Custom Chinese' })
  assert.equal(reminders.reminderEn, presentation.defaults().reminderEn)
  assert.equal(reminders.reminderZh, presentation.defaults().reminderZh)
  assert.equal(presentation.normalize({ type: 'devices', showReminder: false }).reminderEn, presentation.defaults().reminderEn)
})

test('website embedding supports six built-in types plus custom slides and retains normal content', () => {
  for (const slide of presentation.slides) {
    const data = presentation.normalize({ type: slide.id, embedWebsite: true, websiteUrl: 'https://example.org/embed', bread: 'Saved bread' })
    assert.equal(data.embedWebsite, presentation.websiteSlides.includes(slide.id))
    assert.equal(data.websiteUrl, 'https://example.org/embed')
    assert.equal(data.bread, 'Saved bread')
  }
  assert.equal(presentation.normalize({ type: 'blank', embedWebsite: true }).embedWebsite, false)
  const custom = presentation.normalize({ type: 'custom-2', embedWebsite: true,
    websiteUrl: 'https://example.org/embed', customTitle: 'My website', bodyEn: 'Saved text' })
  assert.equal(custom.embedWebsite, true)
  assert.equal(custom.bodyEn, 'Saved text')
  assert.deepEqual(presentation.normalize(custom), custom)
  assert.equal(presentation.supportsWebsite('custom-2'), true)
  assert.equal(presentation.supportsWebsite('custom-0'), false)
})

test('custom website controls toggle text fields and preserve draft-only output behavior', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const elements = new Map()
  const context = vm.createContext({
    presentation, currentType: 'custom-2', hymnLimits: {},
    savesAutomatically: () => false,
    get: id => {
      if (!elements.has(id)) elements.set(id, { checked: false })
      return elements.get(id)
    }
  })
  vm.runInContext(source.slice(source.indexOf('  function configureWebsite()'),
    source.indexOf('  function readEditorDraft(')), context)
  context.configureWebsite()
  assert.equal(elements.get('website-controls').hidden, false)
  assert.equal(elements.get('slide-fields').hidden, false)
  assert.equal(elements.get('slide-update-actions').hidden, false)
  elements.get('embedWebsite').checked = true
  context.configureWebsite()
  assert.equal(elements.get('website-options').hidden, false)
  assert.equal(elements.get('slide-fields').hidden, true)
  assert.equal(elements.get('websiteUrl').required, true)
  assert.equal(elements.get('slide-update-actions').hidden, true)
  const writes = []
  Object.assign(context, {
    slideError() {}, storageError: '', scheduleDraftPreview() {}, selectYouTubeEditor() {},
    readEditorDraft: () => ({ data: { type: 'custom-2', embedWebsite: true, websiteUrl: 'https://example.org' } }),
    latestDrafts: () => ({ 'custom-2': { bodyEn: 'Saved text', customTitle: 'My site' } }),
    latestShared: () => ({}),
    scheduleSave: data => writes.push(data)
  })
  vm.runInContext(source.slice(source.indexOf('  function updateWebsite()'),
    source.indexOf('  function updateLiveDraft(')), context)
  context.updateWebsite()
  assert.equal(writes[0]['custom-2'].embedWebsite, true)
  assert.equal(writes[0]['custom-2'].bodyEn, 'Saved text')
  assert.equal(writes[0]['custom-2'].customTitle, 'My site')
})

test('website URL validation allows HTTPS embeds and rejects unsafe protocols and credentials', () => {
  assert.equal(presentation.websiteURL(' https://example.org/embed '), 'https://example.org/embed')
  for (const value of ['', 'invalid', 'javascript:alert(1)', 'file:///tmp/test', 'http://example.org', 'https://user:secret@example.org']) {
    assert.throws(() => presentation.websiteURL(value))
  }
})

test('custom slides embed videos and Google Slides and return to saved text when disabled', () => {
  for (const websiteUrl of ['https://youtu.be/abcdefghijk',
    'https://example.org/video.mp4', 'https://docs.google.com/presentation/d/e/example/pub']) {
    const { host } = makeHost()
    const data = { type: 'custom-3', customTitle: 'Custom media', bodyEn: 'Saved content',
      embedWebsite: true, websiteUrl }
    presentation.render(host, data)
    assert.ok(host.querySelector('.slide-website'))
    assert.equal(presentation.slideForOutput(data).type, 'custom-3')
    presentation.render(host, { ...data, embedWebsite: false })
    assert.equal(host.children.some(node => node.className.includes('slide-website')), false)
    assert.ok(host.querySelector('.text-columns'))
  }
})

test('published Google Slides links use the minimal embeddable endpoint and preserve other options', () => {
  const pub = 'https://docs.google.com/presentation/d/e/2PACX-example/pub?start=false&loop=false&delayms=3000#slide=id.test'
  const embedded = 'https://docs.google.com/presentation/d/e/2PACX-example/embed?start=false&loop=false&delayms=3000&rm=minimal#slide=id.test'
  assert.equal(presentation.websiteURL(pub), embedded)
  assert.equal(presentation.websiteURL(embedded), embedded)
  assert.equal(presentation.websiteURL('https://docs.google.com/presentation/d/e/2PACX-example/pub/'), 'https://docs.google.com/presentation/d/e/2PACX-example/embed?rm=minimal')
  assert.equal(presentation.websiteURL('https://docs.google.com/presentation/d/e/2PACX-example/embed?rm=0&start=true'), 'https://docs.google.com/presentation/d/e/2PACX-example/embed?rm=minimal&start=true')
  assert.equal(presentation.websiteURL('https://other.example/presentation/d/e/2PACX-example/pub'), 'https://other.example/presentation/d/e/2PACX-example/pub')
  assert.equal(presentation.websiteURL('https://docs.google.com/document/d/e/id/pub'), 'https://docs.google.com/document/d/e/id/pub')
})

test('embedded websites render sandboxed full-slide iframes and preserve them on preview refresh', () => {
  const nodes = []
  const doc = { createElement() {
    const node = { attributes: {}, dataset: {}, setAttribute(key, value) { this.attributes[key] = value },
      addEventListener() {}, style: {}, appendChild() {} }
    nodes.push(node)
    return node
  } }
  const host = { ownerDocument: doc, style: { setProperty() {} }, replaceChildren() { nodes.length = 0 },
    appendChild() {}, querySelector() { return nodes.find(node => node.className === 'slide-website') } }
  const data = { type: 'announcements', embedWebsite: true, websiteUrl: 'https://example.org/embed' }
  presentation.render(host, data)
  assert.equal(nodes.length, 1)
  const frame = nodes[0]
  assert.equal(frame.src, 'https://example.org/embed')
  assert.equal(frame.attributes.sandbox, 'allow-scripts allow-same-origin allow-forms allow-presentation')
  assert.equal(frame.attributes.referrerpolicy, 'no-referrer')
  presentation.render(host, data)
  assert.equal(nodes[0], frame)
  presentation.render(host, { ...data, websiteUrl: 'file:///bad' })
  assert.match(nodes[0].textContent, /Unable to embed website/)
  presentation.render(host, { ...data, type: 'custom-2', customTitle: 'My website' })
  assert.equal(nodes[0].src, data.websiteUrl)
  assert.equal(nodes[0].title, 'My website website')
  const customFrame = nodes[0]
  presentation.render(host, { ...data, type: 'custom-2', customTitle: 'My website' })
  assert.equal(nodes[0], customFrame)
  presentation.render(host, { ...data, type: 'custom-2', customTitle: '' })
  assert.ok(nodes[0].title)
})

test('YouTube links use an embedded player and autoplay only on the projector', () => {
  const links = [
    'https://www.youtube.com/watch?v=abcdefghijk&t=1m30s',
    'https://youtu.be/abcdefghijk?t=90',
    'https://m.youtube.com/shorts/abcdefghijk?t=90s',
    'https://www.youtube.com/live/abcdefghijk?start=90',
    'https://www.youtube.com/embed/abcdefghijk?start=90&cc_load_policy=1',
    'https://www.youtube-nocookie.com/embed/abcdefghijk?start=90&cc_load_policy=1'
  ]
  for (const websiteUrl of links) {
    for (const autoplayVideo of [false, true]) {
      const { host } = makeHost()
      presentation.render(host, { type: 'announcements', embedWebsite: true, websiteUrl }, new Date(), { autoplayVideo })
      const frame = host.children[0]
      const url = new URL(frame.src)
      assert.equal(frame.tag, 'iframe')
      const origin = websiteUrl.includes('youtube-nocookie.com') ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com'
      assert.equal(url.origin + url.pathname, `${origin}/embed/abcdefghijk`)
      assert.equal(url.searchParams.get('start'), '90')
      assert.equal(url.searchParams.get('autoplay'), autoplayVideo ? '1' : '0')
      assert.equal(url.searchParams.get('cc_load_policy'), '0')
      assert.equal(url.searchParams.get('enablejsapi'), '1')
      assert.equal(frame.allow, autoplayVideo ? 'autoplay; fullscreen' : 'fullscreen')
      assert.equal(frame.sandbox, 'allow-scripts allow-same-origin allow-forms allow-presentation')
    }
  }
  const { host } = makeHost()
  presentation.render(host, { type: 'announcements', embedWebsite: true, websiteUrl: 'https://youtube.com.example.org/watch?v=abcdefghijk' })
  assert.equal(host.children[0].src, 'https://youtube.com.example.org/watch?v=abcdefghijk')
})

test('direct videos keep controls and autoplay only on the projector without restarting on rerender', () => {
  let plays = 0
  const { host } = makeHost()
  function mockPlayback(document) {
    const createElement = document.createElement
    document.createElement = function (tag) {
      const node = createElement.call(this, tag)
      if (tag === 'video') node.play = () => { plays++; return Promise.resolve() }
      return node
    }
  }
  mockPlayback(host.ownerDocument)
  const data = { type: 'announcements', embedWebsite: true, websiteUrl: 'https://example.org/video.MP4?token=abc' }
  presentation.render(host, data)
  assert.equal(host.children[0].tag, 'video')
  assert.equal(host.children[0].controls, true)
  assert.equal(plays, 0)
  const live = makeHost()
  mockPlayback(live.host.ownerDocument)
  presentation.render(live.host, data, new Date(), { autoplayVideo: true })
  assert.equal(live.host.children[0].src, data.websiteUrl)
  assert.equal(plays, 1)
  const video = live.host.children[0]
  presentation.render(live.host, data, new Date(), { autoplayVideo: true })
  assert.equal(live.host.children[0], video)
  assert.equal(plays, 1)
})

test('direct video load failures display an alert over the player', () => {
  const { host } = makeHost()
  const createElement = host.ownerDocument.createElement
  let onError
  host.ownerDocument.createElement = function (tag) {
    const node = createElement.call(this, tag)
    if (tag === 'video') node.addEventListener = (event, listener) => { if (event === 'error') onError = listener }
    return node
  }
  presentation.render(host, { type: 'announcements', embedWebsite: true, websiteUrl: 'https://example.com/video.mp4' })
  onError()
  assert.equal(host.children[1].role, 'alert')
  assert.match(host.children[1].textContent, /Video failed to load/)
  const css = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(css, /\.slide-video \+ \.website-error\s*\{[^}]*position:\s*absolute/)
})

test('hymn windows follow selection and hold the final full group', () => {
  for (const [type, limit] of [['hymns', 2], ['hymnal', 3], ['communion', 3]]) {
    assert.equal(presentation.defaults(type).maxHymns, limit)
    const numbers = ['1', '2', '3', '4', '5']
    numbers.forEach((selectedHymn, index) => {
      const visible = presentation.visibleHymns({ type, hymnNumbers: numbers.join(', '), selectedHymn })
      const start = Math.min(index, numbers.length - limit)
      assert.deepEqual(visible.map(entry => entry.number), numbers.slice(start, start + limit))
      assert.deepEqual(visible.filter(entry => entry.selected).map(entry => entry.number), [selectedHymn])
    })
  }
})

test('hymn normalization supports line breaks, empty plans, stale selections and safe limits', () => {
  assert.deepEqual(presentation.hymnNumbers('1, 2\n3\r\n4'), ['1', '2', '3', '4'])
  assert.deepEqual(presentation.visibleHymns({ hymnNumbers: '' }), [])
  assert.deepEqual(presentation.visibleHymns({ hymnNumbers: '184', selectedHymn: '99' }), [{ number: '184', selected: true }])
  assert.equal(presentation.normalize({ maxHymns: NaN }).maxHymns, 3)
  assert.equal(presentation.normalize({ maxHymns: Infinity }).maxHymns, 3)
  assert.equal(presentation.normalize({ maxHymns: 0 }).maxHymns, 1)
  assert.equal(presentation.normalize({ maxHymns: 2.5 }).maxHymns, 2)
  assert.equal(presentation.visibleHymns({ hymnNumbers: '1,2,3', maxHymns: 1, selectedHymn: '2' })[0].number, '2')
  assert.equal(presentation.visibleHymns({ hymnNumbers: '1,2', maxHymns: 20 }).length, 2)
})

test('an explicitly cleared hymn highlight survives normalization and uses the first group', () => {
  for (const type of ['hymns', 'hymnal', 'communion']) {
    const data = presentation.normalize({ type, hymnNumbers: '1,2,3,4,5', selectedHymn: '' })
    assert.equal(data.selectedHymn, '')
    assert.equal(presentation.normalize(data).selectedHymn, '')
    assert.deepEqual(presentation.visibleHymns(data).map(entry => entry.number),
      type === 'hymns' ? ['1', '2'] : ['1', '2', '3'])
    assert.ok(presentation.visibleHymns(data).every(entry => !entry.selected))
  }
})

test('only the selected hymn shows its English and Chinese titles, and only while enabled', () => {
  presentation.setHymnTitles({
    1: { en: ' Holy, Holy, Holy ', zh: ' 頌讚獨一真神 ' },
    2: { en: 7, zh: ' ' },
    3: { zh: '亞伯拉罕的神' },
    '274B': 'From Greenland’s Icy Mountains'
  })
  try {
    assert.equal(presentation.hymnTitle('constructor'), null)
    assert.equal(presentation.hymnTitle('2'), null)
    assert.equal(presentation.hymnTitle('274B'), null)
    const tree = node => [node.className, node.textContent, node.children.map(tree)]
    const titles = (type, data) => {
      const { host, nodes } = makeHost()
      presentation.render(host, { type, hymnNumbers: '1, 2, 3, 274B', maxHymns: 4, ...data })
      const list = type === 'communion' ? 'communion-hymn-lines' : 'hymn-number'
      return nodes.find(node => node.className.split(' ').includes(list)).children.map(tree)
    }
    const numbers = ['1', '2', '3', '274B'].map(number => [number, []])
    for (const type of ['hymns', 'hymnal', 'communion']) {
      assert.equal(presentation.normalize({ type }).showHymnTitles, true)
      assert.equal(presentation.normalize({ type, showHymnTitles: 'no' }).showHymnTitles, true)
      assert.deepEqual(titles(type, { selectedHymn: '1' }).map(([, text, children]) => [text, children]), [
        ...numbers,
        ['', [['hymn-caption-en', 'Holy, Holy, Holy', []], ['hymn-caption-zh', '頌讚獨一真神', []]]]
      ])
      assert.deepEqual(titles(type, { selectedHymn: '3' }).at(-1), ['hymn-caption', '', [['hymn-caption-zh', '亞伯拉罕的神', []]]])
      for (const data of [{ selectedHymn: '' }, { selectedHymn: '1', showHymnTitles: false }, { selectedHymn: '2' }]) {
        assert.deepEqual(titles(type, data).map(([, text, children]) => [text, children]), numbers)
      }
    }
  } finally {
    presentation.setHymnTitles({})
  }
})

test('Hymnal uses wider number spacing only when no hymn caption is displayed', () => {
  const styles = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(styles, /\.slide-hymnal \.hymn-line \{ line-height: calc\(1\.7 \/ var\(--number-scale\)\); \}/)
  assert.match(styles, /\.slide-hymnal \.hymn-number:not\(:has\(\.hymn-caption\)\) \.hymn-line \{ line-height: calc\(2\.2 \/ var\(--number-scale\)\); \}/)
})

test('the projector starts in the live script and keeps it when hymn titles arrive later', async () => {
  const src = path.join(__dirname, '../src')
  const { host } = makeHost()
  host.parentElement = { clientWidth: 0, clientHeight: 0 }
  let receive
  let respond
  const window = {
    addEventListener() {},
    electronAPI: { onVerse: callback => { receive = callback } }
  }
  const document = { getElementById: () => host, fonts: { ready: new Promise(() => {}), addEventListener() {} } }
  const fetch = url => {
    assert.equal(url, 'data/hymns.json')
    return new Promise(resolve => { respond = resolve })
  }
  const context = vm.createContext({ window, document, fetch, setTimeout, clearTimeout, setInterval() {}, console })
  const page = fs.readFileSync(path.join(src, 'projector.html'), 'utf8')
  for (const [, file] of page.matchAll(/<script src="([^"]+)"/g)) {
    document.currentScript = { src: `file://${path.join(src, file)}` }
    vm.runInContext(fs.readFileSync(path.join(src, file), 'utf8'), context)
  }
  assert.equal(host.children.length, 0)
  receive({ type: 'hymnal', hymnNumbers: '296B', slideLanguage: 'zh-Hans' })
  assert.equal(host.querySelector('.fixed-label-zh').textContent, '诗颂')
  assert.equal(host.querySelector('.hymn-caption'), null)
  respond({ ok: true, json: async () => require('../src/data/hymns.json') })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(host.querySelector('.hymn-caption-en').textContent, 'Must Jesus Bear the Cross Alone?')
  assert.equal(host.querySelector('.hymn-caption-zh').textContent, '岂能让主独背十架')
})

test('Communion formatting is independent, type safe and preserved in normalized sends', () => {
  const data = presentation.normalize({
    type: 'communion', bread: 'Bread reading', cup: 'Cup reading',
    breadFont: 'Georgia', breadSize: 150, breadColor: '#123456', breadBold: true,
    breadAlign: 'center', breadLineSpacing: '1.5', breadLetterSpacing: 1,
    cupItalic: true, cupUnderline: true, communionHymnsColor: '#334455'
  })
  assert.equal(data.breadFont, 'Georgia')
  assert.equal(data.breadSize, 150)
  assert.equal(data.breadColor, '#123456')
  assert.equal(data.breadBold, true)
  assert.equal(data.breadAlign, 'center')
  assert.equal(data.breadLineSpacing, '1.5')
  assert.equal(data.breadLetterSpacing, 1)
  assert.equal(data.cupBold, false)
  assert.equal(data.cupItalic, true)
  assert.equal(data.cupUnderline, true)
  assert.equal(data.communionHymnsColor, '#334455')
  assert.deepEqual(presentation.normalize(data), data)
  const invalid = presentation.normalize({ breadSize: Infinity, cupSize: 500, breadFont: 'invalid', cupColor: 'url(secret)', cupBold: 'true' })
  assert.equal(invalid.breadSize, 100)
  assert.equal(invalid.cupSize, 200)
  assert.equal(invalid.breadFont, 'Source Sans Pro')
  assert.equal(invalid.cupColor, '#000000')
  assert.equal(invalid.cupBold, false)
})

test('Communion renderer applies independent font styles to text and hymn numbers', () => {
  const nodes = []
  const document = {
    createElement(tag) {
      const node = { tag, style: { setProperty(key, value) { this[key] = value } },
        appendChild(child) { this.children.push(child) }, children: [] }
      nodes.push(node)
      return node
    }
  }
  const host = { ownerDocument: document, style: { setProperty() {} }, replaceChildren() {}, appendChild() {} }
  presentation.render(host, { type: 'communion', hymnNumbers: '1,2', selectedHymn: '1',
    breadFont: 'Georgia', breadSize: 150, breadColor: '#123456', breadBold: true,
    breadAlign: 'center', breadLineSpacing: '1.5', breadLetterSpacing: 1,
    cupItalic: true, cupUnderline: true, communionHymnsColor: '#334455' })
  const text = nodes.filter(node => node.className === 'communion-text')
  assert.equal(text[0].style.fontFamily, 'Georgia')
  assert.equal(text[0].style['--communion-part-size'], '1.5em')
  assert.equal(text[0].style.color, '#123456')
  assert.equal(text[0].style.fontWeight, '700')
  assert.equal(text[0].style.textAlign, 'center')
  assert.equal(text[0].style.lineHeight, '1.5')
  assert.equal(text[0].style.letterSpacing, '1px')
  assert.equal(text[1].style.fontStyle, 'italic')
  assert.equal(text[1].style.textDecoration, 'underline')
  assert.equal(nodes.find(node => node.className === 'communion-hymn-lines').style['--hymn-color'], '#334455')
  presentation.render(host, { type: 'communion', breadBold: true, communionHymnsBold: true })
  assert.equal(nodes.filter(node => node.className === 'communion-text').at(-2).style.fontWeight, '600')
  assert.equal(nodes.filter(node => node.className === 'communion-hymn-lines').at(-1).style.fontWeight, '600')
})

test('welcome uses the local current date and clock format, including for legacy fixed-date drafts', () => {
  const now = new Date(2026, 11, 13, 15, 7, 9)
  const defaults = presentation.defaults('welcome')
  const current = presentation.clock(defaults, now)
  assert.equal(current.date, 'Sunday 13 December 2026')
  assert.match(current.time, /03:07:09 pm/i)
  assert.equal(presentation.clock({ ...defaults, clock24: true }, now).time, '15:07:09')
  assert.equal(presentation.clock({ ...defaults, clock24: true }, new Date(2026, 11, 13, 15, 7, 10)).time, '15:07:10')
  const legacy = { ...defaults, useToday: false, date: '2026-12-12', clock24: true }
  const normalized = presentation.normalize({ ...legacy, type: 'welcome' })
  assert.equal(presentation.clock(legacy, now).date, 'Sunday 13 December 2026')
  assert.equal(presentation.clock(normalized, now).date, 'Sunday 13 December 2026')
  assert.equal(normalized.clock24, true)
  assert.equal('date' in normalized, false)
  assert.equal('useToday' in normalized, false)
  assert.equal(presentation.clock(defaults, new Date(2026, 11, 14, 0, 0)).date, 'Monday 14 December 2026')
})

test('welcome layouts and date/time choices retain defaults and render each combination', () => {
  const now = new Date(2026, 11, 19, 9, 30)
  assert.equal(presentation.normalize({ type: 'welcome' }).welcomeLayout, 'side')
  assert.equal(presentation.normalize({ type: 'welcome' }).welcomeDisplay, 'time-date')
  const invalid = presentation.normalize({ type: 'welcome', welcomeLayout: 'invalid', welcomeDisplay: 'invalid' })
  assert.equal(invalid.welcomeLayout, 'side')
  assert.equal(invalid.welcomeDisplay, 'time-date')
  for (const welcomeLayout of ['side', 'centered']) {
    for (const welcomeDisplay of ['time-date', 'date-time', 'date-only', 'time-only']) {
      const data = presentation.normalize({
        type: 'welcome', welcomeLayout, welcomeDisplay,
        serviceSchedule: [{ name: 'Sabbath', day: 6, start: '10:00' }]
      })
      assert.equal(presentation.normalize(data).welcomeDisplay, welcomeDisplay)
      const { host, nodes } = makeHost()
      presentation.render(host, data, now)
      assert.match(host.className, new RegExp(`welcome-layout-${welcomeLayout}`))
      assert.match(host.className, new RegExp(`welcome-display-${welcomeDisplay}`))
      assert.equal(Boolean(nodes.find(node => node.className.includes('clock-time')).hidden), welcomeDisplay === 'date-only')
      assert.equal(Boolean(nodes.find(node => node.className.includes('clock-date')).hidden), welcomeDisplay === 'time-only')
      assert.ok(nodes.some(node => node.className === 'welcome-next-service'))
      assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 9, 30, 1)), false)
      assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 10)), false)
      assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 10, 1)), false)
      assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 22, 22)), true)
    }
  }
})

test('welcome clock switches sessions exactly ten minutes after a start and hides an expired final session', () => {
  const data = presentation.normalize({
    type: 'welcome',
    serviceSchedule: [
      { name: 'First', date: '2026-12-19', start: '14:00' },
      { name: 'Second', date: '2026-12-19', start: '14:03' }
    ]
  })
  const { host } = makeHost()
  presentation.render(host, data, new Date(2026, 11, 19, 14, 9, 29))
  assert.equal(host.querySelector('.welcome-next-name').textContent, 'First')
  assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 14, 9, 29)), false)
  assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 14, 9, 59)), false)
  assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 14, 10)), true)
  presentation.render(host, data, new Date(2026, 11, 19, 14, 10))
  assert.equal(host.querySelector('.welcome-next-name').textContent, 'Second')
  assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 14, 12, 59)), false)
  assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 14, 13)), true)
  presentation.render(host, data, new Date(2026, 11, 19, 14, 13))
  assert.equal(host.querySelector('.welcome-next-service'), null)
})

test('Welcome reminder uses a separate rounded pill instead of crowding the greeting', () => {
  const styles = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(styles, /\.welcome-reminder\s*\{[^}]*width:\s*max-content;[^}]*border-radius:\s*999px;/)
  assert.match(styles, /\.welcome-reminder\s*\{[^}]*position:\s*absolute;[^}]*z-index:\s*1;/)
  assert.match(styles, /\.slide-welcome:has\(\.welcome-reminder\) \.welcome-clock\s*\{[^}]*padding-bottom:/)
  assert.doesNotMatch(styles, /:has\(\.welcome-reminder\)[^{]*\{[^}]*bottom:\s*68px;/)
  for (const welcomeLayout of ['side', 'centered']) {
    const { host } = makeHost()
    presentation.render(host, { type: 'welcome', welcomeLayout, showReminder: true })
    const reminder = host.querySelector('.welcome-reminder')
    assert.equal(host.children.includes(reminder), welcomeLayout === 'centered')
    assert.equal(host.querySelector('.welcome-sidebar').children.includes(reminder), welcomeLayout === 'side')
    const withoutReminder = makeHost()
    presentation.render(withoutReminder.host, { type: 'welcome', welcomeLayout, showReminder: false })
    assert.equal(withoutReminder.host.querySelector('.welcome-reminder'), null)
  }
})

test('centred Welcome uses a compact header and uncluttered clock and schedule groups', () => {
  const styles = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
  assert.match(styles, /\.welcome-layout-centered \.welcome-sidebar\s*\{[^}]*height:\s*clamp\(76px, 17%, 96px\);/)
  assert.match(styles, /\.welcome-layout-centered \.welcome-clock\s*\{[^}]*top:\s*clamp\(76px, 17%, 96px\);/)
  assert.match(styles, /\.welcome-layout-centered \.welcome-message\s*\{[^}]*font-size:\s*18px;/)
  assert.match(styles, /\.welcome-layout-centered \.welcome-message \.english-line\s*\{[^}]*white-space:\s*normal;/)
  assert.match(styles, /\.welcome-layout-centered \.welcome-message \.english-line p \+ p::before\s*\{[^}]*content:\s*' ';/)
  assert.match(styles, /\.welcome-layout-centered \.welcome-message\s*\{[^}]*text-align:\s*right;/)
  assert.match(styles, /\.welcome-layout-centered \.clock-time\s*\{[^}]*font-size:\s*calc\(80px/)
  assert.match(styles, /\.welcome-layout-centered\.welcome-display-time-only \.clock-time\s*\{[^}]*font-size:\s*calc\(100px/)
  assert.match(styles, /@container welcome \(max-height: 350px\)[\s\S]*\.welcome-layout-centered\.welcome-display-time-only \.clock-time\s*\{[^}]*font-size:\s*calc\(84px/)
  assert.match(styles, /\.welcome-layout-centered \.clock-date\s*\{[^}]*font-size:\s*calc\(36px/)
  assert.match(styles, /\.welcome-layout-centered \.clock-date\s*\{[^}]*max-width:\s*min\(100%, 640px\);[^}]*margin-top:\s*12px;/)
  assert.match(styles, /\.welcome-layout-centered \.welcome-next-service\s*\{[^}]*margin-top:\s*22px;/)
  assert.match(styles, /\.welcome-layout-centered \.clock-date\s*\{[^}]*border:\s*0;/)
  assert.match(styles, /\.welcome-layout-centered \.welcome-next-service\s*\{[^}]*max-width:\s*560px;[^}]*border:\s*0;/)
  assert.match(styles, /\.welcome-layout-centered\.welcome-display-date-time \.clock-date\s*\{[^}]*border:\s*0;/)
  const { host } = makeHost()
  presentation.render(host, { type: 'welcome', welcomeLayout: 'centered' })
  assert.equal(host.querySelector('.welcome-message').children[0].style.color, presentation.defaults('welcome').styleWelcomeEnColor)
  const custom = makeHost()
  presentation.render(custom.host, { type: 'welcome', welcomeLayout: 'centered', styleWelcomeEnColor: '#ffcc00' })
  assert.equal(custom.host.querySelector('.welcome-message').children[0].style.color, '#ffcc00')
})

test('primary Chinese appears first without changing English or custom Chinese text', () => {
  for (const script of ['zh-Hant', 'zh-Hans']) {
    const { host } = makeHost()
    presentation.render(host, { type: 'welcome', primaryLanguage: script, slideLanguage: script,
      welcomeEn: 'Custom English', welcomeZh: 'Custom Chinese', showReminder: true })
    const message = host.querySelector('.welcome-message')
    assert.equal(message.children[0].className.includes('chinese-line'), true)
    assert.equal(message.children[0].textContent, 'Custom Chinese')
    assert.equal(message.children[1].textContent, 'Custom English')
    const service = makeHost()
    presentation.render(service.host, { type: 'service', primaryLanguage: script, slideLanguage: script,
      englishTitle: 'English title', chineseTitle: 'Chinese title' })
    assert.equal(service.host.querySelector('.service-title').children[0].textContent, 'Chinese title')
  }
})

test('welcome dates show day numbers without ordinal suffixes', () => {
  for (const day of [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31]) {
    const now = new Date(2026, 11, day)
    const slide = makeHost()
    presentation.render(slide.host, { type: 'welcome' }, now)
    const date = slide.nodes.find(node => node.className.split(' ').includes('clock-date'))
    assert.equal(date.children.length, 0)
    assert.equal(date.textContent, presentation.clock({}, now).date)
    assert.match(date.textContent, new RegExp(` ${day} December 2026$`))
    const next = makeHost()
    const dateString = `2026-12-${String(day).padStart(2, '0')}`
    presentation.render(next.host, { type: 'welcome', serviceSchedule: [{ name: 'Service', date: dateString, start: '10:00' }] }, now)
    const nextTime = next.nodes.find(node => node.className === 'welcome-next-time')
    assert.equal(nextTime.children.length, 0)
    assert.match(nextTime.textContent, new RegExp(` ${day} December · `))
  }
  assert.equal(presentation.clock({}, new Date(2026, 11, 19)).date, 'Saturday 19 December 2026')
})

test('single-field Welcome displays update across midnight in either clock format', () => {
  const originalGetComputedStyle = global.getComputedStyle
  global.getComputedStyle = () => ({ fontSize: '80px', getPropertyValue: () => '1' })
  try {
    for (const welcomeDisplay of ['date-only', 'time-only']) {
      for (const clock24 of [false, true]) {
        const data = presentation.normalize({ type: 'welcome', welcomeDisplay, clock24, scheduleEnabled: false })
        const { host } = makeHost()
        presentation.render(host, data, new Date(2026, 11, 19, 23, 59, 59))
        const next = new Date(2026, 11, 20, 0, 0, 0)
        assert.equal(presentation.updateWelcomeClock(host, data, next), false)
        assert.equal(host.querySelector('.clock-time').textContent, presentation.clock(data, next).time)
        assert.equal(host.querySelector('.clock-date').textContent, presentation.clock(data, next).date)
      }
    }
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('welcome clock refresh updates existing text and requests a redraw only when the next service changes', () => {
  const originalGetComputedStyle = global.getComputedStyle
  const now = new Date(2026, 11, 19, 9, 59, 59)
  const data = {
    ...presentation.defaults('welcome'),
    serviceSchedule: [{ name: 'Sabbath Service', day: 6, start: '10:00' }]
  }
  const { host } = makeHost()
  let clockFits = 0
  global.getComputedStyle = () => {
    clockFits++
    return { fontSize: '80px', getPropertyValue: () => '1' }
  }
  try {
    presentation.render(host, data, now)
    const time = host.querySelector('.clock-time')
    const date = host.querySelector('.clock-date')
    const next = host.querySelector('.welcome-next-service')
    assert.equal(presentation.updateWelcomeClock(host, data, now), false)
    assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 9, 59, 58)), false)
    assert.equal(host.querySelector('.clock-time'), time)
    assert.equal(host.querySelector('.clock-date'), date)
    assert.equal(host.querySelector('.welcome-next-service'), next)
    assert.equal(time.textContent, presentation.clock(data, new Date(2026, 11, 19, 9, 59, 58)).time)
    assert.equal(clockFits, 0)
    assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 10)), false)
    assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 19, 10, 1)), false)
    assert.equal(presentation.updateWelcomeClock(host, data, new Date(2026, 11, 22, 22)), true)
    assert.equal(clockFits, 0)

    const withoutSchedule = { ...data, scheduleEnabled: false }
    const noScheduleHost = makeHost()
    presentation.render(noScheduleHost.host, withoutSchedule, now)
    const dateNode = noScheduleHost.host.querySelector('.clock-date')
    dateNode.clientWidth = 408
    Object.defineProperty(dateNode, 'scrollWidth', {
      get: () => (parseFloat(dateNode.style.fontSize) || 80) * 13
    })
    assert.equal(presentation.updateWelcomeClock(noScheduleHost.host, withoutSchedule, new Date(2026, 11, 20)), false)
    assert.equal(dateNode.textContent, presentation.clock(withoutSchedule, new Date(2026, 11, 20)).date)
    assert.equal(dateNode.style.fontSize, '31px')
    assert.equal(clockFits, 2)
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('fixed projector ratios fit within the screen without stretching', () => {
  assert.deepEqual(presentation.projectorFrameSize(1920, 1080, 'auto'), { width: 1920, height: 1080 })
  assert.deepEqual(presentation.projectorFrameSize(1920, 1080, '4/3'), { width: 1440, height: 1080 })
  assert.deepEqual(presentation.projectorFrameSize(1600, 1200, '16/9'), { width: 1600, height: 900 })
})

test('projector resizes the canvas to the entire frame at multiple aspect ratios', () => {
  for (const [width, height] of [[1920, 1080], [1024, 768], [1280, 800], [2560, 1080]]) {
    const host = {
      parentElement: { clientWidth: width, clientHeight: height },
      style: {},
      querySelector: () => null,
      querySelectorAll: () => []
    }
    assert.equal(presentation.fit(host), true)
    assert.equal(parseFloat(host.style.height), 720 * height / width)
    assert.equal(host.style.transform, `translate(-50%, -50%) scale(${width / 720})`)
  }
})

test('preview fitting uses fractional inner dimensions instead of rounded client dimensions', () => {
  const original = global.getComputedStyle
  global.getComputedStyle = () => ({
    borderLeftWidth: '1px', borderRightWidth: '1px', borderTopWidth: '1px', borderBottomWidth: '1px'
  })
  try {
    const host = {
      parentElement: {
        clientWidth: 371, clientHeight: 208,
        getBoundingClientRect: () => ({ width: 372.640625, height: 209.609375 })
      },
      style: {}, querySelector: () => null, querySelectorAll: () => []
    }
    assert.equal(presentation.fit(host), true)
    assert.equal(host.style.transform, `translate(-50%, -50%) scale(${370.640625 / 720})`)
    assert.equal(parseFloat(host.style.height) * (370.640625 / 720), 207.609375)
  } finally {
    if (original === undefined) delete global.getComputedStyle
    else global.getComputedStyle = original
  }
})

test('embedded players fill the actual frame without scaling and reset when returning to text slides', () => {
  for (const [width, height] of [[1920, 1080], [1365, 769], [1024, 768], [1280, 800], [531, 298]]) {
    const host = {
      className: 'slide-canvas slide-announcements slide-embedded',
      parentElement: { clientWidth: width, clientHeight: height },
      style: {},
      querySelector: () => null,
      querySelectorAll: () => []
    }
    assert.equal(presentation.fit(host), true)
    assert.equal(host.style.width, '100%')
    assert.equal(host.style.height, '100%')
    assert.equal(host.style.transform, 'translate(-50%, -50%)')
    host.className = 'slide-canvas slide-announcements'
    assert.equal(presentation.fit(host), true)
    assert.equal(host.style.width, '')
    assert.equal(host.style.height, `${720 * height / width}px`)
    assert.equal(host.style.transform, `translate(-50%, -50%) scale(${width / 720})`)
  }
})

test('empty Bible and service hymn drafts show the styled service title without changing the draft', () => {
  for (const draft of [
    { type: 'bible', englishBook: ' ', chapter: ' ', verse: '' },
    { type: 'hymns', hymnNumbers: ', \n' }
  ]) {
    const output = presentation.slideForOutput({ ...draft, chineseTitle: '安息日聚會', showReminder: false, slideLanguage: 'zh-Hans' }, {
      englishTitle: 'Stale title', styleTitleZhFont: 'Georgia', slideLanguage: 'zh-Hant'
    })
    assert.equal(output.type, 'service')
    assert.equal(output.slideLanguage, 'zh-Hans')
    assert.equal(output.englishTitle, '')
    assert.equal(output.chineseTitle, '安息日聚會')
    assert.equal(output.styleTitleZhFont, 'Georgia')
    assert.equal(output.showReminder, false)
    assert.notEqual(draft.type, output.type)
  }
})

test('output keeps existing references, populated hymn plans and empty Hymnal slides', () => {
  for (const draft of [
    { type: 'bible', chineseBook: '約翰福音' },
    { type: 'bible', verse: '16' },
    { type: 'bible', english: 'John' },
    { type: 'hymns', hymnNumbers: '4', selectedHymn: '' },
    { type: 'hymnal', hymnNumbers: '' }
  ]) assert.deepEqual(presentation.slideForOutput(draft), presentation.normalize(draft))
})

test('bilingual slide headings omit blank title lines', () => {
  for (const [englishTitle, chineseTitle, lines] of [
    ['  ', '中文標題', ['中文標題']],
    ['English title', '', ['English title']],
    ['English title', '中文標題', ['English title', '中文標題']],
    ['', '', []]
  ]) {
    const { host, nodes } = makeHost()
    presentation.render(host, { type: 'bible', englishTitle, chineseTitle })
    const title = nodes.find(node => node.className === 'bilingual slide-title')
    assert.deepEqual(title.children.map(line => line.textContent), lines)
  }
})

test('service hymns keep equal insets from the divider and a changing footer on a scaled slide', () => {
  const originalGetComputedStyle = global.getComputedStyle
  const scale = 2
  const canvas = { top: 40, bottom: 850 }
  const title = { textContent: 'Service', style: {}, querySelectorAll: () => [], getBoundingClientRect: () => ({ bottom: 240 }) }
  const rule = {
    style: {},
    getBoundingClientRect() {
      const top = canvas.top + scale * parseFloat(this.style.top || '122px')
      return { top, bottom: top + scale }
    }
  }
  const content = {
    style: {},
    getBoundingClientRect() {
      return { top: canvas.top + scale * parseFloat(this.style.top), bottom: canvas.bottom - scale * parseFloat(this.style.bottom) }
    }
  }
  const footer = { top: 730 }
  const host = {
    parentElement: { clientWidth: 1440, clientHeight: 810 }, style: {},
    classList: { contains: name => name === 'slide-hymns' },
    getBoundingClientRect: () => canvas,
    querySelector: selector => ({
      '.slide-title, .slide-heading, .service-title': title,
      '.slide-rule': rule,
      '.slide-content': content,
      '.slide-footer, .slide-service-label': { getBoundingClientRect: () => footer }
    })[selector],
    querySelectorAll: () => []
  }
  global.getComputedStyle = () => ({ fontSize: '23px' })
  try {
    for (const top of [730, 690]) {
      footer.top = top
      assert.equal(presentation.fit(host), true)
      const bounds = content.getBoundingClientRect()
      assert.equal(bounds.top - rule.getBoundingClientRect().bottom, footer.top - bounds.bottom)
    }
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('fit reduces an oversized service title while preserving its style as the base', () => {
  const originalGetComputedStyle = global.getComputedStyle
  const title = {
    classList: { contains: name => name === 'service-title' },
    style: { fontSize: '' },
    getBoundingClientRect() {
      const size = parseFloat(this.style.fontSize || '38px')
      return { left: 40, right: 680, top: 150, bottom: size > 35 ? 420 : 380 }
    }
  }
  const host = {
    parentElement: { clientWidth: 720, clientHeight: 405 },
    style: {},
    getBoundingClientRect: () => ({ left: 0, right: 720, top: 0, bottom: 405 }),
    querySelector(selector) {
      return selector === '.slide-title, .slide-heading, .service-title' ? title : null
    },
    querySelectorAll: () => []
  }
  global.getComputedStyle = node => ({ fontSize: node.style.fontSize || '38px' })
  try {
    assert.equal(presentation.fit(host), true)
    assert.equal(title.style.fontSize, '35px')
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('service titles fit inside logo and footer bounds and scale both languages together', () => {
  const originalGetComputedStyle = global.getComputedStyle
  global.getComputedStyle = node => ({ fontSize: node.style.fontSize || '38px' })
  try {
    for (const scale of [0.5, 1, 2]) {
      for (const [logoBottom, footerTop, expectedSize] of [[110, 340, 22], [62, 270, 20]]) {
        const title = {
          classList: { contains: name => name === 'service-title' },
          style: {},
          getBoundingClientRect() {
            const size = parseFloat(this.style.fontSize || '38')
            return { left: 40 * scale, right: 680 * scale,
              top: (194 - size * 3) * scale, bottom: (194 + size * 3) * scale }
          }
        }
        const field = { parentElement: title, style: {},
          classList: { contains: () => false } }
        const elements = {
          '.slide-title, .slide-heading, .service-title': title,
          '.slide-logo': { getBoundingClientRect: () => ({ bottom: logoBottom * scale }) },
          '.slide-footer': { getBoundingClientRect: () => ({ top: footerTop * scale }) }
        }
        const host = {
          parentElement: { clientWidth: 720 * scale, clientHeight: 405 * scale },
          style: {},
          getBoundingClientRect: () => ({ left: 0, right: 720 * scale, top: 0, bottom: 405 * scale }),
          querySelector: selector => elements[selector] || null,
          querySelectorAll: selector => selector === '.renderer-text-field' ? [field] : []
        }
        assert.equal(presentation.fit(host), true)
        assert.equal(title.style.fontSize, `${expectedSize}px`)
        assert.equal(field.style.fontSize, undefined)
        elements['.slide-logo'].hidden = true
        elements['.slide-footer'].hidden = true
        assert.equal(presentation.fit(host), true)
        assert.equal(title.style.fontSize, '')
        elements['.slide-logo'].hidden = false
        elements['.slide-logo'].getBoundingClientRect = () => ({ bottom: 190 * scale })
        assert.equal(presentation.fit(host), false)
      }
    }
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('fit retains clock auto-sizing for styled fields', () => {
  const originalGetComputedStyle = global.getComputedStyle
  const time = {
    classList: { contains: () => false },
    style: { fontSize: '' }, clientWidth: 100, clientHeight: 40,
    get scrollWidth() { return parseFloat(this.style.fontSize || '86') > 80 ? 150 : 100 },
    get scrollHeight() { return parseFloat(this.style.fontSize || '86') > 80 ? 48 : 40 }
  }
  const host = {
    parentElement: { clientWidth: 720, clientHeight: 405 }, style: {},
    querySelector: selector => selector === '.clock-time' ? time : null,
    querySelectorAll: selector => selector === '.renderer-text-field' ? [time] : []
  }
  global.getComputedStyle = node => ({ fontSize: node.style.fontSize || '86px' })
  try {
    assert.equal(presentation.fit(host), true)
    assert.equal(time.style.fontSize, '80px')
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('fit finds the largest readable font with logarithmic overflow checks', () => {
  const originalGetComputedStyle = global.getComputedStyle
  let heightChecks = 0
  const content = {
    style: { fontSize: '' }, clientWidth: 676, clientHeight: 100, scrollWidth: 676,
    get scrollHeight() {
      heightChecks++
      return parseFloat(this.style.fontSize || '80') > 20 ? 102 : 100
    }
  }
  const host = {
    parentElement: { clientWidth: 720, clientHeight: 405 }, style: {},
    querySelector: selector => selector === '.slide-content' ? content : null,
    querySelectorAll: selector => selector === '.slide-content, .bilingual, .bible-numbers, .device-banner, .slide-reminder, .clock-date, .slide-service-label, .clock-time, .welcome-sidebar, .welcome-reminder, .welcome-clock, .welcome-next-service'
      ? [content] : []
  }
  global.getComputedStyle = node => ({ fontSize: node.style.fontSize || '80px' })
  try {
    assert.equal(presentation.fit(host), true)
    assert.equal(content.style.fontSize, '20px')
    assert.ok(heightChecks < 20, `Expected fewer than 20 layout checks, got ${heightChecks}`)
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('clock fit shrinks from the exact starting size like a 1px step-down', () => {
  const originalGetComputedStyle = global.getComputedStyle
  const makeClock = (largestFit, dateWidth = 280) => {
    const time = {
      style: { fontSize: '' }, clientHeight: 100, clientWidth: 100, scrollWidth: 100,
      get scrollHeight() { return parseFloat(this.style.fontSize || '80.7') > largestFit ? 150 : 100 }
    }
    return {
      time,
      host: {
        parentElement: { clientWidth: 720, clientHeight: 405 }, style: {},
        querySelector: selector => ({ '.clock-time': time, '.clock-date': { clientWidth: dateWidth } })[selector],
        querySelectorAll: () => []
      }
    }
  }
  global.getComputedStyle = () => ({ fontSize: '80.7px' })
  try {
    const fractional = makeClock(60.7)
    presentation.fit(fractional.host)
    assert.ok(Math.abs(parseFloat(fractional.time.style.fontSize) - 60.7) < 1e-9, fractional.time.style.fontSize)
    // Like the 1px loop, the last step may land just under 24px.
    const floor = makeClock(0)
    presentation.fit(floor.host)
    assert.ok(Math.abs(parseFloat(floor.time.style.fontSize) - 23.7) < 1e-9, floor.time.style.fontSize)
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('clock fitting preserves its readable size independently of date width and custom scaling', () => {
  const originalGetComputedStyle = global.getComputedStyle
  let fieldScale = '1'
  const time = {
    style: { fontSize: '' }, clientHeight: 100, scrollHeight: 100,
    get clientWidth() { return 4 * parseFloat(this.style.fontSize || 80 * Number(fieldScale)) },
    get scrollWidth() { return this.clientWidth }
  }
  const date = { clientWidth: 280 }
  const host = {
    parentElement: { clientWidth: 720, clientHeight: 405 }, style: {},
    querySelector: selector => ({ '.clock-time': time, '.clock-date': date })[selector],
    querySelectorAll: () => []
  }
  global.getComputedStyle = () => ({ fontSize: `${80 * Number(fieldScale)}px`, getPropertyValue: () => fieldScale })
  try {
    assert.equal(presentation.fit(host), true)
    assert.equal(time.clientWidth, 320)
    assert.equal(time.style.fontSize, '')
    fieldScale = '0.5'
    assert.equal(presentation.fit(host), true)
    assert.equal(time.clientWidth, 160)
    assert.equal(time.style.fontSize, '')
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('Welcome fit reports combined panel overflow rather than accepting individually fitting text', () => {
  for (const selector of ['.welcome-sidebar', '.welcome-reminder', '.welcome-clock']) {
    const panel = { hidden: false, clientWidth: 400, scrollWidth: 400, clientHeight: 100, scrollHeight: 120 }
    const host = {
      parentElement: { clientWidth: 720, clientHeight: 405 }, style: {},
      querySelector: () => null,
      querySelectorAll: selectors => selectors.includes(selector) ? [panel] : []
    }
    assert.equal(presentation.fit(host), false)
    panel.scrollHeight = 100
    assert.equal(presentation.fit(host), true)
  }
})

test('fit can reduce content to accommodate ultrawide projector layouts', () => {
  const originalGetComputedStyle = global.getComputedStyle
  const content = {
    style: { fontSize: '' }, clientWidth: 676, clientHeight: 97, scrollWidth: 676,
    get scrollHeight() { return parseFloat(this.style.fontSize || '23') > 12 ? 106 : 97 }
  }
  const host = {
    parentElement: { clientWidth: 720, clientHeight: 300 }, style: {},
    querySelector: selector => selector === '.slide-content' ? content : null,
    querySelectorAll: () => []
  }
  global.getComputedStyle = node => ({ fontSize: node.style.fontSize || '23px' })
  try {
    assert.equal(presentation.fit(host), true)
    assert.equal(content.style.fontSize, '12px')
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('Communion fit shrinks only the overflowing instructions and flags text that still cannot fit', () => {
  const originalGetComputedStyle = global.getComputedStyle
  function instruction(size, largestFit) {
    return {
      style: { fontSize: '' }, size, largestFit, clientWidth: 300, scrollWidth: 300, clientHeight: 100,
      get scrollHeight() { return parseFloat(this.style.fontSize || this.size) > this.largestFit ? 150 : 100 }
    }
  }
  const bread = instruction(30, 18)
  const cup = instruction(22, 22)
  const hymns = instruction(32, 32)
  const content = { style: {}, size: 23, clientWidth: 676, scrollWidth: 676, clientHeight: 280, scrollHeight: 280 }
  const host = {
    parentElement: { clientWidth: 720, clientHeight: 405 }, style: {},
    querySelector: selector => selector === '.slide-content' ? content : null,
    querySelectorAll: selector => selector.includes('.communion-text') ? [bread, cup, hymns]
      : selector.includes('.slide-content') ? [content] : []
  }
  global.getComputedStyle = node => ({ fontSize: node.style.fontSize || `${node.size}px` })
  try {
    assert.equal(presentation.fit(host), true)
    assert.equal(bread.style.fontSize, '18px')
    assert.equal(cup.style.fontSize, '')
    assert.equal(hymns.style.fontSize, '')
    assert.equal(content.style.fontSize, undefined)

    bread.largestFit = 30
    cup.largestFit = 10
    assert.equal(presentation.fit(host), false)
    assert.equal(bread.style.fontSize, '')
    assert.equal(cup.style.fontSize, '12px')
  } finally {
    if (originalGetComputedStyle === undefined) delete global.getComputedStyle
    else global.getComputedStyle = originalGetComputedStyle
  }
})

test('preload receives latest live slide without overwriting a newer update', async () => {
  let api
  let listener
  let resolveCurrent
  const invokes = []
  const syncCalls = []
  const ipcRenderer = {
    invoke: (channel, ...args) => {
      invokes.push([channel, ...args])
      return channel === 'verse:current' ? new Promise(resolve => { resolveCurrent = resolve }) : Promise.resolve({ ok: true })
    },
    sendSync: (channel, ...args) => {
      syncCalls.push([channel, ...args])
      return channel === 'settings:load' ? { ok: true, revision: 7 } : true
    },
    on: (channel, callback) => { listener = callback }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8'), {
    process: { argv: [], isMainFrame: true },
    require: () => ({ contextBridge: { exposeInMainWorld: (name, value) => { api = value } }, ipcRenderer }),
    console
  })
  const updates = []
  api.onVerse(data => updates.push(data))
  listener({}, { type: 'announcements' })
  resolveCurrent({ type: 'blank' })
  await Promise.resolve()
  assert.deepEqual(updates, [{ type: 'announcements' }])
  let previewReady = 0
  api.onGoogleSlidesPreviewReady(() => { previewReady++ })
  listener({})
  assert.equal(previewReady, 1)
  const options = { selectedType: 'hymnal', onlyIfLive: true }
  await api.sendVerse({ type: 'hymnal' }, options)
  assert.deepEqual(invokes.at(-1), ['verse:update', { type: 'hymnal' }, options])
  await api.getAppVersion()
  assert.deepEqual(invokes.at(-1), ['app:version'])
  await api.checkForAppUpdate()
  await api.downloadAppUpdate()
  assert.deepEqual(invokes.slice(-2), [['app:check-for-update'], ['app:download-update']])
  api.loadSettings()
  const controls = { language: 'en' }
  await api.saveSettings(controls)
  assert.equal(invokes.at(-1)[0], 'settings:save')
  assert.equal(invokes.at(-1)[1].revision, 8)
  assert.equal(invokes.at(-1)[1].controls, controls)
  assert.equal(api.flushSettings(controls), true)
  assert.equal(syncCalls.at(-1)[0], 'settings:flush')
  assert.equal(syncCalls.at(-1)[1].revision, 9)
  assert.equal(syncCalls.at(-1)[1].controls, controls)
})

test('main process restores monitor, saves changes, acknowledges sends and reports a closed projector', async () => {
  const handlers = {}
  const windows = []
  const appEvents = {}
  let beforeHeaders
  let storedDisplayId = 2
  let storedAspectRatio = '16/10'
  let storedControls = {
    language: 'en', slideLanguage: 'zh-Hans',
    drafts: { welcome: {
      type: 'welcome', welcomeLayout: 'centered', welcomeDisplay: 'date-time',
      welcomeEn: 'Welcome back', clock24: true, styleClockSize: 120
    } },
    shared: { showReminder: false, englishTitle: '', chineseTitle: '', service: '' },
    settings: { serviceSchedule: [{ day: 6, start: '10:30', name: 'Morning' }], scheduleEnabled: false }
  }
  let savedSettings
  let sessionsCleared = 0
  let restoredBackup
  let storageCleared = 0
  let storeReset = 0
  let relaunched = false
  let exitCode
  const openedUpdates = []
  const updatePrompts = []
  const downloadUrl = 'https://github.com/calebchanwy/tjc-information/releases/download/v1.2.3/TJC-Information-1.2.3-mac-arm64.dmg'
  const displays = [
    { id: 1, label: 'Built-in', bounds: { x: 0, y: 0, width: 1024, height: 768 } },
    { id: 2, label: 'Projector', bounds: { x: 1024, y: 0, width: 1920, height: 1080 } }
  ]
  class BrowserWindow {
    constructor(options) {
      this.options = options
      this.bounds = { x: options.x || 0, y: options.y || 0, width: options.width, height: options.height }
      this.closed = false
      this.events = {}
      this.sent = []
      this.loadHandlers = []
      this.frameEvents = {}
      this.webContents = {
        send: (...args) => this.sent.push(args), on: (name, callback) => { this.frameEvents[name] = callback }, mainFrame: { frames: [] },
        id: windows.length + 1,
        session: { webRequest: { onBeforeSendHeaders: (filter, callback) => { beforeHeaders = callback } }, clearStorageData: async () => { storageCleared++ } },
        once: (name, callback) => { if (name === 'did-finish-load') this.loadHandlers.push(callback) }
      }
      windows.push(this)
    }
    loadFile() {}
    once() {}
    on(name, callback) { this.events[name] = callback }
    close() { this.closed = true; this.events.closed?.() }
    isDestroyed() { return this.closed }
    getContentSize() { return [1024, 768] }
    getBounds() { return this.bounds }
    setBounds(bounds) { this.bounds = bounds }
    isFullScreen() { return false }
    setFullScreen() {}
    static getAllWindows() { return windows.filter(window => !window.closed) }
  }
  const electron = {
    BrowserWindow,
    app: {
      whenReady: () => ({ then: callback => callback() }), on: (name, callback) => { appEvents[name] = callback },
      getVersion: () => '1.2.3-rc.1', isPackaged: true, runningUnderARM64Translation: true,
      commandLine: { hasSwitch: () => false, getSwitchValue: () => 'standard' },
      getPath: () => '/test/device-settings', dock: { setIcon: () => {} },
      relaunch: () => { relaunched = true }, exit: code => { exitCode = code }
    },
    shell: { openExternal: async url => { openedUpdates.push(url) } },
    dialog: {
      showMessageBox: async (window, options) => { updatePrompts.push([window, options]); return { response: 0 } },
      showOpenDialog: async () => ({ canceled: false, filePaths: ['/backup.json'] })
    },
    screen: {
      getAllDisplays: () => displays, getPrimaryDisplay: () => displays[0],
      getDisplayMatching: bounds => displays.find(display => display.bounds.x === bounds.x) || displays[0],
      on: () => {}
    },
    ipcMain: {
      handle: (channel, callback) => { handlers[channel] = callback },
      on: (channel, callback) => { handlers[channel] = callback }
    }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), {
    require: name => name === 'electron' ? electron : name === './presentation' ? presentation
      : name === './i18n/i18n' ? require('../src/i18n/i18n')
      : name === './device-settings' ? require('../src/device-settings')
      : name === './pdf-files' ? require('../src/pdf-files')
      : name === './remote/bridge' ? require('../src/remote/bridge')
      : name === '../package.json' ? { edition: 'extended' }
      : name === './integrations/registry' ? require('../src/integrations/registry')
      : name === './settings-store' ? {
        createSettingsStore: () => ({
          get controls() { return storedControls },
          load: () => ({
            device: { projectorDisplayId: storedDisplayId, projectorAspectRatio: storedAspectRatio },
            controls: storedControls
          }),
          saveAsync: async controls => { savedSettings = controls },
          clearSession: () => { sessionsCleared++ },
          restore: backup => { restoredBackup = backup },
          reset: () => { storeReset++ },
          saveDeviceAsync(data) {
            storedDisplayId = data.projectorDisplayId
            storedAspectRatio = data.projectorAspectRatio
          },
          save(controls) { savedSettings = controls }
        }),
        readBackup: file => ({ file })
      } : name === './app-updates' ? {
        checkForUpdate: async (version, device) => {
          assert.equal(version, '1.2.3-rc.1')
          assert.equal(device.edition, 'extended')
          assert.equal(device.arch, 'arm64')
          return { version: '1.2.3', downloadUrl }
        }
      } : require(name),
    __dirname: path.join(__dirname, '../src'), process: { platform: 'darwin', arch: 'x64' }, setTimeout, clearTimeout, URL,
    console: { log: () => {}, error: console.error }
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(handlers['app:version'](), '1.2.3-rc.1')
  assert.equal(handlers['verse:current']().type, 'welcome')
  assert.equal(handlers['verse:current']().welcomeZh, '欢迎光临真耶稣教会')
  const initialWelcome = handlers['verse:current']()
  assert.equal(initialWelcome.welcomeLayout, 'centered')
  assert.equal(initialWelcome.welcomeDisplay, 'date-time')
  assert.equal(initialWelcome.welcomeEn, 'Welcome back')
  assert.equal(initialWelcome.clock24, true)
  assert.equal(initialWelcome.styleClockSize, 120)
  assert.equal(initialWelcome.showReminder, false)
  assert.equal(initialWelcome.scheduleEnabled, false)
  assert.deepEqual(initialWelcome.serviceSchedule, storedControls.settings.serviceSchedule)
  assert.equal((await handlers['verse:update']({ sender: {} }, { type: 'hymnal' })).ok, false)
  const [admin, projector] = windows
  assert.deepEqual([...admin.options.webPreferences.additionalArguments], ['--tjc-admin-edition=extended'])
  assert.equal(projector.options.webPreferences.additionalArguments, undefined)
  assert.equal(projector.options.webPreferences.backgroundThrottling, false)
  assert.equal(sessionsCleared, 1)
  assert.notEqual(projector.options.alwaysOnTop, true)
  assert.equal(projector.options.fullscreenable, true)
  assert.equal(projector.options.skipTaskbar, false)
  const headers = { resourceType: 'subFrame', webContentsId: projector.webContents.id, requestHeaders: {} }
  beforeHeaders(headers, result => assert.equal(result.requestHeaders.Referer, 'https://github.com/calebchanwy/tjc-information'))
  for (const details of [
    { resourceType: 'mainFrame', webContentsId: projector.webContents.id, requestHeaders: {} },
    { resourceType: 'subFrame', webContentsId: 99, requestHeaders: {} },
    { resourceType: 'subFrame', requestHeaders: {} }
  ]) beforeHeaders(details, result => assert.equal(result.requestHeaders.Referer, undefined))
  const updateEvent = { sender: admin.webContents, senderFrame: admin.webContents.mainFrame }
  handlers['app:set-language'](updateEvent, 'en', 'zh-Hans', 'en')
  assert.equal(handlers['verse:current']().primaryLanguage, 'zh-Hans')
  assert.equal(projector.sent.at(-1)[1].primaryLanguage, 'zh-Hans')
  handlers['app:set-language'](updateEvent, 'zh-Hant', 'zh-Hans', 'en')
  assert.equal(handlers['verse:current']().slideLanguage, 'zh-Hans')
  handlers['app:set-language'](updateEvent, 'en', 'en', 'zh-Hans')
  const subframe = { ...updateEvent, senderFrame: {} }
  handlers['settings:load'](subframe)
  assert.equal(subframe.returnValue.ok, false)
  assert.equal((await handlers['settings:save'](subframe, { revision: 1, controls: {} })).ok, false)
  assert.equal((await handlers['settings:save'](updateEvent, { revision: 1, controls: { language: 'en' } })).ok, true)
  assert.deepEqual(savedSettings, { language: 'en' })
  assert.equal((await handlers['settings:save'](updateEvent, { revision: 1, controls: {} })).ok, false)
  handlers['settings:flush'](subframe, { revision: 2, controls: {} })
  assert.equal(subframe.returnValue, false)
  const flushEvent = { ...updateEvent }
  handlers['settings:flush'](flushEvent, { revision: 2, controls: { language: 'zh-Hant' } })
  assert.equal(flushEvent.returnValue, true)
  assert.deepEqual(savedSettings, { language: 'zh-Hant' })
  await assert.rejects(handlers['settings:backup']({ sender: projector.webContents }), /Only the admin window/)
  await assert.rejects(handlers['settings:restore'](subframe), /Only the admin window/)
  await assert.rejects(handlers['settings:reset'](subframe), /Only the admin window/)
  const openGitHubProject = handlers['app:open-github-project']
  await assert.rejects(openGitHubProject({ sender: projector.webContents }), /Only the admin window/)
  await assert.rejects(openGitHubProject({ ...updateEvent, senderFrame: {} }), /Only the admin window/)
  await openGitHubProject(updateEvent, 'https://untrusted.example')
  assert.deepEqual(openedUpdates, ['https://github.com/calebchanwy/tjc-information'])
  openedUpdates.length = 0
  const openUserGuide = handlers['app:open-user-guide']
  await assert.rejects(openUserGuide({ sender: projector.webContents }), /Only the admin window/)
  await assert.rejects(openUserGuide({ ...updateEvent, senderFrame: {} }), /Only the admin window/)
  await openUserGuide(updateEvent, 'https://untrusted.example')
  assert.deepEqual(openedUpdates, ['https://calebchanwy.github.io/tjc-information/'])
  openedUpdates.length = 0
  const reportIssue = handlers['app:report-issue']
  await assert.rejects(reportIssue({ sender: projector.webContents }), /Only the admin window/)
  await assert.rejects(reportIssue({ ...updateEvent, senderFrame: {} }), /Only the admin window/)
  await reportIssue(updateEvent, 'https://untrusted.example')
  assert.deepEqual(openedUpdates, ['https://github.com/calebchanwy/tjc-information/issues/new/choose'])
  openedUpdates.length = 0
  const checkUpdate = handlers['app:check-for-update']
  const downloadUpdate = handlers['app:download-update']
  await assert.rejects(checkUpdate({ ...updateEvent, senderFrame: {} }), /Only the admin window/)
  assert.equal((await downloadUpdate(updateEvent)).ok, false)
  assert.equal((await checkUpdate(updateEvent)).version, '1.2.3')
  assert.deepEqual(openedUpdates, [])
  await assert.rejects(downloadUpdate({ sender: projector.webContents }), /Only the admin window/)
  assert.equal((await downloadUpdate(updateEvent, 'https://untrusted.example/file')).ok, true)
  assert.deepEqual(openedUpdates, [downloadUrl])
  assert.equal(admin.loadHandlers.length, 1)
  assert.equal(projector.loadHandlers.length, 0)
  admin.loadHandlers[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(updatePrompts.length, 1)
  assert.equal(updatePrompts[0][0], admin)
  assert.match(updatePrompts[0][1].message, /1\.2\.3 is available/)
  assert.deepEqual(openedUpdates, [downloadUrl, downloadUrl])
  assert.equal(admin.options.minWidth, 1000)
  assert.equal(admin.options.minHeight, 700)
  assert.ok(admin.options.width >= admin.options.minWidth)
  assert.ok(admin.options.height >= admin.options.minHeight)
  assert.equal(projector.bounds.x, 1024)
  assert.equal(handlers['projector:monitors']().savedDisplayId, 2)
  const result = await handlers['verse:update']({ sender: admin.webContents }, {
    type: 'hymnal', hymnNumbers: '184', styleHymnNumbersSize: 140, styleHymnNumbersColor: '#334455'
  })
  assert.equal(result.ok, true)
  assert.equal(projector.sent.at(-1)[1].hymnNumbers, '184')
  assert.equal(projector.sent.at(-1)[1].styleHymnNumbersSize, 140)
  assert.equal(projector.sent.at(-1)[1].styleHymnNumbersColor, '#334455')
  assert.equal(handlers['verse:current']().type, 'hymnal')
  const send = handlers['verse:update']
  const sendEvent = { sender: admin.webContents }
  const countBeforeUpdate = projector.sent.length
  assert.match((await send(sendEvent, { type: 'bible', verse: '16' }, { onlyIfLive: true })).error, /no longer live/)
  assert.equal(projector.sent.length, countBeforeUpdate)
  assert.equal(handlers['verse:current']().type, 'hymnal')
  assert.equal((await send(sendEvent, { type: 'hymnal', hymnNumbers: '93' }, { onlyIfLive: true })).ok, true)
  assert.equal(projector.sent.at(-1)[1].hymnNumbers, '93')
  const rejectedWebsite = await handlers['verse:update']({ sender: admin.webContents },
    { type: 'announcements', embedWebsite: true, websiteUrl: 'file:///bad' })
  assert.equal(rejectedWebsite.ok, false)
  assert.match(rejectedWebsite.error, /HTTPS/)
  assert.equal(handlers['verse:current']().type, 'hymnal')
  assert.equal(handlers['projector:size']().height, 768)
  assert.equal(handlers['projector:size']().aspectRatio, '16/10')
  const aspectRatioEvent = { sender: admin.webContents, senderFrame: admin.webContents.mainFrame }
  assert.equal((await handlers['projector:set-aspect-ratio']({ sender: admin.webContents }, '4/3')).ok, false)
  assert.equal((await handlers['projector:set-aspect-ratio'](aspectRatioEvent, 'invalid')).ok, false)
  assert.equal((await handlers['projector:set-aspect-ratio'](aspectRatioEvent, '4/3')).size.aspectRatio, '4/3')
  assert.equal(projector.sent.at(-1)[0], 'projector:size')
  assert.equal(projector.sent.at(-1)[1].aspectRatio, '4/3')
  assert.equal((await handlers['projector:select-monitor']({ sender: {} }, 1)).ok, false)
  assert.equal((await handlers['projector:select-monitor']({ sender: admin.webContents }, 99)).ok, false)
  assert.equal((await handlers['projector:select-monitor']({ sender: admin.webContents }, 1)).ok, true)
  assert.equal(storedDisplayId, 1)
  assert.equal(storedAspectRatio, '4/3')
  assert.equal(projector.bounds.x, 0)
  assert.equal(handlers['verse:current']().type, 'hymnal')
  const transitions = []
  projector.isFullScreen = () => true
  projector.once = (name, callback) => { projector.events[name] = callback }
  projector.setFullScreen = value => {
    transitions.push(value)
    if (!value) queueMicrotask(() => projector.events['leave-full-screen']())
  }
  assert.equal((await handlers['projector:select-monitor']({ sender: admin.webContents }, 2)).ok, true)
  assert.deepEqual(transitions, [false, true])
  assert.equal(projector.bounds.x, 1024)
  assert.equal(storedDisplayId, 2)
  projector.events.resize()
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.equal(admin.sent.at(-2)[0], 'projector:size')
  assert.equal(admin.sent.at(-1)[0], 'projector:monitors')

  const step = handlers['projector:step-google-slides']
  const capture = handlers['projector:google-slides-preview']
  const adminEvent = { sender: admin.webContents, senderFrame: admin.webContents.mainFrame }
  assert.match((await step(adminEvent, 'next')).error, /No Google Slides/)
  assert.match((await capture(adminEvent)).error, /No Google Slides/)
  const setLanguage = handlers['app:set-language']
  assert.throws(() => setLanguage({ sender: projector.webContents }, 'zh-Hant'), /Only the admin window/)
  const sentBeforeLanguage = admin.sent.length
  setLanguage(adminEvent, 'zh-Hant')
  assert.equal(admin.sent.length, sentBeforeLanguage + 1)
  assert.equal(admin.sent.at(-1)[0], 'projector:monitors')
  assert.equal(projector.sent.at(-1)[1].reminderZh, '請靜音或關閉所有電子設備')
  assert.equal((await step(adminEvent, 'next')).error, '目前沒有投影中的 Google 簡報。')
  setLanguage(adminEvent, 'zh-Hans')
  assert.equal(projector.sent.at(-1)[1].reminderZh, '请静音或关闭所有电子设备')
  assert.equal(projector.sent.at(-1)[1].hymnNumbers, '93')
  assert.equal((await step(adminEvent, 'next')).error, '当前没有正在投影的 Google 幻灯片。')
  const simplifiedCount = projector.sent.length
  setLanguage(adminEvent, 'en')
  assert.equal(projector.sent.length, simplifiedCount)
  assert.equal(handlers['verse:current']().slideLanguage, 'zh-Hans')
  assert.equal((await send(sendEvent, { type: 'bible', slideLanguage: 'zh-Hant', chineseBook: '約翰福音',
    service: 'Sabbath Service 安息日聚會', chineseTitle: '我的標題' })).ok, true)
  const bible = projector.sent.at(-1)[1]
  assert.equal(bible.chineseBook, '约翰福音')
  assert.equal(bible.service, 'Sabbath Service 安息日聚会')
  assert.equal(bible.chineseTitle, '我的標題')
  setLanguage(adminEvent, 'unknown')
  assert.match((await capture(adminEvent)).error, /No Google Slides/)
  const deckURL = 'https://docs.google.com/presentation/d/e/example/pub'
  assert.equal((await handlers['verse:update'](adminEvent, { type: 'announcements', embedWebsite: true, websiteUrl: deckURL })).ok, true)
  const previewReadyCount = admin.sent.length
  projector.frameEvents['did-frame-finish-load']({}, true)
  assert.equal(admin.sent.length, previewReadyCount)
  projector.frameEvents['did-frame-finish-load']({}, false)
  assert.equal(admin.sent.at(-1)[0], 'projector:preview-ready')
  assert.match((await step({ ...adminEvent, senderFrame: {} }, 'next')).error, /Only the admin/)
  assert.match((await step(adminEvent, 'jump')).error, /Invalid slide direction/)
  const keys = []
  const deck = new URL(deckURL.replace('/pub', '/embed?rm=minimal&slide=id.custom'))
  const frame = {
    url: 'https://example.org/presentation/d/e/example/embed',
    executeJavaScript: async source => vm.runInNewContext(source, {
      location: deck,
      document: { readyState: 'complete', activeElement: { dispatchEvent: event => keys.push(event) } },
      KeyboardEvent: function (type, options) { Object.assign(this, { type }, options) }
    })
  }
  projector.webContents.mainFrame.frames.push(frame)
  assert.match((await step(adminEvent, 'next')).error, /not ready/)
  frame.url = deck.href
  const messageCount = projector.sent.length
  assert.equal((await step(adminEvent, 'next')).ok, true)
  assert.equal((await step(adminEvent, 'previous')).ok, true)
  assert.deepEqual(keys.map(({ type, key, keyCode }) => [type, key, keyCode]), [
    ['keydown', 'ArrowRight', 39], ['keyup', 'ArrowRight', 39],
    ['keydown', 'ArrowLeft', 37], ['keyup', 'ArrowLeft', 37]
  ])
  keys.length = 0
  for (const invalid of [0, -1, 1.5, '12', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, {}]) {
    assert.equal((await step(adminEvent, invalid)).ok, false)
  }
  assert.equal(keys.length, 0)
  assert.equal((await step(adminEvent, 12)).ok, true)
  assert.deepEqual(keys.map(({ type, key, code, keyCode }) => [type, key, code, keyCode]), [
    ['keydown', '1', 'Digit1', 49], ['keyup', '1', 'Digit1', 49],
    ['keydown', '2', 'Digit2', 50], ['keyup', '2', 'Digit2', 50],
    ['keydown', 'Enter', 'Enter', 13], ['keyup', 'Enter', 'Enter', 13]
  ])
  assert.equal(projector.sent.length, messageCount)
  assert.equal(handlers['verse:current']().websiteUrl, deckURL)
  let captures = 0
  projector.webContents.capturePage = async () => {
    captures++
    return {
      isEmpty: () => false, getSize: () => ({ width: 1920, height: 1080 }),
      resize: options => {
        assert.equal(options.width, 720)
        return { toJPEG: () => Buffer.from('preview') }
      }
    }
  }
  assert.match((await capture({ ...adminEvent, senderFrame: {} })).error, /Only the admin/)
  assert.equal((await capture(adminEvent)).image, 'data:image/jpeg;base64,cHJldmlldw==')
  setLanguage(adminEvent, 'zh-Hant')
  setLanguage(adminEvent, 'en')
  assert.equal(projector.sent.length, messageCount)
  assert.equal((await capture(adminEvent, false)).image, 'data:image/jpeg;base64,cHJldmlldw==')
  assert.equal((await capture(adminEvent, true)).unchanged, true)
  assert.equal(captures, 1)
  assert.equal((await handlers['verse:update'](adminEvent, {
    type: 'announcements', embedWebsite: true, websiteUrl: deckURL
  })).ok, true)
  assert.equal((await capture(adminEvent, true)).image, 'data:image/jpeg;base64,cHJldmlldw==')
  assert.equal(captures, 2)
  projector.webContents.capturePage = async () => {
    captures++
    return {
      isEmpty: () => false, getSize: () => ({ width: 720, height: 405 }),
      toJPEG: () => Buffer.from('auto-advanced')
    }
  }
  assert.equal((await capture(adminEvent, true, true)).image, 'data:image/jpeg;base64,YXV0by1hZHZhbmNlZA==')
  assert.equal(captures, 3)
  assert.equal((await capture(adminEvent, true)).unchanged, true)
  assert.equal(captures, 3)

  let releaseCapture
  let encodes = 0
  let base64Encodes = 0
  projector.webContents.capturePage = () => {
    captures++
    return new Promise(resolve => { releaseCapture = () => resolve({
      isEmpty: () => false, getSize: () => ({ width: 720 }),
      toJPEG: () => {
        encodes++
        const jpeg = Buffer.from('shared')
        jpeg.toString = (...args) => {
          base64Encodes++
          return Buffer.prototype.toString.apply(jpeg, args)
        }
        return jpeg
      }
    }) })
  }
  const simultaneous = [capture(adminEvent, false, true), capture(adminEvent, false, true)]
  assert.equal(captures, 4)
  releaseCapture()
  const shared = await Promise.all(simultaneous)
  assert.equal(encodes, 1)
  assert.equal(base64Encodes, 1)
  assert.equal(shared[0].image, shared[1].image)
  const unchangedCapture = capture(adminEvent, true, true)
  releaseCapture()
  assert.equal((await unchangedCapture).unchanged, true)
  assert.equal(base64Encodes, 1)
  const stale = capture(adminEvent, true, true)
  await step(adminEvent, 'next')
  releaseCapture()
  assert.equal((await stale).ok, false)

  const youtubeURL = 'https://youtu.be/abcdefghijk'
  const youtubePreview = handlers['projector:youtube-preview']
  const youtubeControl = handlers['projector:youtube-control']
  const reportYouTube = handlers['projector:youtube-state']
  const commandResult = handlers['projector:youtube-command-result']
  const projectorEvent = { sender: projector.webContents, senderFrame: projector.webContents.mainFrame }
  assert.equal((await send(adminEvent, { type: 'announcements', embedWebsite: true, websiteUrl: youtubeURL })).ok, true)
  let generation = handlers['verse:current']().projectorGeneration
  assert.equal(projector.sent.at(-1)[2], generation)
  assert.match((await youtubePreview(subframe, 'announcements', youtubeURL)).error, /Only the admin/)
  assert.match((await youtubeControl(subframe, 'announcements', youtubeURL, 'play')).error, /Only the admin/)
  assert.match((await youtubeControl(adminEvent, 'announcements', youtubeURL, 'execute')).error, /Invalid/)
  assert.equal((await youtubeControl(adminEvent, 'requests', youtubeURL, 'play')).ok, false)
  assert.equal((await youtubeControl(adminEvent, 'announcements', `${youtubeURL}?t=1`, 'play')).ok, false)
  reportYouTube({ ...projectorEvent, senderFrame: {} }, { generation, ready: true, state: 1, error: null })
  reportYouTube(projectorEvent, { generation: generation - 1, ready: true, state: 1, error: null })
  assert.equal((await youtubeControl(adminEvent, 'announcements', youtubeURL, 'play')).ok, false)
  reportYouTube(projectorEvent, { generation, ready: true, state: 1, error: null })
  assert.equal((await youtubeControl(adminEvent, 'announcements', youtubeURL, 'pause', generation - 1)).ok, false)
  const boundedCommands = []
  for (let index = 0; index < 16; index++) {
    const pending = youtubeControl(adminEvent, 'announcements', youtubeURL, 'pause')
    boundedCommands.push({ pending, command: projector.sent.at(-1)[1] })
  }
  assert.equal((await youtubeControl(adminEvent, 'announcements', youtubeURL, 'pause')).ok, false)
  for (const { pending, command } of boundedCommands) {
    commandResult(projectorEvent, { ...command, ok: true })
    assert.equal((await pending).ok, true)
  }
  for (const action of ['play', 'pause']) {
    const pending = youtubeControl(adminEvent, 'announcements', youtubeURL, action)
    const command = projector.sent.at(-1)[1]
    assert.equal(command.action, action)
    commandResult({ ...projectorEvent, senderFrame: {} }, { ...command, ok: true })
    commandResult(projectorEvent, { ...command, ok: true })
    assert.equal((await pending).ok, true)
  }
  reportYouTube(projectorEvent, { generation, ready: true, state: 2, error: 101 })
  assert.equal((await youtubeControl(adminEvent, 'announcements', youtubeURL, 'play')).ok, false)
  reportYouTube(projectorEvent, { generation, ready: true, state: 2, error: null })
  const youtubeImage = youtubePreview(adminEvent, 'announcements', youtubeURL, false)
  releaseCapture()
  const imageResult = await youtubeImage
  assert.equal(imageResult.image, 'data:image/jpeg;base64,c2hhcmVk')
  assert.equal(imageResult.player.state, 2)
  const unchangedYouTube = youtubePreview(adminEvent, 'announcements', youtubeURL, true)
  releaseCapture()
  assert.equal((await unchangedYouTube).unchanged, true)
  const oldImage = youtubePreview(adminEvent, 'announcements', youtubeURL, true)
  const oldCommand = youtubeControl(adminEvent, 'announcements', youtubeURL, 'play')
  const oldCommandData = projector.sent.at(-1)[1]
  assert.equal((await send(adminEvent, { type: 'requests', embedWebsite: true, websiteUrl: youtubeURL })).ok, true)
  releaseCapture()
  commandResult(projectorEvent, { ...oldCommandData, ok: true })
  assert.equal((await oldImage).ok, false)
  assert.equal((await oldCommand).ok, false)
  generation = handlers['verse:current']().projectorGeneration
  reportYouTube(projectorEvent, { generation, ready: true, state: 1, error: null })
  assert.equal((await youtubeControl(adminEvent, 'announcements', youtubeURL, 'pause')).ok, false)
  assert.equal((await youtubePreview(adminEvent, 'announcements', youtubeURL)).ok, false)

  // The empty Bible card renders the service title, but only that card can update it.
  assert.equal((await send(sendEvent, { type: 'service' }, { selectedType: 'bible' })).ok, true)
  assert.equal(handlers['verse:current']().type, 'service')
  assert.equal(handlers['verse:current']().selectedType, 'bible')
  assert.match((await send(sendEvent, { type: 'service' }, { onlyIfLive: true })).error, /no longer live/)
  assert.equal((await send(sendEvent, { type: 'bible', verse: '16' }, { onlyIfLive: true })).ok, true)
  assert.equal(projector.sent.at(-1)[1].verse, '16')
  assert.equal(handlers['verse:current']().selectedType, 'bible')

  projector.closed = true
  projector.events.closed()
  assert.equal(sessionsCleared, 1)
  assert.deepEqual(admin.sent.at(-1), ['verse:update', null])
  assert.equal((await handlers['verse:update']({ sender: admin.webContents }, { type: 'blank' })).ok, false)
  assert.equal(handlers['verse:current'](), null)
  admin.close()
  assert.equal(sessionsCleared, 1)
  assert.equal(BrowserWindow.getAllWindows().length, 0)

  storedControls.drafts.welcome.welcomeDisplay = 'time-only'
  appEvents.activate()
  assert.equal(sessionsCleared, 2)
  const [reopenedAdmin, reopenedProjector] = windows.slice(-2)
  assert.equal(reopenedProjector.isDestroyed(), false)
  assert.equal(handlers['verse:current']().type, 'welcome')
  assert.equal(handlers['verse:current']().welcomeLayout, 'centered')
  assert.equal(handlers['verse:current']().welcomeDisplay, 'time-only')
  reopenedAdmin.close()
  assert.equal(sessionsCleared, 2)
  assert.equal(reopenedProjector.isDestroyed(), true)
  assert.equal(BrowserWindow.getAllWindows().length, 0)
  assert.equal(reopenedAdmin.sent.length, 0)

  storedControls = null
  appEvents.activate()
  assert.equal(sessionsCleared, 3)
  assert.equal(BrowserWindow.getAllWindows().length, 2)
  assert.equal(handlers['verse:current']().welcomeLayout, 'side')
  assert.equal(handlers['verse:current']().welcomeDisplay, 'time-date')
  const [restoringAdmin, restoringProjector] = windows.slice(-2)
  electron.dialog.showMessageBox = async () => ({ response: 1 })
  await handlers['settings:restore']({ sender: restoringAdmin.webContents, senderFrame: restoringAdmin.webContents.mainFrame })
  assert.equal(restoredBackup.file, '/backup.json')
  assert.equal(relaunched, true)
  assert.equal(exitCode, 0)
  relaunched = false
  exitCode = undefined
  const resettingAdmin = { sender: restoringAdmin.webContents, senderFrame: restoringAdmin.webContents.mainFrame }
  electron.dialog.showMessageBox = async () => ({ response: 0 })
  assert.equal(await handlers['settings:reset'](resettingAdmin), false)
  assert.deepEqual([storageCleared, storeReset, relaunched], [0, 0, false])
  electron.dialog.showMessageBox = async () => ({ response: 1 })
  await handlers['settings:reset'](resettingAdmin)
  assert.deepEqual([storageCleared, storeReset, relaunched, exitCode], [1, 1, true, 0])
  // Saves from the closing window cannot recreate the deleted profile.
  const lateSave = await handlers['settings:save'](resettingAdmin, { revision: 1e9, controls: { language: 'en' } })
  assert.equal(lateSave.ok, false)
  restoringAdmin.close()
  assert.equal(restoringProjector.isDestroyed(), true)
  assert.equal(sessionsCleared, 3)
})

test('turning off title auto-sizing keeps sermon titles at their chosen size but still fits everything else', () => {
  assert.equal(presentation.normalize({}).autoFitTitles, true)
  assert.equal(presentation.normalize({ autoFitTitles: 'false' }).autoFitTitles, true)
  assert.equal(presentation.normalize({ autoFitTitles: false }).autoFitTitles, false)
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const run = (titleClass, hostClasses, autoFit) => {
    const classes = new Set(hostClasses)
    const title = {
      style: {}, textContent: 'A very long sermon title',
      classList: { contains: name => name === titleClass },
      contains: node => node.parentElement === title,
      getBoundingClientRect: () => ({ top: 16, bottom: 150, left: 22, right: 698 })
    }
    const field = { parentElement: title, style: {}, classList: { contains: () => false } }
    const other = { parentElement: {}, style: {}, classList: { contains: () => false } }
    const rule = titleClass === 'service-title' ? null : { style: {}, getBoundingClientRect: () => ({ top: 122, bottom: 123 }) }
    const content = { style: {}, getBoundingClientRect: () => ({ top: 176 }) }
    if (!autoFit) classes.add('titles-no-autofit')
    const host = {
      classList: { contains: name => classes.has(name) },
      parentElement: { clientWidth: 720, clientHeight: 405 }, style: {},
      getBoundingClientRect: () => ({ top: 0, bottom: 405, left: 0, right: 720 }),
      querySelector: selector => ({
        '.slide-title, .slide-heading, .service-title': title, '.slide-rule': rule, '.slide-content': content,
        '.slide-footer, .slide-service-label': { getBoundingClientRect: () => ({ top: 370 }) }
      })[selector],
      querySelectorAll: selector => selector === '.renderer-text-field' ? [field, other] : []
    }
    const fitted = []
    const context = vm.createContext({
      matchHeadingHeights() {}, matchBilingualHeights() {}, overflows: () => false, titleInkBottom: () => 150,
      fitFontSize: node => fitted.push(node), fitContentFont: node => fitted.push(node), balanceHymnContent() {}
    })
    vm.runInContext(source.slice(source.indexOf('  function fit(host)'), source.indexOf('  const api =')), context)
    context.fit(host)
    return { fitted, title, field, other, content }
  }
  for (const [titleClass, hostClasses] of [['service-title', ['slide-service']], ['slide-title', ['slide-hymns']], ['slide-title', ['slide-bible', 'match-hymn-title']]]) {
    const on = run(titleClass, hostClasses, true)
    assert.ok(on.fitted.includes(on.title) || on.fitted.includes(on.field), `${titleClass} fits while enabled`)
    const off = run(titleClass, hostClasses, false)
    assert.ok(!off.fitted.includes(off.title) && !off.fitted.includes(off.field))
    assert.ok(off.fitted.includes(off.other) && off.fitted.includes(off.content), 'body text still fits')
    assert.equal(off.title.style.fontSize, titleClass === 'slide-title' ? '' : undefined)
  }
  // Slide headings on other slides keep fitting whatever the setting says.
  const heading = run('slide-heading', ['slide-requests'], false)
  assert.ok(heading.fitted.includes(heading.title))
})

test('the Chinese prayer steps grow and spread to end where the English steps end, unless a custom size is chosen', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const run = fieldScale => {
    const english = { children: [{ textContent: 'One', getBoundingClientRect: () => ({ bottom: 100 }) },
      { textContent: ' ', getBoundingClientRect: () => ({ bottom: 400 }) }] }
    const steps = ['一', '二', '三'].map(text => ({ textContent: text, style: {}, marginBottom: '9px' }))
    const column = { style: { fontSize: '' }, children: [...steps, { textContent: '', style: {} }] }
    const size = () => parseFloat(column.style.fontSize) || 20
    // The last step ends at 10 + 3 * size + margins, so it reaches 100 near 26px; spacing then absorbs the rest.
    steps.forEach((step, index) => {
      step.getBoundingClientRect = () => ({ bottom: 10 + (index + 1) * size() + index * parseFloat(step.style.marginBottom || 9) })
    })
    const host = { classList: { contains: () => false }, querySelector: selector =>
      selector === '.text-column.text-zh' ? column : selector === '.text-column.text-en' ? english : null }
    const context = vm.createContext({
      overflows: () => false, fitFontSize() {}, parseFloat, Array, Math,
      getComputedStyle: node => ({ fontSize: node === column ? column.style.fontSize || '20px' : '', marginBottom: node.marginBottom ?? '9px',
        getPropertyValue: () => String(fieldScale) })
    })
    vm.runInContext(source.slice(source.indexOf('  function fillChineseColumn('), source.indexOf('  function fitClockTime(')), context)
    context.fillChineseColumn(host, 1)
    return { size: column.style.fontSize, margins: steps.map(step => step.style.marginBottom) }
  }
  const grown = run(1)
  assert.ok(parseFloat(grown.size) > 20, `grown to ${grown.size}`)
  assert.equal(grown.margins[2], '')
  const custom = run(1.2)
  assert.equal(custom.size, '')
  assert.deepEqual(custom.margins, ['', '', ''])
})

test('sermon title auto-sizing re-matches the Chinese line at every trial size and keeps the largest size that fits', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const classes = new Set(['slide-title'])
  // Wrapping makes the fit non-monotonic: 28px fits even though 27px and 29px do not.
  const need = size => size === 28 || size <= 26 ? 100 : 130
  const title = {
    style: {}, textContent: 'Long title', classList: { contains: name => classes.has(name) },
    contains: () => false,
    getBoundingClientRect() { return { bottom: need(parseFloat(this.style.fontSize) || 36) } }
  }
  const rule = { hidden: false, style: {}, getBoundingClientRect: () => ({ top: 122 }) }
  const content = { style: {}, hidden: false, getBoundingClientRect: () => ({ top: 140 }) }
  const host = {
    parentElement: { clientWidth: 720, clientHeight: 405 }, style: {}, className: 'slide-canvas slide-hymns',
    classList: { contains: name => name === 'slide-hymns' },
    getBoundingClientRect: () => ({ top: 0 }),
    querySelector: selector => selector === '.slide-title, .slide-heading, .service-title' ? title
      : selector === '.slide-rule' ? rule : selector === '.slide-content' ? content
        : selector === '.slide-footer, .slide-service-label' ? { getBoundingClientRect: () => ({ top: 370 }) } : null,
    querySelectorAll: () => []
  }
  let matched = 0
  const context = vm.createContext({
    matchHeadingHeights() {}, matchBilingualHeights() { matched++ }, fitContentFont() {}, balanceHymnContent() {}, titleInkBottom: () => 100,
    overflows: () => false, getComputedStyle: () => ({ fontSize: '36px' }),
    // The quick search lands on 26px, as a binary search over a non-monotonic fit can.
    fitFontSize(node) {
      node.style.fontSize = '26px'
    }
  })
  vm.runInContext(source.slice(source.indexOf('  function fit(host)'), source.indexOf('  const api =')), context)
  context.fit(host)
  assert.equal(title.style.fontSize, '28px')
  assert.ok(matched > 5, 'the Chinese size is recalculated for every trial size')
})

test('service hymns text, including the HYMNS label, sits equally far from the divider and the highest footer item', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/presentation.js'), 'utf8')
  const metrics = { fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 4, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 0 }
  const document = {
    createRange: () => ({ selectNodeContents(node) { this.node = node }, getBoundingClientRect() { return this.node.bounds } }),
    createTreeWalker: () => {
      const texts = [...texts_]
      return { nextNode: () => texts.shift() ?? null }
    }
  }
  const texts_ = [
    { textContent: 'HYMNS', bounds: { top: 300, bottom: 328, height: 28 }, parentElement: { closest: () => null } },
    { textContent: '456', bounds: { top: 500, bottom: 560, height: 60 }, parentElement: { closest: () => null } }
  ]
  const context = vm.createContext({
    opticalContexts: new WeakMap([[document, { measureText: () => metrics }]]),
    logoAspect: 462 / 2100,
    getComputedStyle: () => ({ fontStyle: 'normal', fontWeight: '400', fontSize: '20px', fontFamily: 'Georgia' })
  })
  vm.runInContext(source.slice(source.indexOf('  // Optical top and bottom'), source.indexOf('  const pairedFontSizes')), context)
  const footer = { getBoundingClientRect: () => ({ top: 700 }) }
  const host = { querySelectorAll: () => [footer], getBoundingClientRect: () => ({ bottom: 720 }) }
  const rule = { getBoundingClientRect: () => ({ bottom: 200 }) }
  const content = { ownerDocument: document, style: {} }
  context.balanceHymnContent(host, rule, content, 2)
  // Ink runs from 306 to 552, leaving 106 above and 148 below, so the text moves down 21 slide px.
  assert.equal(content.style.paddingTop, '21px')
  assert.equal(content.style.paddingBottom, '')
})

test('a line break symbol in a sermon title renders as a real line break', () => {
  for (const type of ['service', 'hymns', 'bible']) {
    const { host, nodes } = makeHost()
    presentation.render(host, { type, englishTitle: `Walking by ${presentation.titleBreak} Faith`, chineseTitle: `憑信心${presentation.titleBreak}行事` })
    const lines = nodes.filter(node => /\b(english|chinese)-line\b/.test(node.className)).map(node => node.textContent)
    assert.deepEqual(lines, ['Walking by\nFaith', '憑信心\n行事'], type)
  }
})
