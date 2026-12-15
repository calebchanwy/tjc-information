;(() => {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  let nextId = 0

  window.initScheduleEditor = function ({ getSchedule, getEnabled, onSave }) {
    const editor = document.getElementById('schedule-editor')
    const events = document.getElementById('schedule-events')
    const weekly = document.getElementById('schedule-weekly')
    const special = document.getElementById('schedule-special')
    const enabled = document.getElementById('schedule-enabled')
    const add = document.getElementById('schedule-add')
    const addSpecial = document.getElementById('schedule-add-special')
    const retry = document.getElementById('schedule-retry')
    const status = document.getElementById('schedule-status')
    if (!editor || !events || !weekly || !special || !enabled || !add || !addSpecial || !retry || !status) {
      throw new Error('Schedule editor is missing required controls.')
    }
    const savedRows = new WeakMap()
    let savedState

    function message(text, error = false) {
      status.textContent = text
      status.classList.toggle('error', error)
    }

    function renumber() {
      const counts = { weekly: 0, special: 0 }
      events.querySelectorAll('.schedule-row').forEach(row => {
        const label = `${row.dataset.type === 'special' ? 'Special' : 'Weekly'} event ${++counts[row.dataset.type]}`
        row.setAttribute('aria-label', label)
        row.querySelector('.schedule-delete').setAttribute('aria-label', `Delete ${label.toLowerCase()}`)
      })
    }

    function addEvent(event = {}, type = Object.hasOwn(event, 'date') ? 'special' : 'weekly') {
      const id = `schedule-event-${nextId++}`
      const row = document.createElement('div')
      row.className = 'schedule-row'
      row.setAttribute('role', 'group')
      row.dataset.type = type
      if (event.name) savedRows.set(row, { ...event })
      const fields = document.createElement('div')
      fields.className = 'schedule-row-fields'

      function field(key, labelText, element) {
        const label = document.createElement('label')
        label.className = 'control-field'
        label.htmlFor = `${id}-${key}`
        const caption = document.createElement('span')
        caption.className = 'schedule-field-caption'
        caption.textContent = labelText
        label.appendChild(caption)
        element.id = label.htmlFor
        element.dataset.field = key
        element.required = true
        element.addEventListener('input', saveChanges)
        element.addEventListener('change', saveChanges)
        label.appendChild(element)
        fields.appendChild(label)
        return element
      }

      const name = document.createElement('input')
      name.type = 'text'
      name.maxLength = 100
      name.placeholder = 'Event name'
      name.value = typeof event.name === 'string' ? event.name : ''
      field('name', 'Event name', name)
      if (type === 'special') {
        const date = document.createElement('input')
        date.type = 'date'
        date.value = typeof event.date === 'string' ? event.date : ''
        field('date', 'Date', date)
      } else {
        const day = document.createElement('select')
        const placeholder = document.createElement('option')
        placeholder.value = ''
        placeholder.textContent = 'Select a day'
        day.appendChild(placeholder)
        days.forEach((dayName, index) => {
          const option = document.createElement('option')
          option.value = String(index)
          option.textContent = dayName
          day.appendChild(option)
        })
        day.value = Number.isInteger(event.day) && event.day >= 0 && event.day <= 6 ? String(event.day) : ''
        field('day', 'Day', day)
      }
      const time = document.createElement('input')
      time.type = 'time'
      time.value = typeof event.start === 'string' ? event.start : ''
      field('start', 'Start time', time)
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'schedule-delete'
      const icon = document.createElement('span')
      icon.setAttribute('aria-hidden', 'true')
      icon.textContent = '×'
      remove.appendChild(icon)
      remove.addEventListener('click', () => {
        row.remove()
        renumber()
        saveChanges()
        ;(type === 'special' ? addSpecial : add).focus()
      })
      fields.appendChild(remove)
      row.appendChild(fields)
      ;(type === 'weekly' ? weekly : special).appendChild(row)
      renumber()
      return name
    }

    editor.disabled = true
    weekly.replaceChildren()
    special.replaceChildren()
    add.onclick = null
    addSpecial.onclick = null
    retry.onclick = null
    enabled.onchange = null
    try {
      if (typeof getSchedule !== 'function' || typeof getEnabled !== 'function' || typeof onSave !== 'function') throw new Error('Schedule editor callbacks are unavailable.')
      const schedule = getSchedule()
      if (!Array.isArray(schedule)) throw new Error('The schedule could not be loaded.')
      const enabledValue = getEnabled()
      if (typeof enabledValue !== 'boolean') throw new Error('The schedule enabled state could not be loaded.')
      enabled.checked = enabledValue
      schedule.forEach(event => addEvent(event || {}))
      savedState = JSON.stringify({ schedule, enabled: enabledValue })
    } catch (error) {
      message(`Unable to load schedule: ${error.message}`, true)
      return
    }

    enabled.onchange = saveChanges
    add.onclick = () => {
      addEvent().focus()
      saveChanges()
    }
    addSpecial.onclick = () => {
      addEvent({}, 'special').focus()
      saveChanges()
    }
    retry.onclick = saveChanges
    function saveChanges() {
      const schedule = []
      const completed = []
      let incomplete = false
      events.querySelectorAll('.schedule-row').forEach(row => {
        const controls = Object.fromEntries(Array.from(row.querySelectorAll('[data-field]')).map(element => [element.dataset.field, element]))
        const name = controls.name.value.trim()
        const start = controls.start.value
        const validTime = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
        const validDate = value => {
          const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
          if (!match) return false
          const year = Number(match[1])
          const month = Number(match[2])
          const day = Number(match[3])
          const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
          const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
          return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= lengths[month - 1]
        }
        if (!name || controls.name.value.length > 100 ||
            (controls.day && !/^[0-6]$/.test(controls.day.value)) ||
            (controls.date && !validDate(controls.date.value)) || !validTime(start)) {
          incomplete = true
          const previous = savedRows.get(row)
          if (previous) schedule.push(previous)
          return
        }
        const entry = controls.date
          ? { name, date: controls.date.value, start }
          : { name, day: Number(controls.day.value), start }
        schedule.push(entry)
        completed.push([row, entry])
      })
      const state = JSON.stringify({ schedule, enabled: enabled.checked })
      try {
        if (state !== savedState && onSave(schedule, enabled.checked) !== true) {
          retry.hidden = false
          message('Unable to save schedule. Your changes are still available to retry.', true)
          return
        }
        savedState = state
        completed.forEach(([row, entry]) => savedRows.set(row, entry))
        retry.hidden = true
        message(incomplete
          ? 'Complete each event to save it. Incomplete edits keep the last saved event.'
          : 'Schedule saved automatically.')
      } catch (error) {
        console.error('Unable to save schedule', error)
        retry.hidden = false
        message('Unable to save schedule. Your changes are still available to retry.', true)
      }
    }
    editor.disabled = false
    message('')
  }
})()
