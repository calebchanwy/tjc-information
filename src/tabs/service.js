window.adminTabModules = window.adminTabModules || {}
window.adminTabModules.Service = { file: 'tabs/service.html' }

window.initHymnPanel = function () {
  const i18n = window.I18n
  const search = document.getElementById('hymn-search')
  const suggestions = document.getElementById('hymn-suggestions')
  const list = document.getElementById('selected-hymns')
  const hymnLabel = (titles, language) => [titles.en, window.Presentation.chineseText(titles, language)].filter(Boolean).join(' · ')
  const searchableEntries = Object.entries(window.hymnLibrary || {}).map(([number, titles]) => {
    const entry = [number, titles]
    const label = {
      zh: `${number} - ${hymnLabel(titles, 'zh-Hant')}`,
      zhHans: `${number} - ${hymnLabel(titles, 'zh-Hans')}`
    }
    return {
      entry,
      label,
      searchText: `${label.zh}\n${label.zhHans}`.toLowerCase(),
      exactLabels: [number, titles.en, titles.zh, titles.zhHans, label.zh, label.zhHans].filter(Boolean).map(value => value.toLowerCase()),
      sortNumber: parseInt(number.replace(/[^0-9]/g, ''), 10) || 0
    }
  }).sort((a, b) => a.sortNumber - b.sortNumber || a.entry[0].localeCompare(b.entry[0]))
  const exactEntries = new Map()
  for (const entry of searchableEntries) {
    for (const label of entry.exactLabels) {
      if (!exactEntries.has(label)) exactEntries.set(label, entry)
    }
  }
  let selected = []
  const current = document.getElementById('selectedHymn')
  let draggedIndex = null
  let activeSuggestion = -1
  function icon(paths) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '2')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('aria-hidden', 'true')
    for (const d of paths) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('d', d)
      svg.appendChild(path)
    }
    return svg
  }
  function renderPlan() {
    list.replaceChildren()
    selected.forEach(([number, libraryTitles], index) => {
      const title = libraryTitles ? hymnLabel(libraryTitles) : i18n.t('hymns.customNumber')
      const item = document.createElement('div')
      item.className = 'hymn-plan-item rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm'
      item.draggable = true
      const label = document.createElement('button')
      label.type = 'button'
      label.className = 'hymn-plan-choice'
      const caption = document.createElement('span')
      caption.textContent = `${number} — ${title}`
      const isSelected = current.value === number
      const selectTarget = document.createElement('span')
      selectTarget.className = 'hymn-select-target'
      selectTarget.title = i18n.t(isSelected ? 'hymns.clearSelection' : 'hymns.select')
      const selection = icon(isSelected
        ? ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20', 'M7 12l3 3 7-7']
        : ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20'])
      selection.setAttribute('class', 'hymn-highlight-state')
      selectTarget.appendChild(selection)
      label.append(caption, selectTarget)
      label.setAttribute('aria-label', i18n.t('hymns.selectNamed', { number, title }))
      label.setAttribute('aria-pressed', String(isSelected))
      label.addEventListener('click', () => {
        current.value = current.value === number ? '' : number
        commitPlan()
        list.children[index].querySelector('.hymn-plan-choice').focus()
      })
      item.appendChild(label)
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'hymn-remove'
      remove.textContent = '×'
      remove.title = i18n.t('hymns.remove', { number })
      remove.setAttribute('aria-label', remove.title)
      remove.addEventListener('click', () => {
        selected.splice(index, 1)
        if (current.value === number) current.value = selected[Math.min(index, selected.length - 1)]?.[0] || ''
        commitPlan()
      })
      label.addEventListener('keydown', event => {
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault()
          remove.click()
          const next = list.children[Math.min(index, list.children.length - 1)]
          if (next) next.querySelector('.hymn-plan-choice').focus()
          else search.focus()
        }
      })
      const actions = document.createElement('div')
      actions.className = 'hymn-reorder-actions'
      actions.setAttribute('role', 'group')
      actions.setAttribute('aria-label', i18n.t('hymns.reorder', { number }))
      for (const [direction, phrase, titlePhrase] of [[-1, 'hymns.moveEarlier', 'hymns.moveEarlierTitle'], [1, 'hymns.moveLater', 'hymns.moveLaterTitle']]) {
        const move = document.createElement('button')
        move.type = 'button'
        move.appendChild(icon([
          'M3 6h8M3 12h8M3 18h8',
          direction === -1 ? 'M18 20V4m-4 4 4-4 4 4' : 'M18 4v16m-4-4 4 4 4-4'
        ]))
        move.title = i18n.t(titlePhrase)
        move.className = 'hymn-reorder-button'
        move.dataset.direction = String(direction)
        move.setAttribute('aria-label', i18n.t(phrase, { number }))
        move.disabled = index + direction < 0 || index + direction >= selected.length
        move.addEventListener('click', () => {
          const [entry] = selected.splice(index, 1)
          selected.splice(index + direction, 0, entry)
          commitPlan()
          list.children[index + direction].querySelector(`[data-direction="${direction}"]`).focus()
        })
        actions.appendChild(move)
      }
      item.append(actions, remove)
      item.addEventListener('dragstart', event => {
        draggedIndex = index
        document.body.classList.add('hymn-dragging')
        item.classList.add('opacity-60')
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', String(index))
        }
      })
      item.addEventListener('dragend', () => {
        document.body.classList.remove('hymn-dragging')
        draggedIndex = null
        renderPlan()
      })
      item.addEventListener('dragover', event => {
        if (draggedIndex === null) return
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
        item.classList.add('hymn-drop-target')
      })
      item.addEventListener('dragleave', () => item.classList.remove('hymn-drop-target'))
      item.addEventListener('drop', event => {
        event.preventDefault()
        document.body.classList.remove('hymn-dragging')
        if (draggedIndex === null || draggedIndex === index) return
        const [moved] = selected.splice(draggedIndex, 1)
        selected.splice(index, 0, moved)
        draggedIndex = null
        commitPlan()
      })
      list.appendChild(item)
    })
  }
  function commitPlan() {
    if (current.value && !selected.some(([number]) => number === current.value)) current.value = selected[0]?.[0] || ''
    document.getElementById('hymnNumbers').value = selected.map(([number]) => number).join(', ')
    renderPlan()
    window.serviceController.updateHymnPlan()
  }
  function add(entry) {
    addEntries([entry])
  }
  function addEntries(entries) {
    if (!selected.length) current.value = entries[0][0]
    const numbers = new Set(selected.map(([number]) => number))
    for (const entry of entries) {
      if (!numbers.has(entry[0])) {
        selected.push(entry)
        numbers.add(entry[0])
      }
    }
    search.value = ''
    closeSuggestions()
    commitPlan()
  }
  function closeSuggestions() {
    suggestions.classList.add('hidden')
    suggestions.children[activeSuggestion]?.setAttribute('aria-selected', 'false')
    activeSuggestion = -1
    search.setAttribute('aria-expanded', 'false')
    search.removeAttribute('aria-activedescendant')
  }
  function renderSuggestions() {
    const value = search.value.trim().toLowerCase()
    closeSuggestions()
    suggestions.replaceChildren()
    const matches = []
    if (value) {
      for (const entry of searchableEntries) {
        if (entry.searchText.includes(value)) matches.push(entry)
        if (matches.length === 80) break
      }
    }
    if (!matches.length) return
    suggestions.classList.remove('hidden')
    search.setAttribute('aria-expanded', 'true')
    matches.forEach((entry, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.id = `hymn-suggestion-${index}`
      button.tabIndex = -1
      button.setAttribute('role', 'option')
      button.setAttribute('aria-selected', 'false')
      button.className = 'block w-full border-b border-slate-100 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100'
      button.textContent = window.Presentation.chineseText(entry.label)
      button.addEventListener('mousedown', event => event.preventDefault())
      button.addEventListener('click', () => add(entry.entry))
      suggestions.appendChild(button)
    })
  }
  search.addEventListener('input', renderSuggestions)
  search.addEventListener('focus', renderSuggestions)
  search.addEventListener('blur', closeSuggestions)
  search.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (suggestions.classList.contains('hidden')) renderSuggestions()
      const count = suggestions.children.length
      if (!count) return
      event.preventDefault()
      const down = event.key === 'ArrowDown'
      suggestions.children[activeSuggestion]?.setAttribute('aria-selected', 'false')
      activeSuggestion = activeSuggestion === -1 ? (down ? 0 : count - 1)
        : (activeSuggestion + (down ? 1 : count - 1)) % count
      const option = suggestions.children[activeSuggestion]
      option.setAttribute('aria-selected', 'true')
      search.setAttribute('aria-activedescendant', option.id)
      option.scrollIntoView({ block: 'nearest' })
      return
    }
    if (event.key === 'Escape' && !suggestions.classList.contains('hidden')) {
      event.preventDefault()
      closeSuggestions()
      return
    }
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (event.repeat) return
    if (activeSuggestion !== -1) {
      suggestions.children[activeSuggestion].click()
      return
    }
    const values = window.Presentation.hymnNumbers(search.value).map(value => value.toLowerCase())
    const matches = values.map(value => exactEntries.get(value))
    if (matches.length && matches.every(Boolean)) addEntries(matches.map(match => match.entry))
    else {
      const error = document.getElementById('slide-status-error')
      i18n.setText(error, 'hymns.noExactMatch')
      error.hidden = false
    }
  })
  window.hymnPlanController = {
    setPlan(numbers, selectedHymn) {
      selected = window.Presentation.hymnNumbers(numbers)
        .map(number => [number, window.hymnLibrary[number] || null])
      current.value = selectedHymn === '' || selected.some(([number]) => number === selectedHymn) ? selectedHymn : selected[0]?.[0] || ''
      draggedIndex = null
      search.value = ''
      closeSuggestions()
      renderPlan()
    }
  }
  document.addEventListener('language-change', () => {
    renderPlan()
    if (!suggestions.classList.contains('hidden')) renderSuggestions()
  })
  renderPlan()
}
