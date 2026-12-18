;(() => {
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
    const i18n = window.I18n
    const rows = new WeakMap()
    let savedState
    let saving = false
    let saveAgain = false

    function message(key, error = false, params) {
      i18n.setText(status, key, params)
      status.classList.toggle('error', error)
    }

    function labelRow(row, number) {
      const special = row.dataset.type === 'special'
      i18n.setAttribute(row, 'aria-label', special ? 'schedule.specialEvent' : 'schedule.weeklyEvent', { number })
      i18n.setAttribute(row.querySelector('.schedule-delete'), 'aria-label', special ? 'schedule.deleteSpecialEvent' : 'schedule.deleteWeeklyEvent', { number })
    }

    function addEvent(event = {}, type = Object.hasOwn(event, 'date') ? 'special' : 'weekly') {
      const id = `schedule-event-${nextId++}`
      const row = document.createElement('div')
      row.className = 'schedule-row'
      row.setAttribute('role', 'group')
      row.dataset.type = type
      const list = type === 'weekly' ? weekly : special
      const controls = {}
      rows.set(row, { controls, saved: event.name ? { ...event } : null })
      const fields = document.createElement('div')
      fields.className = 'schedule-row-fields'

      function field(key, captionKey, element) {
        controls[key] = element
        const label = document.createElement('label')
        label.className = 'control-field'
        label.htmlFor = `${id}-${key}`
        const caption = document.createElement('span')
        caption.className = 'schedule-field-caption'
        i18n.setText(caption, captionKey)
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
      i18n.setAttribute(name, 'placeholder', 'schedule.eventName')
      name.value = typeof event.name === 'string' ? event.name : ''
      field('name', 'schedule.eventName', name)
      if (type === 'special') {
        const date = document.createElement('input')
        date.type = 'date'
        date.value = typeof event.date === 'string' ? event.date : ''
        field('date', 'schedule.date', date)
      } else {
        const day = document.createElement('select')
        const placeholder = document.createElement('option')
        placeholder.value = ''
        i18n.setText(placeholder, 'schedule.selectDay')
        day.appendChild(placeholder)
        for (let index = 0; index < 7; index++) {
          const option = document.createElement('option')
          option.value = String(index)
          i18n.setText(option, `days.${index}`)
          day.appendChild(option)
        }
        day.value = Number.isInteger(event.day) && event.day >= 0 && event.day <= 6 ? String(event.day) : ''
        field('day', 'schedule.day', day)
      }
      const time = document.createElement('input')
      time.type = 'time'
      time.value = typeof event.start === 'string' ? event.start : ''
      field('start', 'schedule.startTime', time)
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'schedule-delete'
      const icon = document.createElement('span')
      icon.setAttribute('aria-hidden', 'true')
      icon.textContent = '×'
      remove.appendChild(icon)
      remove.addEventListener('click', () => {
        row.remove()
        Array.from(list.children).forEach((item, index) => labelRow(item, index + 1))
        saveChanges()
        ;(type === 'special' ? addSpecial : add).focus()
      })
      fields.appendChild(remove)
      row.appendChild(fields)
      list.appendChild(row)
      labelRow(row, list.children.length)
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
      message('schedule.loadFailed', true, { error: error.message })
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
    async function saveChanges() {
      if (saving) {
        saveAgain = true
        return
      }
      saving = true
      const schedule = []
      const completed = []
      let incomplete = false
      events.querySelectorAll('.schedule-row').forEach(row => {
        const { controls, saved } = rows.get(row)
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
          if (saved) schedule.push(saved)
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
        if (state !== savedState) {
          const result = onSave(schedule, enabled.checked)
          const accepted = result && typeof result.then === 'function' ? await result : result
          if (accepted !== true) {
            retry.hidden = false
            message('schedule.saveFailed', true)
            return
          }
        }
        savedState = state
        for (const [row, entry] of completed) rows.get(row).saved = entry
        retry.hidden = true
        message(incomplete ? 'schedule.incomplete' : 'schedule.saved')
      } catch (error) {
        console.error('Unable to save schedule', error)
        retry.hidden = false
        message('schedule.saveFailed', true)
      } finally {
        saving = false
        if (saveAgain) {
          saveAgain = false
          void saveChanges()
        }
      }
    }
    editor.disabled = false
    message('')
  }
})()
