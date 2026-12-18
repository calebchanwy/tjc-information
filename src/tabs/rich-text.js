;(function () {
  const { Quill, I18n: i18n, Presentation: { textSizes, textLimit, textAttributes, prayerRuns } } = window
  const icons = Quill.import('ui/icons')
  const size = Quill.import('attributors/style/size')
  size.whitelist = textSizes
  Quill.register(size, true)
  // Explicit left alignment must override centred slide layouts.
  Quill.import('formats/align').whitelist = ['left', 'center', 'right']
  const Delta = Quill.import('delta')
  const Inline = Quill.import('blots/inline')
  class PrayerEmphasis extends Inline {
    static blotName = 'prayerEmphasis'
    static className = 'prayer-emphasis'
    static formats() { return true }
  }
  // Keep explicit text colours and other user formatting inside the automatic emphasis.
  Inline.order.push(PrayerEmphasis.blotName)
  Quill.register(PrayerEmphasis)

  function prayerContents(ops) {
    const styled = new Delta()
    for (const { insert, attributes, emphasis } of prayerRuns(ops)) {
      const formats = textAttributes(attributes)
      if (emphasis) formats.prayerEmphasis = true
      styled.insert(insert, formats)
    }
    return styled
  }
  function userContents(delta) {
    const clean = new Delta()
    for (const { insert, attributes } of delta.ops) {
      if (typeof insert === 'string') clean.insert(insert, textAttributes(attributes))
    }
    return clean
  }
  class SlideClipboard extends Quill.import('modules/clipboard') {
    convert(input, formats) {
      return userContents(super.convert(input, formats))
    }
  }
  Quill.register('modules/clipboard', SlideClipboard, true)

  function toolbar(parent, editor) {
    const bar = document.createElement('div')
    bar.className = 'format-bar'
    bar.setAttribute('role', 'group')
    bar.setAttribute('aria-labelledby', editor.root.getAttribute('aria-labelledby'))
    parent.prepend(bar)
    const toggles = []
    let selection
    function applyFormat(action) {
      if (!editor.hasFocus()) editor.setSelection(selection, 'silent')
      editor.history.cutoff()
      action()
      editor.history.cutoff()
      refresh()
    }
    function group() {
      const section = document.createElement('div')
      bar.appendChild(section)
      return section
    }
    function control(section, tag, phrase) {
      const node = document.createElement(tag)
      i18n.setAttribute(node, 'title', phrase)
      i18n.setAttribute(node, 'aria-label', phrase)
      section.appendChild(node)
      return node
    }
    function button(section, name, phrase, action, value) {
      const node = control(section, 'button', phrase)
      node.type = 'button'
      node.dataset.format = name
      if (value) node.value = value
      if (name === 'undo' || name === 'redo') node.innerHTML = '<svg viewBox="0 0 18 18"><path class="ql-stroke" d="M3 3v5h5 M3 8c4-7 12-4 12 2a5 5 0 0 1-5 5H7"/></svg>'
      else node.innerHTML = value ? icons[name][value === 'left' ? '' : value] : icons[name]
      node.addEventListener('mousedown', event => event.preventDefault())
      node.addEventListener('click', () => applyFormat(action))
      return node
    }
    function toggle(section, name, phrase, value) {
      const active = formats => formats[name] === (value || true)
      const node = button(section, name, phrase, () => {
        editor.format(name, active(editor.getFormat()) ? false : value || true, 'user')
      }, value)
      toggles.push({ node, active })
    }
    function select(name, phrase) {
      const node = control(styles, 'select', phrase)
      node.dataset.format = name
      node.addEventListener('change', () => {
        const value = name === 'header' ? Number(node.value) : node.value
        applyFormat(() => editor.format(name, value || false, 'user'))
      })
      return node
    }
    const styles = group()
    const header = select('header', 'format.paragraph')
    for (const level of [0, 1, 2, 3]) {
      const option = new Option('', level)
      i18n.setText(option, level ? 'format.heading' : 'format.normal', { level })
      header.add(option)
    }
    const scale = select('size', 'format.size')
    for (const value of [...textSizes, '100%'].sort((a, b) => parseInt(a) - parseInt(b))) {
      scale.add(new Option(value, value === '100%' ? '' : value))
    }
    const inline = group()
    toggle(inline, 'bold', 'appearance.bold')
    toggle(inline, 'italic', 'appearance.italic')
    toggle(inline, 'underline', 'appearance.underline')
    toggle(inline, 'strike', 'format.strike')
    const colours = group()
    for (const [name, phrase, colour] of [['color', 'format.color', '#b91c1c'], ['background', 'format.background', '#fff29a']]) {
      const apply = () => editor.format(name, picker.value, 'user')
      const paint = button(colours, name, phrase, apply)
      const picker = control(colours, 'input', phrase)
      picker.type = 'color'
      picker.value = colour
      picker.addEventListener('change', () => paint.click())
    }
    const alignment = group()
    toggle(alignment, 'align', 'appearance.left', 'left')
    toggle(alignment, 'align', 'appearance.centre', 'center')
    toggle(alignment, 'align', 'appearance.right', 'right')
    const lists = group()
    toggle(lists, 'list', 'format.bullet', 'bullet')
    toggle(lists, 'list', 'format.ordered', 'ordered')
    button(lists, 'indent', 'format.outdent', () => editor.format('indent', '-1', 'user'), '-1')
    button(lists, 'indent', 'format.indent', () => editor.format('indent', '+1', 'user'), '+1')
    const actions = group()
    button(actions, 'clean', 'format.clear', () => {
      const { index, length } = editor.getSelection()
      if (length) editor.removeFormat(index, length, 'user')
      else {
        for (const name of Object.keys(editor.getFormat())) editor.format(name, false, 'user')
      }
    })
    const undo = button(actions, 'undo', 'format.undo', () => editor.history.undo())
    const redo = button(actions, 'redo', 'format.redo', () => editor.history.redo())
    function refresh() {
      const formats = selection ? editor.getFormat(selection) : {}
      for (const { node, active } of toggles) node.setAttribute('aria-pressed', active(formats))
      header.value = formats.header || 0
      scale.value = formats.size || ''
      undo.disabled = !editor.history.stack.undo.length
      redo.disabled = !editor.history.stack.redo.length
    }
    editor.on('editor-change', (event, range) => {
      if (event === 'selection-change' && range) selection = range
      refresh()
    })
    return function reset() {
      selection = { index: 0, length: 0 }
      refresh()
    }
  }

  window.createSlideEditor = function (container, key, onChange) {
    const field = document.createElement('div')
    field.className = 'rich-field'
    field.dataset.field = key
    const caption = document.createElement('span')
    caption.id = `${key}-caption`
    i18n.setText(caption, `fields.${key}`)
    const box = document.createElement('div')
    box.className = 'rich-box'
    const content = document.createElement('div')
    const warning = document.createElement('p')
    warning.className = 'control-status error'
    warning.setAttribute('role', 'alert')
    box.appendChild(content)
    field.append(caption, box, warning)
    container.appendChild(field)
    const editor = new Quill(content, {
      formats: ['bold', 'italic', 'underline', 'strike', 'size', 'color', 'background', 'header', 'align', 'indent', 'list', 'prayerEmphasis'],
      modules: { history: { userOnly: true }, uploader: { mimetypes: [] } }
    })
    editor.root.id = key
    editor.root.setAttribute('role', 'textbox')
    editor.root.setAttribute('aria-multiline', 'true')
    editor.root.setAttribute('aria-labelledby', caption.id)
    const resetToolbar = toolbar(box, editor)
    const language = key === 'bodyEn' ? 'En' : key === 'bodyZh' ? 'Zh' : null
    let prayer = false
    function updatePrayerStyle(data) {
      if (!language) return
      prayer = data.type === 'prayer'
      content.classList.toggle('text-en', prayer && language === 'En')
      content.classList.toggle('text-zh', prayer && language === 'Zh')
      content.style.color = prayer ? data[`styleBody${language}Color`] : ''
      content.style.setProperty('--accent', prayer ? data[`stylePrayerEmphasis${language}Color`] : '')
    }
    editor.on('text-change', (change, previous) => {
      // Reject an oversized edit as a unit rather than losing text after the caret.
      if (editor.getLength() > textLimit + 1) {
        editor.updateContents(change.invert(previous), 'silent')
        i18n.setText(warning, 'format.limit', { limit: textLimit })
        return
      }
      i18n.setText(warning, '')
      if (prayer) {
        const current = editor.getContents()
        const emphasis = current.diff(prayerContents(current.ops))
        if (emphasis.length()) editor.updateContents(emphasis, 'silent')
      }
      onChange()
    })
    return {
      updatePrayerStyle,
      load(data) {
        updatePrayerStyle(data)
        const ops = data.richText[key] || [{ insert: `${data[key]}\n` }]
        editor.setContents(prayer ? prayerContents(ops) : ops, 'silent')
        editor.history.clear()
        editor.root.scrollTop = 0
        i18n.setText(warning, '')
        resetToolbar()
      },
      writeTo(data) {
        const contents = editor.getContents()
        const { ops } = prayer ? userContents(contents) : contents
        data[key] = editor.getText().slice(0, -1)
        if (ops.some(op => op.attributes)) data.richText[key] = ops
        else delete data.richText[key]
      }
    }
  }
})()
