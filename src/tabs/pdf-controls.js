window.initPDFControls = function ({ getDraft, setDraft, isSelected, onPageChange }) {
  const get = id => document.getElementById(id)
  const i18n = window.I18n
  let generation = 0
  let busy = false
  let verifiedPath = ''
  let pages = 0
  function status(key = '', params, error = false) {
    i18n.setText(get('pdf-status'), key, params)
    get('pdf-status').classList.toggle('error', error)
  }
  function sync() {
    const draft = getDraft()
    i18n.setPlainText(get('pdf-file'), draft.pdfPath ? `${draft.pdfName} — ${draft.pdfPath}` : '')
    const ready = verifiedPath === draft.pdfPath && pages > 0 && !busy
    get('choose-pdf').disabled = busy
    get('reload-pdf').disabled = busy || !draft.pdfPath
    get('pdf-page').disabled = !ready
    get('pdf-page').max = String(pages || 1)
    get('pdf-page').value = String(draft.pdfPage)
    get('pdf-previous').disabled = !ready || draft.pdfPage <= 1
    get('pdf-next').disabled = !ready || draft.pdfPage >= pages
    i18n.setText(get('pdf-pages'), pages && verifiedPath === draft.pdfPath ? 'pdf.pageCount' : '', { pages })
  }
  async function open(choose = false, forceReload = false) {
    const token = ++generation
    const original = getDraft()
    busy = true
    status('pdf.loading')
    sync()
    try {
      let file = { path: original.pdfPath, name: original.pdfName }
      if (choose) {
        if (!window.electronAPI?.choosePDF) throw new Error(i18n.t('pdf.desktopOnly'))
        const result = await window.electronAPI.choosePDF()
        if (!result?.ok) throw new Error(result?.error || i18n.t('pdf.chooseFailed'))
        if (result.canceled) {
          status()
          return
        }
        file = result
      }
      if (token !== generation || !isSelected()) return
      if (!file.path) return
      const host = get('preview-slide')
      let current = getDraft()
      const nextRevision = data => choose || forceReload ? (data.pdfRevision || 0) + 1 : data.pdfRevision
      let pdfRevision = nextRevision(current)
      let metadata = await window.PDFPresenter.prepare(file.path, host, pdfRevision)
      if (token !== generation || !isSelected()) return
      verifiedPath = file.path
      pages = metadata.pages
      current = getDraft()
      if (pdfRevision !== nextRevision(current)) {
        pdfRevision = nextRevision(current)
        metadata = await window.PDFPresenter.prepare(file.path, host, pdfRevision)
        if (token !== generation || !isSelected()) return
        pages = metadata.pages
      }
      const page = choose ? 1 : Math.min(current.pdfPage, pages)
      setDraft({
        pdfPath: file.path, pdfName: file.name, pdfPage: page, pdfPages: pages,
        pdfRevision
      })
      status()
    } catch (error) {
      if (token !== generation) return
      verifiedPath = ''
      pages = 0
      if (error.name === 'AbortError') {
        status()
        return
      }
      console.error('Unable to prepare PDF', error)
      status('pdf.renderFailed', { error: error.message }, true)
    } finally {
      if (token === generation) {
        busy = false
        sync()
      }
    }
  }
  function changePage(value) {
    if (busy || verifiedPath !== getDraft().pdfPath || !pages) return
    const page = Number(value)
    if (!Number.isSafeInteger(page) || page < 1 || page > pages) {
      status('pdf.invalidPage', { pages }, true)
      return
    }
    status()
    setDraft({ pdfPage: page })
    sync()
    onPageChange(getDraft())
  }
  get('choose-pdf').addEventListener('click', () => open(true))
  get('reload-pdf').addEventListener('click', () => {
    window.PDFPresenter.release(get('preview-slide'))
    get('preview-slide').replaceChildren()
    open(false, true)
  })
  get('pdf-page').addEventListener('change', event => changePage(event.target.value))
  get('pdf-previous').addEventListener('click', () => changePage(getDraft().pdfPage - 1))
  get('pdf-next').addEventListener('click', () => changePage(getDraft().pdfPage + 1))
  document.addEventListener('language-change', sync)
  return {
    sync,
    select() {
      generation++
      busy = false
      sync()
      if (isSelected() && getDraft().pdfPath && verifiedPath !== getDraft().pdfPath) open()
    }
  }
}
