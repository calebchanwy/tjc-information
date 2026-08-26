window.adminTabModules = window.adminTabModules || {}

window.adminTabModules.Service = {
  file: 'tabs/service.html'
}

window.initHymnPanel = function () {
  const hymnLibrary = window.hymnLibrary || {}
  const hymnEntries = Object.entries(hymnLibrary).sort(([a], [b]) => {
    const numA = parseInt(String(a).replace(/[^0-9]/g, ''), 10) || 0
    const numB = parseInt(String(b).replace(/[^0-9]/g, ''), 10) || 0
    return numA - numB || String(a).localeCompare(String(b))
  })

  const hymnSearch = document.getElementById('hymn-search')
  const hymnSuggestions = document.getElementById('hymn-suggestions')
  const selectedHymnsList = document.getElementById('selected-hymns')
  const hymnEmptyState = document.getElementById('hymn-empty-state')

  if (!hymnSearch || !hymnSuggestions || !selectedHymnsList || !hymnEmptyState) return

  let selectedHymns = []
  let draggedIndex = null

  function renderSelectedHymns() {
    selectedHymnsList.innerHTML = ''

    if (!selectedHymns.length) {
      hymnEmptyState.style.display = 'block'
      return
    }

    hymnEmptyState.style.display = 'none'

    selectedHymns.forEach(([number, title], index) => {
      const item = document.createElement('div')
      item.className = 'relative flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm'
      item.draggable = true
      item.dataset.index = String(index)

      const insertionIndicator = document.createElement('div')
      insertionIndicator.className = 'pointer-events-none absolute inset-x-0 top-0 h-0.5 rounded-full bg-[#2b3b76] opacity-0 transition-opacity'
      item.appendChild(insertionIndicator)

      const dragHandle = document.createElement('span')
      dragHandle.textContent = '⋮⋮'
      dragHandle.className = 'cursor-grab select-none text-slate-400 text-lg leading-none'

      const content = document.createElement('div')
      content.className = 'flex flex-1 items-center justify-between gap-3'

      const label = document.createElement('div')
      label.className = 'flex items-center gap-2 min-w-0'

      const numberBadge = document.createElement('span')
      numberBadge.className = 'font-semibold text-slate-800'
      numberBadge.textContent = number

      const titleText = document.createElement('span')
      titleText.className = 'text-slate-600 truncate'
      titleText.textContent = title

      label.appendChild(numberBadge)
      label.appendChild(titleText)

      const removeButton = document.createElement('button')
      removeButton.type = 'button'
      removeButton.className = 'flex h-8 w-8 items-center justify-center rounded-md text-red-600 bg-red-50 hover:bg-red-100 transition text-lg leading-none'
      removeButton.setAttribute('aria-label', `Remove hymn ${number}`)
      removeButton.innerHTML = '✕'
      removeButton.addEventListener('click', () => {
        selectedHymns.splice(index, 1)
        renderSelectedHymns()
      })

      content.appendChild(label)
      content.appendChild(removeButton)
      item.appendChild(dragHandle)
      item.appendChild(content)

      item.addEventListener('dragstart', (event) => {
        draggedIndex = index
        item.classList.add('opacity-60')
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move'
        }
      })

      item.addEventListener('dragend', () => {
        draggedIndex = null
        item.classList.remove('opacity-60')
      })

      item.addEventListener('dragover', (event) => {
        event.preventDefault()
        item.classList.add('border-[#2b3b76]', 'bg-[#eef2ff]')
        insertionIndicator.classList.remove('opacity-0')
        insertionIndicator.classList.add('opacity-100')
        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = 'move'
        }
      })

      item.addEventListener('dragleave', () => {
        item.classList.remove('border-[#2b3b76]', 'bg-[#eef2ff]')
        insertionIndicator.classList.remove('opacity-100')
        insertionIndicator.classList.add('opacity-0')
      })

      item.addEventListener('drop', (event) => {
        event.preventDefault()
        item.classList.remove('border-[#2b3b76]', 'bg-[#eef2ff]')
        insertionIndicator.classList.remove('opacity-100')
        insertionIndicator.classList.add('opacity-0')
        if (draggedIndex === null || draggedIndex === index) return

        const [moved] = selectedHymns.splice(draggedIndex, 1)
        selectedHymns.splice(index, 0, moved)
        draggedIndex = null
        renderSelectedHymns()
      })

      selectedHymnsList.appendChild(item)
    })
  }

  function renderSuggestions(rawValue) {
    const value = (rawValue || '').trim().toLowerCase()
    hymnSuggestions.innerHTML = ''

    if (!value) {
      hymnSuggestions.classList.add('hidden')
      return
    }

    const matches = hymnEntries.filter(([number, title]) => {
      const labels = [
        `${number} - ${title}`,
        `${number}`,
        title
      ]

      return labels.some((label) => label.toLowerCase().includes(value))
    }).slice(0, 80)

    if (!matches.length) {
      hymnSuggestions.classList.add('hidden')
      return
    }

    matches.forEach(([number, title]) => {
      const suggestion = document.createElement('button')
      suggestion.type = 'button'
      suggestion.className = 'block w-full border-b border-slate-100 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none'
      suggestion.textContent = `${number} - ${title}`
      suggestion.addEventListener('click', () => {
        const key = String(number)
        const alreadyExists = selectedHymns.some(([existingNumber]) => existingNumber === key)
        if (!alreadyExists) {
          selectedHymns.push([key, title])
          renderSelectedHymns()
        }
        hymnSearch.value = ''
        hymnSuggestions.classList.add('hidden')
      })
      hymnSuggestions.appendChild(suggestion)
    })

    hymnSuggestions.classList.remove('hidden')
  }

  function matchHymn(rawValue) {
    const value = (rawValue || '').trim()
    if (!value) return null

    const normalized = value.toLowerCase()

    const exactMatch = hymnEntries.find(([number, title]) => {
      const labels = [
        `${number} - ${title}`,
        `${number}`,
        title
      ]

      return labels.some((label) => label.toLowerCase() === normalized)
    })

    if (exactMatch) {
      return exactMatch
    }

    const explicitNumberMatch = hymnEntries.find(([number]) => number === value)
    if (explicitNumberMatch) {
      return explicitNumberMatch
    }

    const exactTitleMatch = hymnEntries.find(([, title]) => title.toLowerCase() === normalized)
    if (exactTitleMatch) {
      return exactTitleMatch
    }

    return null
  }

  function addSelectedHymn() {
    const match = matchHymn(hymnSearch.value)
    if (!match) return false

    const key = match[0]
    const alreadyExists = selectedHymns.some(([number]) => number === key)
    if (!alreadyExists) {
      selectedHymns.push(match)
      renderSelectedHymns()
    }

    hymnSearch.value = ''
    return true
  }

  hymnSearch.addEventListener('input', (event) => {
    renderSuggestions(event.target.value)
  })

  hymnSearch.addEventListener('focus', () => {
    renderSuggestions(hymnSearch.value)
  })

  hymnSearch.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      const added = addSelectedHymn()
      if (added) {
        hymnSuggestions.classList.add('hidden')
      }
    }
  })

  document.addEventListener('click', (event) => {
    if (!event.target || !hymnSearch.contains(event.target) && !hymnSuggestions.contains(event.target)) {
      hymnSuggestions.classList.add('hidden')
    }
  })

  renderSelectedHymns()
}
