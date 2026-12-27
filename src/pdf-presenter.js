;(function (root) {
  // Files above this size are read in pieces; smaller ones are cheaper to load whole.
  const LARGE_PDF_BYTES = 8 * 1024 * 1024
  const RANGE_CHUNK_BYTES = 1024 * 1024
  const RANGE_SLICE_BYTES = 8 * 1024 * 1024
  function createPDFPresenter({ loadLibrary, readPDF, openPDF, readPDFRange, translate, logger = console }) {
    const hosts = new WeakMap()
    function message(host, key, params) {
      const node = host.ownerDocument.createElement('div')
      node.className = 'pdf-render-status'
      node.setAttribute('role', 'status')
      node.textContent = translate(key, params)
      host.replaceChildren(node)
    }
    // Large documents stay on disk: pdf.js asks for byte ranges and only the pages in use are held in memory.
    async function loadLarge(path, opened, library) {
      const transport = new library.PDFDataRangeTransport(opened.size, new Uint8Array(opened.initialData))
      let task
      transport.requestDataRange = (begin, end) => {
        (async () => {
          for (let start = begin; start < end; start += RANGE_SLICE_BYTES) {
            const response = await readPDFRange(path, start, Math.min(end, start + RANGE_SLICE_BYTES))
            if (!response?.ok) throw new Error(response?.error || translate('pdf.readFailed'))
            transport.onDataRange(start, response.data instanceof Uint8Array ? response.data : new Uint8Array(response.data))
          }
        })().catch(error => {
          logger.error('Unable to read PDF range', error)
          task?.destroy().catch(() => {})
        })
      }
      task = library.getDocument({
        range: transport, rangeChunkSize: RANGE_CHUNK_BYTES, disableAutoFetch: true,
        isEvalSupported: false, enableXfa: false, ...library.resources
      })
      return task
    }
    async function load(path) {
      if (openPDF && readPDFRange) {
        const opened = await openPDF(path)
        if (!opened?.ok) throw new Error(opened?.error || translate('pdf.readFailed'))
        if (opened.size > LARGE_PDF_BYTES) return loadLarge(path, opened, await loadLibrary())
      }
      const response = await readPDF(path)
      if (!response?.ok) throw new Error(response?.error || translate('pdf.readFailed'))
      const library = await loadLibrary()
      return library.getDocument({
        data: response.data instanceof Uint8Array ? response.data : new Uint8Array(response.data), isEvalSupported: false, enableXfa: false,
        ...library.resources
      })
    }
    function release(host) {
      const state = hosts.get(host)
      if (!state) return
      hosts.delete(host)
      state.revision++
      state.renderTask?.cancel()
      state.loadingTask?.destroy().catch(error => logger.error('Unable to release PDF document', error))
    }
    function stateFor(host, path, fileRevision) {
      let state = hosts.get(host)
      if (state?.path === path && state.fileRevision === fileRevision) return state
      release(host)
      state = { path, fileRevision, revision: 0 }
      hosts.set(host, state)
      state.document = load(path).then(task => {
        if (hosts.get(host) !== state) {
          task.destroy().catch(error => logger.error('Unable to release superseded PDF', error))
          return null
        }
        state.loadingTask = task
        return task.promise.then(document => {
          state.loaded = true
          return document
        })
      })
      return state
    }
    async function prepare(path, host, fileRevision) {
      const state = stateFor(host, path, fileRevision)
      try {
        const document = await state.document
        if (!document || hosts.get(host) !== state) throw Object.assign(new Error('PDF preparation was superseded'), { name: 'AbortError' })
        return { pages: document.numPages }
      } catch (error) {
        if (hosts.get(host) !== state) throw error
        release(host)
        if (error.name === 'AbortError') throw error
        logger.error('Unable to prepare PDF document', error)
        throw new Error(error.name === 'PasswordException' ? translate('pdf.passwordUnsupported') : error.message)
      }
    }
    async function inspect(path, host, fileRevision) {
      const state = host && hosts.get(host)
      if (state?.path === path && state.fileRevision === fileRevision) {
        try {
          const document = await state.document
          if (document && hosts.get(host) === state) return { pages: document.numPages }
        } catch (error) {
          if (hosts.get(host) === state) release(host)
          logger.error('Unable to inspect loaded PDF document', error)
          throw new Error(error.name === 'PasswordException' ? translate('pdf.passwordUnsupported') : error.message)
        }
      }
      let task
      try {
        task = await load(path)
        const document = await task.promise
        return { pages: document.numPages }
      } catch (error) {
        logger.error('Unable to open PDF document', error)
        throw new Error(error.name === 'PasswordException' ? translate('pdf.passwordUnsupported') : error.message)
      } finally {
        if (task) await task.destroy()
      }
    }
    function size(host) {
      const frame = host.parentElement
      const ratio = Math.min(root.devicePixelRatio || 1, 2)
      return { width: Math.max(1, frame.clientWidth * ratio), height: Math.max(1, frame.clientHeight * ratio) }
    }
    function render(host, data) {
      if (!data.pdfPath) {
        release(host)
        message(host, 'pdf.noFile')
        return Promise.resolve({ ok: false })
      }
      const state = stateFor(host, data.pdfPath, data.pdfRevision)
      if (!state.loadingMessageShown) {
        message(host, 'pdf.loading')
        state.loadingMessageShown = true
      }
      state.data = data
      const dimensions = size(host)
      const key = JSON.stringify([data.pdfPage, dimensions.width, dimensions.height])
      if (state.key === key && state.pending) return state.pending
      state.key = key
      const revision = ++state.revision
      state.renderTask?.cancel()
      state.pending = (async () => {
        try {
          const document = await state.document
          if (hosts.get(host) !== state || revision !== state.revision) return { ok: false, stale: true }
          if (!Number.isSafeInteger(data.pdfPage) || data.pdfPage < 1 || data.pdfPage > document.numPages) {
            throw new Error(translate('pdf.invalidPage', { pages: document.numPages }))
          }
          const page = await document.getPage(data.pdfPage)
          if (hosts.get(host) !== state || revision !== state.revision) return { ok: false, stale: true }
          const original = page.getViewport({ scale: 1 })
          let scale = Math.min(dimensions.width / original.width, dimensions.height / original.height)
          scale = Math.min(scale, Math.sqrt(6_000_000 / (original.width * original.height)))
          const viewport = page.getViewport({ scale })
          const canvas = host.ownerDocument.createElement('canvas')
          canvas.className = 'pdf-page-canvas'
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          canvas.setAttribute('role', 'img')
          canvas.setAttribute('aria-label', translate('pdf.pageLabel', { page: data.pdfPage, pages: document.numPages }))
          state.renderTask = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport })
          await state.renderTask.promise
          if (hosts.get(host) !== state || revision !== state.revision) return { ok: false, stale: true }
          host.replaceChildren(canvas)
          return { ok: true, pages: document.numPages }
        } catch (error) {
          if (hosts.get(host) !== state || revision !== state.revision) return { ok: false, stale: true }
          logger.error('Unable to render PDF page', error)
          if (!state.loaded) release(host)
          state.key = null
          const detail = error.name === 'PasswordException' ? translate('pdf.passwordUnsupported') : error.message
          message(host, 'pdf.renderFailed', { error: detail })
          return { ok: false, error: detail }
        }
      })()
      return state.pending
    }
    function resize(host) {
      const state = hosts.get(host)
      if (state?.data) render(host, state.data)
    }
    return { inspect, prepare, render, release, resize }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createPDFPresenter }
    return
  }
  const scriptURL = document.currentScript.src
  let library
  root.PDFPresenter = createPDFPresenter({
    loadLibrary: () => {
      const base = new URL('../node_modules/pdfjs-dist/', scriptURL)
      library ??= import(new URL('build/pdf.mjs', base).href).then(pdf => {
        pdf.GlobalWorkerOptions.workerSrc = new URL('build/pdf.worker.mjs', base).href
        return {
          getDocument: pdf.getDocument,
          PDFDataRangeTransport: pdf.PDFDataRangeTransport,
          resources: {
            cMapUrl: new URL('cmaps/', base).href, cMapPacked: true,
            standardFontDataUrl: new URL('standard_fonts/', base).href,
            wasmUrl: new URL('wasm/', base).href
          }
        }
      })
      return library
    },
    readPDF: path => root.electronAPI?.readPDF
      ? root.electronAPI.readPDF(path)
      : Promise.reject(new Error(root.I18n.t('pdf.desktopOnly'))),
    openPDF: root.electronAPI?.openPDF ? path => root.electronAPI.openPDF(path) : undefined,
    readPDFRange: root.electronAPI?.readPDFRange ? (path, begin, end) => root.electronAPI.readPDFRange(path, begin, end) : undefined,
    translate: (key, params) => root.I18n.t(key, params)
  })
})(typeof window !== 'undefined' ? window : globalThis)
