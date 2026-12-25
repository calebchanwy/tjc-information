const $ = id => document.getElementById(id)
const i18n = window.I18n
i18n.apply(document)

const moduleRegistry = window.adminTabModules || {}
const tabOrder = ['Service', 'Personalisation', 'Settings']

const adminPanelTitle = document.getElementById('admin-panel-title')
const sidebar = document.getElementById('sidebar')
const sidebarToggle = document.getElementById('sidebar-toggle')

async function loadJsonFile(path) {
  try {
    const response = await fetch(path)
    if (!response.ok) {
      throw new Error(`Failed to load ${path}: ${response.status}`)
    }
    return await response.json()
  } catch (error) {
    console.error(error)
    return {}
  }
}

function loadTabModules() {
  return Promise.all(tabOrder.map(async tabName => {
    const module = moduleRegistry[tabName]
    if (!module?.file) return ''

    try {
      const response = await fetch(module.file)
      if (!response.ok) throw new Error(`Failed to load ${module.file}`)
      return await response.text()
    } catch (error) {
      console.error(error)
      return `<section class="tab-panel hidden" data-tab-panel="${tabName}"><div class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" data-i18n="app.tabLoadFailed"></div></section>`
    }
  }))
}

function renderTabModules(panels) {
  const tabContent = document.getElementById('tab-content')
  tabContent.innerHTML = panels.join('')
  i18n.apply(tabContent)
  $('sidebar-nav').addEventListener('click', event => {
    const button = event.target.closest('.nav-tab')
    if (button && !button.hidden) setActiveTab(button.dataset.tab)
  })
}

function setSidebarCollapsed(collapsed) {
  sidebar.toggleAttribute('data-collapsed', collapsed)
  sidebarToggle.setAttribute('aria-expanded', String(!collapsed))
  i18n.setAttribute(sidebarToggle, 'aria-label', collapsed ? 'sidebar.expand' : 'sidebar.collapse')
}
setSidebarCollapsed(window.controlSettings.controls?.panels?.sidebarCollapsed !== false)
sidebarToggle?.addEventListener('click', () => {
  setSidebarCollapsed(!sidebar.hasAttribute('data-collapsed'))
  window.serviceController?.savePreferences()
})

function syncLanguage() {
  window.electronAPI?.setLanguage?.(i18n.language, i18n.primaryLanguage, i18n.secondaryLanguage)?.catch(error => console.error('Unable to share the language with the app', error))
}

syncLanguage()
document.addEventListener('language-change', syncLanguage)

function setActiveTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach((button) => {
    const isActive = button.dataset.tab === tabName
    button.classList.toggle('bg-white/10', isActive)
    button.classList.toggle('font-semibold', isActive)
    button.classList.toggle('text-white/90', isActive)
    button.classList.toggle('border', isActive)
    button.classList.toggle('border-white/10', isActive)
    button.classList.toggle('text-slate-200', !isActive)
    button.classList.toggle('hover:bg-white/5', !isActive)
    button.setAttribute('aria-pressed', String(isActive))
  })

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    const isVisible = panel.dataset.tabPanel === tabName
    panel.classList.toggle('hidden', !isVisible)
  })

  i18n.setText(adminPanelTitle, `tabs.${tabName}`)
  document.dispatchEvent(new Event('admin-tab-change'))
}

function bindServiceInputHandlers() {
  const ids = ['englishBook', 'chineseBook']

  ids.forEach(id => {
    const el = document.getElementById(id)
    if (!el) return
    const isEnglish = id === 'englishBook'
    const listId = `${isEnglish ? 'english' : 'chinese'}-book-suggestions`
    const list = $(listId)

    el.oninput = () => {
      renderBookSuggestions(id, listId, isEnglish)
      if (isEnglish && $('autofill-books')?.checked) {
        const english = getTranslatedEnglishBook(el.value)
        if (english && normalizeBookKey(el.value) === normalizeBookKey(english)) {
          autofillBookCounterpart('englishBook', true)
        }
      }

      if (!isEnglish && $('autofill-books')?.checked) {
        const chinese = getTranslatedChineseBook(el.value)
        if (chinese && normalizeBookKey(el.value) === normalizeBookKey(chinese)) {
          autofillBookCounterpart('chineseBook', false)
        }
      }
    }

    el.addEventListener('focus', () => renderBookSuggestions(id, listId, isEnglish))
    el.addEventListener('blur', () => closeBookSuggestions(el, list))
    el.addEventListener('keydown', event => {
      if (event.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (list.classList.contains('hidden')) renderBookSuggestions(id, listId, isEnglish)
        if (!list.firstElementChild) return
        event.preventDefault()
        const active = list.querySelector('[aria-selected="true"]')
        const next = event.key === 'ArrowDown'
          ? active?.nextElementSibling || list.firstElementChild
          : active?.previousElementSibling || list.lastElementChild
        active?.setAttribute('aria-selected', 'false')
        next.setAttribute('aria-selected', 'true')
        el.setAttribute('aria-activedescendant', next.id)
        next.scrollIntoView({ block: 'nearest' })
        return
      }
      if (!['Enter', 'Tab'].includes(event.key) || list.classList.contains('hidden')) return
      const active = list.querySelector('[aria-selected="true"]')
      if (!el.value.trim() && !active) return
      const option = active || list.firstElementChild
      if (!option) return
      event.preventDefault()
      if (event.repeat) return
      option.click()
    })
  })

  document.querySelectorAll('[data-book-trigger]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()

      const inputId = button.dataset.bookTrigger
      const listId = inputId === 'englishBook' ? 'english-book-suggestions' : 'chinese-book-suggestions'
      $(inputId)?.focus()
      renderBookSuggestions(inputId, listId, inputId === 'englishBook')
    })
  })
}

function loadExtensions(controls) {
  import('./remote/settings.mjs').then(module => module.initRemoteControl(controls)).catch(error => {
    console.error('Unable to initialize remote control', error)
    const message = document.createElement('p')
    message.className = 'control-status error'
    message.setAttribute('role', 'alert')
    i18n.setText(message, 'remote.failed')
    $('integration-settings')?.after(message)
  })
  import('./integrations/manager.mjs').then(module => module.initIntegrations(controls)).catch(error => {
    console.error('Unable to initialize integrations', error)
    $('integration-settings').hidden = false
    i18n.setText($('integration-error'), 'integrations.unavailable')
  })
}

Promise.all([
  loadTabModules(), loadJsonFile('data/hymns.json'), loadJsonFile('data/books.json'), window.ServiceTypesReady
]).then(([panels, hymns, books]) => {
  window.hymnLibrary = hymns
  window.Presentation.setHymnTitles(hymns)
  window.bookMap = books
  window.Presentation.setSlidePresets(books, window.ServiceTypes.labelPairs)
  renderTabModules(panels)
  setActiveTab('Service')
  if (typeof window.initHymnPanel === 'function') window.initHymnPanel()
  window.initServiceControls(window.electronAPI?.edition === 'extended' ? loadExtensions : undefined)
  bindServiceInputHandlers()
  window.initSettings()
}).catch(error => {
  console.error('Unable to initialize admin controls', error)
  const message = document.createElement('p')
  message.className = 'control-status error'
  message.setAttribute('role', 'alert')
  i18n.setText(message, 'app.loadFailed')
  document.getElementById('tab-content').replaceChildren(message)
})

let bookMaps

function getBookMaps() {
  if (bookMaps && bookMaps.source === window.bookMap && bookMaps.language === i18n.slideLanguage) return bookMaps
  const bookMap = Object.fromEntries(Object.entries(window.bookMap).map(([english, titles]) =>
    [english, window.Presentation.chineseText(titles)]))
  const englishBookOptions = Object.keys(bookMap).map((key) => capitalizeWords(key))
  const chineseBookOptions = [...new Set(Object.values(bookMap))]
  const englishBookSearchOptions = englishBookOptions.map(option => [option, normalizeBookSuggestion(option)])
  const chineseBookSearchOptions = chineseBookOptions.map(option => [option, normalizeBookSuggestion(option)])
  const englishEntries = Object.entries(bookMap).map(([english, chinese]) => ({
    english: capitalizeWords(english),
    chinese,
    englishKey: normalizeBookKey(english),
    chineseKey: normalizeBookKey(chinese)
  }))
  const englishToChineseMap = Object.fromEntries(
    Object.entries(bookMap).map(([english, chinese]) => [normalizeBookKey(english), chinese])
  )
  const chineseToEnglishMap = Object.fromEntries(
    Object.entries(bookMap).map(([english, chinese]) => [normalizeBookKey(chinese), capitalizeWords(english)])
  )

  bookMaps = { source: window.bookMap, language: i18n.slideLanguage, englishBookOptions, chineseBookOptions, englishBookSearchOptions, chineseBookSearchOptions, englishEntries, englishToChineseMap, chineseToEnglishMap }
  return bookMaps
}

function normalizeBookKey(value) {
  return (value || '').toLowerCase().trim().replace(/\./g, '').replace(/\s+/g, ' ')
}

function normalizeBookSuggestion(value) {
  return (value || '').toLowerCase().trim().replace(/[,。]/g, '').replace(/\s+/g, ' ')
}

function capitalizeWords(s) {
  return (s || '').split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

function getTranslatedEnglishBook(inputValue) {
  const normalized = normalizeBookKey(inputValue)
  if (!normalized) return null

  const entries = getBookMaps().englishEntries
  const direct = entries.find(entry => entry.englishKey === normalized)
  if (direct) return direct.english

  const partial = entries.find(({ englishKey }) => englishKey.includes(normalized) || normalized.includes(englishKey))
  return partial?.english || null
}

function getTranslatedChineseBook(inputValue) {
  const normalized = normalizeBookKey(inputValue)
  if (!normalized) return null

  const entries = getBookMaps().englishEntries
  const direct = entries.find(entry => entry.chineseKey === normalized)
  if (direct) return direct.chinese

  const partial = entries.find(({ chineseKey }) => chineseKey.includes(normalized) || normalized.includes(chineseKey))
  return partial?.chinese || null
}

function setBookPair(englishValue, chineseValue) {
  const englishInput = document.getElementById('englishBook')
  const chineseInput = document.getElementById('chineseBook')
  if (!englishInput || !chineseInput) return

  const nextEnglish = englishValue ? capitalizeWords(englishValue.trim()) : englishInput.value.trim()
  const nextChinese = chineseValue ? chineseValue.trim() : chineseInput.value.trim()

  if (nextEnglish) {
    englishInput.value = nextEnglish
  }

  if (nextChinese) {
    chineseInput.value = nextChinese
  }

}

function closeBookSuggestions(input, list) {
  list.classList.add('hidden')
  list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false')
  input.setAttribute('aria-expanded', 'false')
  input.removeAttribute('aria-activedescendant')
}

function renderBookSuggestions(inputId, listId, isEnglish) {
  const input = document.getElementById(inputId)
  const list = document.getElementById(listId)
  if (!input || !list) return

  const bookData = getBookMaps()
  const typed = input.value.trim()
  closeBookSuggestions(input, list)
  list.replaceChildren()

  const options = isEnglish ? bookData.englishBookSearchOptions : bookData.chineseBookSearchOptions
  const normalized = normalizeBookSuggestion(typed)
  const matches = typed
    ? options.filter(([, searchText]) => searchText.includes(normalized)).slice(0, 30).map(([option]) => option)
    : (isEnglish ? bookData.englishBookOptions : bookData.chineseBookOptions).slice(0, 20)

  if (!matches.length) return

  matches.forEach((option, index) => {
    const suggestion = document.createElement('button')
    suggestion.type = 'button'
    suggestion.id = `${listId}-${index}`
    suggestion.tabIndex = -1
    suggestion.setAttribute('role', 'option')
    suggestion.setAttribute('aria-selected', 'false')
    suggestion.className = 'block w-full border-b border-slate-100 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none'
    suggestion.textContent = option

    suggestion.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })

    suggestion.addEventListener('click', () => {
      const mapData = getBookMaps()
      if (isEnglish) {
        const english = getTranslatedEnglishBook(option) || option
        const chinese = mapData.englishToChineseMap[normalizeBookKey(english)] || getTranslatedChineseBook(option) || ''
        setBookPair(english, chinese)
      } else {
        const chinese = option
        const english = mapData.chineseToEnglishMap[normalizeBookKey(chinese)] || getTranslatedEnglishBook(option) || ''
        setBookPair(english, chinese)
      }

      input.value = isEnglish ? (getTranslatedEnglishBook(option) || option) : option
      window.serviceController.refreshDraftSaveStatus()
      closeBookSuggestions(input, list)
    })

    list.appendChild(suggestion)
  })

  list.classList.remove('hidden')
  input.setAttribute('aria-expanded', 'true')
}

function autofillBookCounterpart(inputId, isEnglish) {
  const input = document.getElementById(inputId)
  if (!input) return

  const value = input.value.trim()
  if (!value) return

  const mapData = getBookMaps()

  if (isEnglish) {
    const english = getTranslatedEnglishBook(value)
    if (!english) return
    const chinese = mapData.englishToChineseMap[normalizeBookKey(english)]
    if (chinese) {
      setBookPair(english, chinese)
    }
  } else {
    const chinese = getTranslatedChineseBook(value)
    if (!chinese) return
    const english = mapData.chineseToEnglishMap[normalizeBookKey(chinese)]
    if (english) {
      setBookPair(english, chinese)
    }
  }
}

document.addEventListener('click', (event) => {
  const englishInput = document.getElementById('englishBook')
  const englishSuggestions = document.getElementById('english-book-suggestions')
  const chineseInput = document.getElementById('chineseBook')
  const chineseSuggestions = document.getElementById('chinese-book-suggestions')

  if (englishInput && englishSuggestions && !englishInput.contains(event.target) && !englishSuggestions.contains(event.target)) {
    closeBookSuggestions(englishInput, englishSuggestions)
  }

  if (chineseInput && chineseSuggestions && !chineseInput.contains(event.target) && !chineseSuggestions.contains(event.target)) {
    closeBookSuggestions(chineseInput, chineseSuggestions)
  }
})
