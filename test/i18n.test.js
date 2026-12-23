const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const languages = {
  en: require('../src/i18n/en'),
  'zh-Hant': require('../src/i18n/zh-Hant'),
  'zh-Hans': require('../src/i18n/zh-Hans')
}
const i18n = require('../src/i18n/i18n')
const presentation = require('../src/presentation')

const src = path.join(__dirname, '../src')
i18n.addPhrases(require('../src/remote/i18n.json'))
for (const entry of fs.readdirSync(path.join(src, 'integrations'), { withFileTypes: true })) {
  if (entry.isDirectory()) i18n.addPhrases(require(path.join(src, 'integrations', entry.name, 'i18n.json')))
}
const english = languages.en.phrases
const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()

test('projector language pairs preserve legacy script and require English plus Chinese', () => {
  for (const script of ['zh-Hant', 'zh-Hans']) {
    assert.deepEqual(i18n.resolveProjectorLanguages(undefined, undefined, script), { primary: 'en', secondary: script })
    assert.deepEqual(i18n.resolveProjectorLanguages(script, 'en', 'en'), { primary: script, secondary: 'en' })
    assert.deepEqual(i18n.resolveProjectorLanguages('en', script, 'zh-Hant'), { primary: 'en', secondary: script })
  }
  assert.deepEqual(i18n.resolveProjectorLanguages('zh-Hant', 'zh-Hans'), { primary: 'en', secondary: 'zh-Hant' })
})

function sourceFiles(directory = src) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return ['styles', 'i18n'].includes(entry.name) ? [] : sourceFiles(file)
    return /\.(?:m?js|html)$/.test(entry.name) || entry.name === 'manifest.json' ? [file] : []
  })
}

test('every language has every English phrase with the same placeholders', () => {
  for (const [id, { name, phrases }] of Object.entries(languages)) {
    assert.ok(name?.trim(), `${id} needs a name`)
    assert.deepEqual(Object.keys(phrases).sort(), Object.keys(english).sort(), `${id} phrase keys`)
    for (const [key, text] of Object.entries(phrases)) {
      assert.ok(typeof text === 'string' && text.trim(), `${id} ${key} is empty`)
      assert.deepEqual(placeholders(text), placeholders(english[key]), `${id} ${key} placeholders`)
    }
  }
})

test('a conflicting integration cannot replace core phrases or install a partial language', () => {
  assert.throws(() => i18n.addPhrases({
    en: { 'other.title': 'Other' }, 'zh-Hant': { 'tabs.Service': 'Other' }, 'zh-Hans': {}
  }), /duplicate phrase/)
  assert.equal(Object.hasOwn(english, 'other.title'), false)
  assert.equal(i18n.translate('en', 'tabs.Service'), 'Service')
})

test('translation fills parameters and falls back to English, then to the key', t => {
  const warn = t.mock.method(console, 'warn', () => {})
  assert.equal(i18n.translate('zh-Hant', 'live.showing', { label: '代禱事項' }), '投影中：代禱事項')
  assert.equal(i18n.resolveLanguage('fr'), 'en')
  assert.equal(i18n.resolveLanguage('toString'), 'en')
  assert.equal(i18n.translate('fr', 'live.showing', { label: 'Prayer requests' }), 'Live: Prayer requests')
  const chinese = languages['zh-Hant'].phrases
  const blank = chinese['live.blank']
  delete chinese['live.blank']
  try {
    assert.equal(i18n.translate('zh-Hant', 'live.blank'), 'Projector is blank')
  } finally {
    chinese['live.blank'] = blank
  }
  assert.equal(i18n.translate('zh-Hant', 'missing.phrase'), 'missing.phrase')
  assert.equal(i18n.translate('en', 'missing.phrase'), 'missing.phrase')
  assert.equal(warn.mock.callCount(), 1)
})

test('the Control Center starts in the saved language even when older local storage disagrees', () => {
  const localStorage = { getItem: () => 'zh-Hant' }
  const page = fs.readFileSync(path.join(src, 'admin.html'), 'utf8')
  function load(controls) {
    const window = { localStorage, electronAPI: { loadSettings: () => ({ ok: true, controls }) } }
    const context = vm.createContext({ window, localStorage, console })
    for (const [, file] of page.matchAll(/<script src="(settings-save-queue\.js|control-settings\.js|i18n\/[^"]+)"/g)) {
      vm.runInContext(fs.readFileSync(path.join(src, file), 'utf8'), context)
    }
    return window.I18n
  }
  const chinese = load({ language: 'zh-Hans' })
  assert.equal(chinese.language, 'zh-Hans')
  assert.equal(chinese.slideLanguage, 'zh-Hans')
  assert.equal(chinese.t('tabs.Settings'), '设置')
  assert.deepEqual(structuredClone(chinese.languages), i18n.languages)
  const english = load({ language: 'en', slideLanguage: 'zh-Hans' })
  assert.equal(english.t('tabs.Settings'), 'Settings')
  assert.equal(english.slideLanguage, 'zh-Hans')
})

test('changing language re-translates tagged text and attributes and is remembered', () => {
  class Element {
    constructor() { this.dataset = {}; this.attributes = {}; this.textContent = '' }
    getAttribute(name) { return this.attributes[name] ?? null }
    setAttribute(name, value) { this.attributes[name] = value }
  }
  function load(storage) {
    const elements = []
    const events = []
    const document = {
      documentElement: {},
      querySelectorAll: () => elements,
      dispatchEvent: event => events.push(event.type)
    }
    const window = { document, localStorage: { getItem: key => storage[key] ?? null, setItem: (key, value) => { storage[key] = value } } }
    const context = vm.createContext({ window, console, Event: class { constructor(type) { this.type = type } } })
    for (const file of [...Object.keys(languages), 'i18n']) vm.runInContext(fs.readFileSync(path.join(src, 'i18n', `${file}.js`), 'utf8'), context)
    const create = () => { const element = new Element(); elements.push(element); return element }
    return { I18n: window.I18n, document, events, create }
  }

  const storage = {}
  const { I18n, document, events, create } = load(storage)
  assert.equal(I18n.language, 'en')
  assert.equal(I18n.slideLanguage, 'zh-Hant')
  const status = create()
  const button = create()
  const version = create()
  I18n.setText(status, 'live.showing', { label: 'Hymnal' })
  I18n.setAttribute(button, 'aria-label', 'hymns.remove', { number: 184 })
  I18n.setPlainText(version, '1.2.0')
  assert.equal(status.textContent, 'Live: Hymnal')
  assert.equal(button.getAttribute('aria-label'), 'Remove hymn 184')

  I18n.setLanguage('zh-Hant')
  assert.equal(document.documentElement.lang, 'zh-Hant')
  assert.equal(status.textContent, '投影中：Hymnal')
  assert.equal(button.getAttribute('aria-label'), '移除詩歌 184')
  assert.equal(version.textContent, '1.2.0')
  assert.deepEqual(events, ['language-change'])
  I18n.setText(status, '')
  I18n.setLanguage('zh-Hant')
  assert.equal(status.textContent, '')
  assert.deepEqual(events, ['language-change'])

  assert.equal(load(storage).I18n.language, 'zh-Hant')
  I18n.setLanguage('zh-Hans')
  assert.equal(document.documentElement.lang, 'zh-Hans')
  assert.equal(button.getAttribute('aria-label'), '移除诗歌 184')
  assert.equal(load(storage).I18n.language, 'zh-Hans')
  assert.equal(I18n.slideLanguage, 'zh-Hant')
  I18n.setProjectorLanguages('zh-Hans', 'en')
  assert.equal(I18n.primaryLanguage, 'zh-Hans')
  assert.equal(I18n.secondaryLanguage, 'en')
  I18n.setLanguage('en')
  assert.equal(button.getAttribute('aria-label'), 'Remove hymn 184')
  assert.equal(I18n.slideLanguage, 'zh-Hans')
  assert.equal(load(storage).I18n.slideLanguage, 'zh-Hans')
  I18n.setLanguage('zh-Hant')
  assert.equal(I18n.slideLanguage, 'zh-Hans')
  assert.equal(load({ 'tjc-control-center-language': 'xx' }).I18n.language, 'en')
})

test('every phrase the Control Center and projector use exists', () => {
  const namespaces = new Set(Object.keys(english).map(key => key.split('.')[0]))
  const used = new Set()
  for (const file of sourceFiles()) {
    const text = fs.readFileSync(file, 'utf8')
    if (path.basename(file) === 'manifest.json') used.add(`tabs.${JSON.parse(text).tab}`)
    for (const [, key] of text.matchAll(/data-i18n(?:-(?:title|aria-label|placeholder|alt))?="([^"]+)"/g)) used.add(key)
    for (const [, key] of text.matchAll(/['"]([A-Za-z][A-Za-z0-9]*\.[\w-]+)['"]/g)) {
      if (namespaces.has(key.split('.')[0]) && key !== 'youtube.com') used.add(key)
    }
  }
  const controls = fs.readFileSync(path.join(src, 'tabs/service-controls.js'), 'utf8')
  const definitions = controls.match(/const definitions = \{([\s\S]*?)\n {2}\}/)[1]
  for (const [, key, placeholder] of definitions.matchAll(/(\w+): \['\w+'(, true)?\]/g)) {
    used.add(`fields.${key}`)
    if (placeholder) used.add(`placeholders.${key}`)
  }
  for (const key of ['englishBook', 'chineseBook']) used.add(`fields.${key}Suggestions`)
  for (const [, key] of controls.match(/const customTextParts = \[(.*?)\]/)[1].matchAll(/'(\w+)'/g)) used.add(`customTextParts.${key}`)
  for (const slide of presentation.slides) used.add(`slides.${slide.id}`)
  for (const layout of presentation.layouts) used.add(`layouts.${layout.id}`).add(`layoutCaptions.${layout.id}`)
  for (const fields of Object.values(presentation.textStyleFields)) fields.forEach(field => used.add(`textParts.${field.key}`))
  for (const field of presentation.styleFieldsFor('custom-1')) used.add(`textParts.${field.key}`)
  for (const part of Object.keys(presentation.communionParts)) used.add(`communionParts.${part}`)
  for (let day = 0; day < 7; day++) used.add(`days.${day}`)
  for (const state of [-1, 0, 1, 2, 3, 5]) used.add(`youtube.state${state}`)

  const missing = [...used].filter(key => !Object.hasOwn(english, key))
  assert.deepEqual(missing, [])
  const unused = Object.keys(english).filter(key => !used.has(key))
  assert.deepEqual(unused, [])
})
