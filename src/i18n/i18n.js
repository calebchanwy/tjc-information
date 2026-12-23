// Language files provide phrases for the Control Center and bilingual slides.
//
// Static markup is tagged with data-i18n="key" (text) or data-i18n-<attribute>="key" for title,
// aria-label, placeholder and alt. Optional parameters go in data-i18n-params or
// data-i18n-<attribute>-params as JSON. Scripts use I18n.setText/setAttribute, which tag elements the
// same way, so I18n.apply() can re-translate everything when the language changes.
;(function (root) {
  const catalogue = typeof module !== 'undefined' && module.exports
    ? { en: require('./en'), 'zh-Hant': require('./zh-Hant'), 'zh-Hans': require('./zh-Hans') }
    : root.I18nLanguages
  const defaultLanguage = 'en'
  const languages = Object.entries(catalogue).map(([id, { name }]) => ({ id, name }))
  const warned = new Set()

  function resolveLanguage (id) {
    return typeof id === 'string' && Object.hasOwn(catalogue, id) ? id : defaultLanguage
  }

  function resolveSlideLanguage (language, previous) {
    if (language === 'zh-Hant' || language === 'zh-Hans') return language
    return previous === 'zh-Hans' ? 'zh-Hans' : 'zh-Hant'
  }
  function resolveProjectorLanguages (primary, secondary, language, previous) {
    if (primary === 'en' && ['zh-Hant', 'zh-Hans'].includes(secondary)) return { primary, secondary }
    if (secondary === 'en' && ['zh-Hant', 'zh-Hans'].includes(primary)) return { primary, secondary }
    return { primary: 'en', secondary: resolveSlideLanguage(language, previous) }
  }

  function translate (language, key, params) {
    const phrases = catalogue[resolveLanguage(language)].phrases
    let text = Object.hasOwn(phrases, key) ? phrases[key] : catalogue[defaultLanguage].phrases[key]
    if (typeof text !== 'string') {
      if (!warned.has(key)) {
        warned.add(key)
        console.warn(`Missing phrase: ${key}`)
      }
      text = String(key)
    }
    if (!params) return text
    return text.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(params, name) ? String(params[name]) : match)
  }

  function addPhrases (translations) {
    for (const { id } of languages) {
      for (const [key, text] of Object.entries(translations[id])) {
        if (typeof text !== 'string' || Object.hasOwn(catalogue[id].phrases, key)) {
          throw new Error(`Invalid or duplicate phrase: ${id} ${key}`)
        }
      }
    }
    for (const { id } of languages) Object.assign(catalogue[id].phrases, translations[id])
  }

  const core = { defaultLanguage, languages, resolveLanguage, resolveSlideLanguage, resolveProjectorLanguages, translate, addPhrases }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = core
    return
  }

  const storageKey = 'tjc-control-center-language'
  const slideStorageKey = 'tjc-slide-language'
  const attributes = {
    title: 'i18nTitle',
    'aria-label': 'i18nAriaLabel',
    placeholder: 'i18nPlaceholder',
    alt: 'i18nAlt'
  }
  const selector = ['[data-i18n]', ...Object.keys(attributes).map(attribute => `[data-i18n-${attribute}]`)].join(',')
  let language = defaultLanguage
  let slideLanguage = resolveSlideLanguage(language)
  try {
    language = resolveLanguage(root.controlSettings ? root.controlSettings.controls?.language : root.localStorage?.getItem(storageKey))
    slideLanguage = resolveSlideLanguage(language, root.controlSettings ? root.controlSettings.controls?.slideLanguage : root.localStorage?.getItem(slideStorageKey))
  } catch {
    // Storage can be unavailable; English is used.
  }
  let projectorLanguages = resolveProjectorLanguages(root.controlSettings?.controls?.primaryLanguage,
    root.controlSettings?.controls?.secondaryLanguage, language, slideLanguage)
  slideLanguage = projectorLanguages.primary === 'en' ? projectorLanguages.secondary : projectorLanguages.primary

  function t (key, params) {
    return translate(language, key, params)
  }

  function encode (params) {
    return params ? JSON.stringify(params) : ''
  }

  function decode (json) {
    if (!json) return undefined
    try { return JSON.parse(json) } catch { return undefined }
  }

  function write (element, property, value) {
    if (element[property] !== value) element[property] = value
  }

  function writeAttribute (element, attribute, value) {
    if (element.getAttribute(attribute) !== value) element.setAttribute(attribute, value)
  }

  function translateElement (element) {
    const { dataset } = element
    if (dataset.i18n) write(element, 'textContent', t(dataset.i18n, decode(dataset.i18nParams)))
    for (const [attribute, name] of Object.entries(attributes)) {
      if (dataset[name]) writeAttribute(element, attribute, t(dataset[name], decode(dataset[`${name}Params`])))
    }
  }

  // Shows a phrase and remembers it so a language change re-translates the element. An empty key clears it.
  function setText (element, key, params) {
    if (!element) return
    if (!key) {
      setPlainText(element, '')
      return
    }
    element.dataset.i18n = key
    if (params) element.dataset.i18nParams = encode(params)
    else delete element.dataset.i18nParams
    write(element, 'textContent', t(key, params))
  }

  // Shows text that is not a phrase, such as a version number or an error from elsewhere.
  function setPlainText (element, text) {
    if (!element) return
    delete element.dataset.i18n
    delete element.dataset.i18nParams
    write(element, 'textContent', text)
  }

  function setAttribute (element, attribute, key, params) {
    const name = attributes[attribute]
    if (!element || !name) return
    element.dataset[name] = key
    if (params) element.dataset[`${name}Params`] = encode(params)
    else delete element.dataset[`${name}Params`]
    writeAttribute(element, attribute, t(key, params))
  }

  function apply (scope = root.document) {
    if (!scope) return
    if (scope === root.document) scope.documentElement.lang = language
    if (scope.dataset) translateElement(scope)
    scope.querySelectorAll(selector).forEach(translateElement)
  }

  function setLanguage (id) {
    const next = resolveLanguage(id)
    if (next === language) return
    language = next
    try {
      if (!root.controlSettings) {
        root.localStorage?.setItem(storageKey, language)
        root.localStorage?.setItem(slideStorageKey, slideLanguage)
      }
    } catch {
      // The choice still applies until the window closes.
    }
    apply(root.document)
    root.document.dispatchEvent(new Event('language-change'))
  }

  function setProjectorLanguages (primary, secondary) {
    const next = resolveProjectorLanguages(primary, secondary)
    if (next.primary !== primary || next.secondary !== secondary) throw new Error('Choose English and one Chinese script')
    if (next.primary === projectorLanguages.primary && next.secondary === projectorLanguages.secondary) return
    projectorLanguages = next
    slideLanguage = next.primary === 'en' ? next.secondary : next.primary
    root.document.dispatchEvent(new Event('language-change'))
  }

  root.I18n = {
    ...core,
    get language () { return language },
    get slideLanguage () { return slideLanguage },
    get primaryLanguage () { return projectorLanguages.primary },
    get secondaryLanguage () { return projectorLanguages.secondary },
    t,
    setLanguage,
    setProjectorLanguages,
    apply,
    setText,
    setPlainText,
    setAttribute
  }
})(typeof window !== 'undefined' ? window : globalThis)
