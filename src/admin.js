const $ = id => document.getElementById(id)

const moduleRegistry = window.adminTabModules || {}
const tabOrder = ['Service', 'Personalisation', 'Settings']

let navTabs = []
let tabPanels = []
const adminPanelTitle = document.getElementById('admin-panel-title')
const sidebar = document.getElementById('sidebar')
const sidebarToggle = document.getElementById('sidebar-toggle')
const sidebarToggleLabel = document.getElementById('sidebar-toggle-label')
const sidebarLogo = document.getElementById('sidebar-logo')
const navLabels = Array.from(document.querySelectorAll('.nav-label'))
const broadcastCard = document.getElementById('broadcast-card')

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

async function loadHymnLibrary() {
  const hymnLibrary = await loadJsonFile('data/hymns.json')
  window.hymnLibrary = hymnLibrary
  window.hymnLibraryByTitle = Object.fromEntries(
    Object.entries(hymnLibrary).map(([number, title]) => [String(title).toLowerCase(), number])
  )
  return hymnLibrary
}

async function loadBookData() {
  const bookMap = await loadJsonFile('data/books.json')
  window.bookMap = bookMap
  return bookMap
}

async function renderTabModules() {
  const target = document.getElementById('tab-content')
  if (!target) return

  target.innerHTML = ''

  for (const tabName of tabOrder) {
    const module = moduleRegistry[tabName]
    if (!module || !module.file) continue

    try {
      const response = await fetch(module.file)
      if (!response.ok) throw new Error(`Failed to load ${module.file}`)
      const html = await response.text()
      target.insertAdjacentHTML('beforeend', html)
    } catch (error) {
      console.error(error)
      target.insertAdjacentHTML('beforeend', `<section class="tab-panel hidden" data-tab-panel="${tabName}"><div class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Unable to load ${tabName} tab.</div></section>`)
    }
  }

  navTabs = Array.from(document.querySelectorAll('.nav-tab'))
  tabPanels = Array.from(document.querySelectorAll('.tab-panel'))
  if (navTabs.length) {
    navTabs.forEach((button) => {
      button.addEventListener('click', () => setActiveTab(button.dataset.tab))
    })
  }
}

function setSidebarCollapsed(isCollapsed) {
  if (!sidebar || !sidebarToggle) return

  sidebar.classList.toggle('w-20', isCollapsed)
  sidebar.classList.toggle('w-64', !isCollapsed)
  sidebar.classList.toggle('p-3', isCollapsed)
  sidebar.classList.toggle('p-6', !isCollapsed)

  if (sidebarLogo) {
    sidebarLogo.classList.toggle('hidden', isCollapsed)
  }

  navTabs.forEach((button) => {
    button.classList.toggle('justify-center', isCollapsed)
    button.classList.toggle('px-3', isCollapsed)
    button.classList.toggle('px-4', !isCollapsed)
    button.classList.toggle('w-full', !isCollapsed)
    button.classList.toggle('w-fit', isCollapsed)
  })

  navLabels.forEach((label) => {
    label.classList.toggle('hidden', isCollapsed)
  })

  if (sidebarToggleLabel) {
    sidebarToggleLabel.classList.toggle('hidden', isCollapsed)
    sidebarToggleLabel.textContent = isCollapsed ? '' : 'Collapse'
  }

  if (broadcastCard) {
    const textNodes = broadcastCard.querySelectorAll('div')
    textNodes.forEach((node, index) => {
      if (index === 0) return
      node.classList.toggle('hidden', isCollapsed)
    })
  }

  const chevron = sidebarToggle.querySelector('svg')
  if (chevron) {
    chevron.style.transform = isCollapsed ? 'rotate(180deg)' : 'rotate(0deg)'
  }

  sidebarToggle.style.position = 'fixed'
  sidebarToggle.style.zIndex = '50'
  sidebarToggle.style.bottom = '16px'
  sidebarToggle.style.left = `${sidebar.getBoundingClientRect().left + 16}px`
  sidebarToggle.style.width = isCollapsed ? '3.25rem' : `${Math.max(180, sidebar.offsetWidth - 32)}px`
  sidebarToggle.style.justifyContent = 'center'
  sidebarToggle.style.gap = isCollapsed ? '0' : '0.5rem'
  sidebarToggle.classList.toggle('justify-center', isCollapsed)
  sidebarToggle.classList.toggle('gap-2', !isCollapsed)
  sidebarToggle.classList.toggle('gap-0', isCollapsed)
  sidebarToggle.setAttribute('aria-label', isCollapsed ? 'Expand sidebar' : 'Collapse sidebar')
}

sidebarToggle?.addEventListener('click', () => {
  const collapsed = sidebar?.classList.contains('w-20')
  setSidebarCollapsed(!collapsed)
})

function setActiveTab(tabName) {
  navTabs.forEach((button) => {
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

  tabPanels.forEach((panel) => {
    const isVisible = panel.dataset.tabPanel === tabName
    panel.classList.toggle('hidden', !isVisible)
  })

  if (adminPanelTitle) {
    adminPanelTitle.textContent = tabName
  }
}

function bindServiceInputHandlers() {
  const ids = ['englishTitle','chineseTitle','englishBook','chineseBook','chapter','verse','serviceType','notes']

  ids.forEach(id => {
    const el = document.getElementById(id)
    if (!el) return

    el.oninput = () => {
      if (id === 'englishBook') {
        renderBookSuggestions('englishBook', 'english-book-suggestions', true)
        const english = getTranslatedEnglishBook(el.value)
        if (english && normalizeBookKey(el.value) === normalizeBookKey(english)) {
          autofillBookCounterpart('englishBook', true)
        }
      }

      if (id === 'chineseBook') {
        renderBookSuggestions('chineseBook', 'chinese-book-suggestions', false)
        const chinese = getTranslatedChineseBook(el.value)
        if (chinese && normalizeBookKey(el.value) === normalizeBookKey(chinese)) {
          autofillBookCounterpart('chineseBook', false)
        }
      }

      if (id === 'englishTitle') {
        const t = normalizeBookKey(el.value)
        const chineseTitleField = document.getElementById('chineseTitle')
        if (chineseTitleField && !chineseTitleField.value.trim()) {
          if (titleMap[t]) chineseTitleField.value = titleMap[t]
          else chineseTitleField.value = el.value
        }
      }

      updatePreview()
    }

    if (id === 'englishBook' || id === 'chineseBook') {
      el.addEventListener('focus', () => {
        renderBookSuggestions(id, `${id === 'englishBook' ? 'english' : 'chinese'}-book-suggestions`, id === 'englishBook')
      })
    }
  })

  document.querySelectorAll('[data-book-trigger]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()

      const inputId = button.dataset.bookTrigger
      const listId = inputId === 'englishBook' ? 'english-book-suggestions' : 'chinese-book-suggestions'
      const input = document.getElementById(inputId)
      const list = document.getElementById(listId)

      if (input) {
        input.focus()
      }

      if (list) {
        renderBookSuggestions(inputId, listId, inputId === 'englishBook')
        list.classList.remove('hidden')
      }
    })
  })
}

Promise.all([loadHymnLibrary(), loadBookData()]).then(() => {
  renderTabModules().then(() => {
    bindServiceInputHandlers()
    setSidebarCollapsed(false)
    setActiveTab('Service')
    if (typeof window.initHymnPanel === 'function') {
      window.initHymnPanel()
    }
  })
})

function gather() {
  return {
    englishTitle: document.getElementById('englishTitle')?.value || '',
    chineseTitle: document.getElementById('chineseTitle')?.value || '',
    english: $('englishBook').value || '',
    chinese: $('chineseBook').value || '',
    chapter: $('chapter').value || '',
    verse: $('verse').value || '',
    service: $('serviceType').value || '',
    notes: $('notes').value || ''
  }
}

function updatePreview() {
  const d = gather()
  $('preview-chinese').textContent = d.chinese || 'Chinese Book'
  $('preview-english').textContent = d.english || 'English Book'
  $('preview-chapter').textContent = d.chapter || 'Chapter'
  $('preview-verse').textContent = d.verse || 'Verse'
  document.getElementById('preview-title-en').textContent = d.englishTitle || 'English'
  document.getElementById('preview-title-zh').textContent = d.chineseTitle || 'Chinese'
}

let bookMap = window.bookMap || {}

function rebuildBookMaps() {
  bookMap = window.bookMap || {}
  const englishBookOptions = Object.keys(bookMap).map((key) => capitalizeWords(key))
  const chineseBookOptions = [...new Set(Object.values(bookMap))]
  const englishToChineseMap = Object.fromEntries(
    Object.entries(bookMap).map(([english, chinese]) => [normalizeBookKey(english), chinese])
  )
  const chineseToEnglishMap = Object.fromEntries(
    Object.entries(bookMap).map(([english, chinese]) => [normalizeBookKey(chinese), capitalizeWords(english)])
  )

  return { englishBookOptions, chineseBookOptions, englishToChineseMap, chineseToEnglishMap }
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

  const direct = Object.keys(bookMap).find((key) => normalizeBookKey(key) === normalized)
  if (direct) return capitalizeWords(direct)

  const partial = Object.keys(bookMap).find((key) => normalizeBookKey(key).includes(normalized) || normalized.includes(normalizeBookKey(key)))
  return partial ? capitalizeWords(partial) : null
}

function getTranslatedChineseBook(inputValue) {
  const normalized = normalizeBookKey(inputValue)
  if (!normalized) return null

  const direct = Object.keys(bookMap).find((key) => normalizeBookKey(bookMap[key]) === normalized)
  if (direct) return bookMap[direct]

  const partial = Object.keys(bookMap).find((key) => normalizeBookKey(bookMap[key]).includes(normalized) || normalized.includes(normalizeBookKey(bookMap[key])))
  return partial ? bookMap[partial] : null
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

  updatePreview()
}

function renderBookSuggestions(inputId, listId, isEnglish) {
  const input = document.getElementById(inputId)
  const list = document.getElementById(listId)
  if (!input || !list) return

  const bookData = rebuildBookMaps()
  const typed = input.value.trim()
  list.innerHTML = ''

  const options = isEnglish ? bookData.englishBookOptions : bookData.chineseBookOptions
  const normalized = normalizeBookSuggestion(typed)
  const matches = typed
    ? options.filter((option) => normalizeBookSuggestion(option).includes(normalized)).slice(0, 30)
    : options.slice(0, 20)

  if (!matches.length) {
    list.classList.add('hidden')
    return
  }

  matches.forEach((option) => {
    const suggestion = document.createElement('button')
    suggestion.type = 'button'
    suggestion.className = 'block w-full border-b border-slate-100 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none'
    suggestion.textContent = option

    suggestion.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })

    suggestion.addEventListener('click', () => {
      const mapData = rebuildBookMaps()
      if (isEnglish) {
        const english = getTranslatedEnglishBook(option) || option
        const chinese = mapData.englishToChineseMap[normalizeBookKey(english)] || getTranslatedChineseBook(option) || bookMap[normalizeBookKey(english)] || ''
        setBookPair(english, chinese)
      } else {
        const chinese = option
        const english = mapData.chineseToEnglishMap[normalizeBookKey(chinese)] || getTranslatedEnglishBook(option) || ''
        setBookPair(english, chinese)
      }

      input.value = isEnglish ? (getTranslatedEnglishBook(option) || option) : option
      list.classList.add('hidden')
      updatePreview()
    })

    list.appendChild(suggestion)
  })

  list.classList.remove('hidden')
}

function autofillBookCounterpart(inputId, isEnglish) {
  const input = document.getElementById(inputId)
  if (!input) return

  const value = input.value.trim()
  if (!value) return

  const mapData = rebuildBookMaps()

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

// small title map
const titleMap = {
  'english': '中文',
  'chinese': '中文',
  'bible verse': '經文'
}

document.addEventListener('click', (event) => {
  const englishInput = document.getElementById('englishBook')
  const englishSuggestions = document.getElementById('english-book-suggestions')
  const chineseInput = document.getElementById('chineseBook')
  const chineseSuggestions = document.getElementById('chinese-book-suggestions')

  if (englishInput && englishSuggestions && !englishInput.contains(event.target) && !englishSuggestions.contains(event.target)) {
    englishSuggestions.classList.add('hidden')
  }

  if (chineseInput && chineseSuggestions && !chineseInput.contains(event.target) && !chineseSuggestions.contains(event.target)) {
    chineseSuggestions.classList.add('hidden')
  }
})



$('send').addEventListener('click', () => {
  const data = gather()
  window.electronAPI.sendVerse(data)
})

$('clear').addEventListener('click', () => {
  window.electronAPI.sendVerse({ english:'', chinese:'', chapter:'', service:'', notes:'' })
})

updatePreview()
