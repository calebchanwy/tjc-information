const test = require('node:test')
const assert = require('node:assert/strict')
const { createPDFPresenter } = require('../src/pdf-presenter')
const presentation = require('../src/presentation')

function harness() {
  const renders = []
  const reads = []
  const bytes = new Uint8Array([0, 1, 2, 3, 0]).subarray(1, 4)
  const errors = []
  let destroyed = 0
  const document = {
    numPages: 3,
    getPage: async number => ({
      getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }),
      render: options => {
        let resolve
        let reject
        const task = {
          promise: new Promise((yes, no) => { resolve = yes; reject = no }),
          cancel: () => reject(Object.assign(new Error('Canceled'), { name: 'RenderingCancelledException' }))
        }
        renders.push({ number, options, resolve, task })
        return task
      }
    })
  }
  const presenter = createPDFPresenter({
    loadLibrary: async () => ({
      getDocument: options => {
        assert.equal(options.data, bytes)
        assert.equal(options.isEvalSupported, false)
        assert.equal(options.enableXfa, false)
        return { promise: Promise.resolve(document), destroy: async () => { destroyed++ } }
      }
    }),
    readPDF: async path => { reads.push(path); return { ok: true, data: bytes } },
    translate: (key, params) => `${key}${params ? JSON.stringify(params) : ''}`,
    logger: { error: (...error) => errors.push(error) }
  })
  const host = {
    parentElement: { clientWidth: 1920, clientHeight: 1080 },
    ownerDocument: { createElement: tag => ({ tag, setAttribute() {}, getContext: () => ({}) }) },
    replaceChildren(...children) { this.children = children }
  }
  const tick = () => new Promise(resolve => setImmediate(resolve))
  return { presenter, host, renders, reads, errors, tick, getDestroyed: () => destroyed }
}

test('PDF metadata and page normalization preserve linked references without file bytes', async () => {
  const data = presentation.normalize({ type: 'pdf', pdfPath: '/example/test.pdf', pdfName: 'test.pdf', pdfPage: 2, pdfPages: 3 })
  assert.equal(data.pdfPath, '/example/test.pdf')
  assert.equal(data.pdfPage, 2)
  assert.equal(presentation.normalize({ ...data, pdfPage: 10 }).pdfPage, 3)
  assert.equal(presentation.normalize({ ...data, pdfPage: NaN }).pdfPage, 1)
  assert.equal(presentation.normalize({ ...data, pdfPage: 1.5 }).pdfPage, 1)
  assert.equal('data' in data, false)
  const h = harness()
  assert.deepEqual(await h.presenter.inspect(data.pdfPath), { pages: 3 })
  assert.equal(h.getDestroyed(), 1)
})

test('PDF renders preserve aspect ratio, bound canvas pixels and reuse the loaded document', async () => {
  const h = harness()
  const data = { pdfPath: '/one.pdf', pdfPage: 1 }
  const first = h.presenter.render(h.host, data)
  assert.equal(h.presenter.render(h.host, data), first)
  await h.tick()
  assert.equal(h.renders.length, 1)
  assert.equal(h.renders[0].options.viewport.width / h.renders[0].options.viewport.height, 0.75)
  assert.ok(h.renders[0].options.canvas.width * h.renders[0].options.canvas.height <= 6_010_000)
  h.renders[0].resolve()
  assert.deepEqual(await first, { ok: true, pages: 3 })
  const second = h.presenter.render(h.host, { ...data, pdfPage: 2 })
  await h.tick()
  h.renders[1].resolve()
  await second
  assert.equal(h.reads.length, 1)
  h.presenter.release(h.host)
  assert.equal(h.getDestroyed(), 1)
})

test('superseded PDF renders cannot replace a newer page or another slide', async () => {
  const h = harness()
  const first = h.presenter.render(h.host, { pdfPath: '/one.pdf', pdfPage: 1 })
  await h.tick()
  const second = h.presenter.render(h.host, { pdfPath: '/one.pdf', pdfPage: 2 })
  await h.tick()
  h.renders[1].resolve()
  assert.equal((await first).stale, true)
  assert.equal((await second).ok, true)
  const displayed = h.host.children[0]
  const third = h.presenter.render(h.host, { pdfPath: '/one.pdf', pdfPage: 3 })
  await h.tick()
  h.presenter.release(h.host)
  h.host.replaceChildren({ tag: 'other-slide' })
  assert.equal((await third).stale, true)
  assert.notEqual(h.host.children[0], displayed)
  assert.equal(h.host.children[0].tag, 'other-slide')
  assert.equal(h.errors.length, 0)
})

test('PDF reload opens a new document even at the same path and page', async () => {
  const h = harness()
  const data = { pdfPath: '/one.pdf', pdfPage: 1, pdfRevision: 0 }
  const first = h.presenter.render(h.host, data)
  await h.tick()
  h.renders[0].resolve()
  await first
  const next = h.presenter.render(h.host, { ...data, pdfRevision: 1 })
  await h.tick()
  h.renders[1].resolve()
  await next
  assert.equal(h.reads.length, 2)
  assert.equal(h.getDestroyed(), 1)
})

test('PDF page preflight reuses the preview document without rereading or destroying it', async () => {
  const h = harness()
  const data = { pdfPath: '/one.pdf', pdfPage: 1, pdfRevision: 0 }
  const rendering = h.presenter.render(h.host, data)
  await h.tick()
  assert.deepEqual(await h.presenter.inspect(data.pdfPath, h.host, 0), { pages: 3 })
  assert.equal(h.reads.length, 1)
  assert.equal(h.getDestroyed(), 0)
  h.renders[0].resolve()
  await rendering
  assert.deepEqual(await h.presenter.inspect(data.pdfPath, h.host, 1), { pages: 3 })
  assert.equal(h.reads.length, 2)
  assert.equal(h.getDestroyed(), 1)
  h.presenter.release(h.host)
})

test('PDF metadata preflight hands its prepared document to preview without rereading', async () => {
  const h = harness()
  const data = { pdfPath: '/one.pdf', pdfPage: 1, pdfRevision: 1 }
  const inspection = h.presenter.prepare(data.pdfPath, h.host, data.pdfRevision)
  const rendering = h.presenter.render(h.host, data)
  await h.tick()
  assert.equal(h.reads.length, 1)
  h.renders[0].resolve()
  assert.deepEqual(await inspection, { pages: 3 })
  assert.deepEqual(await rendering, { ok: true, pages: 3 })
  h.presenter.release(h.host)
  assert.equal(h.getDestroyed(), 1)
})

test('resize during PDF preparation preserves the handoff without rendering missing page data', async () => {
  const h = harness()
  const data = { pdfPath: '/one.pdf', pdfPage: 2, pdfRevision: 1 }
  const preparing = h.presenter.prepare(data.pdfPath, h.host, data.pdfRevision)
  assert.doesNotThrow(() => h.presenter.resize(h.host))
  assert.deepEqual(await preparing, { pages: 3 })
  h.presenter.resize(h.host)
  assert.equal(h.renders.length, 0)
  const rendering = h.presenter.render(h.host, data)
  await h.tick()
  h.renders[0].resolve()
  assert.equal((await rendering).ok, true)
  assert.equal(h.reads.length, 1)
  h.presenter.release(h.host)
})

test('PDF invalid pages and read failures are explicit and retryable', async () => {
  const h = harness()
  const result = await h.presenter.render(h.host, { pdfPath: '/one.pdf', pdfPage: 4 })
  assert.equal(result.ok, false)
  assert.match(h.host.children[0].textContent, /pdf.invalidPage/)
  const failed = createPDFPresenter({
    loadLibrary: () => { throw new Error('Must not load') },
    readPDF: async () => ({ ok: false, error: 'Missing linked file' }),
    translate: key => key,
    logger: { error() {} }
  })

  await assert.rejects(failed.inspect('/missing.pdf'), /Missing linked file/)
  assert.equal((await failed.render(h.host, { pdfPath: '/missing.pdf', pdfPage: 1 })).ok, false)
  assert.match(h.host.children[0].textContent, /pdf.renderFailed/)
})

test('failed document loads retry unchanged references without evicting documents on page errors', async () => {
    const h = harness()
    let reads = 0
    const document = {
      numPages: 1,
      getPage: async () => ({ getViewport: () => ({ width: 600, height: 800 }),
        render: () => ({ promise: Promise.resolve(), cancel() {} }) })
    }
    const presenter = createPDFPresenter({
      readPDF: async () => ++reads === 1 ? { ok: false, error: 'Transient failure' } : { ok: true, data: new Uint8Array([1]) },
      loadLibrary: async () => ({ getDocument: () => ({ promise: Promise.resolve(document), destroy: async () => {} }) }),
      translate: key => key, logger: { error() {} }
    })
    const data = { pdfPath: '/retry.pdf', pdfPage: 1, pdfRevision: 0 }
    assert.equal((await presenter.render(h.host, data)).ok, false)
    assert.equal((await presenter.render(h.host, data)).ok, true)
    assert.equal(reads, 2)
    assert.equal((await presenter.render(h.host, { ...data, pdfPage: 2 })).ok, false)
    assert.equal((await presenter.render(h.host, data)).ok, true)
    assert.equal(reads, 2)
    presenter.release(h.host)
})

test('large PDFs are loaded through a range transport and small ones are read whole', async () => {
  const requests = []
  const errors = []
  let transport
  let destroyed = 0
  const makeLibrary = () => ({
    PDFDataRangeTransport: class {
      constructor(length, initialData) { this.length = length; this.initialData = initialData; this.received = [] }
      onDataRange(begin, chunk) { this.received.push([begin, chunk.length]) }
    },
    getDocument: options => {
      transport = options.range
      return { promise: Promise.resolve({ numPages: 1 }), destroy: async () => { destroyed++ } }
    },
    resources: { cMapUrl: 'maps/' }
  })
  const build = size => {
    const calls = { whole: 0 }
    const presenter = createPDFPresenter({
      loadLibrary: async () => makeLibrary(),
      openPDF: async () => ({ ok: true, size, initialData: new Uint8Array(16) }),
      readPDF: async () => { calls.whole++; return { ok: true, data: new Uint8Array(4) } },
      readPDFRange: async (path, begin, end) => {
        requests.push([path, begin, end])
        return end > 20 * 1024 * 1024 ? { ok: false, error: 'changed' } : { ok: true, data: new Uint8Array(end - begin) }
      },
      translate: key => key,
      logger: { error: (...error) => errors.push(error) }
    })
    return { presenter, calls }
  }
  const small = build(2 * 1024 * 1024)
  await small.presenter.prepare('/small.pdf', { id: 'small' }, 1)
  assert.equal(small.calls.whole, 1)
  assert.equal(requests.length, 0)

  const large = build(100 * 1024 * 1024)
  await large.presenter.prepare('/large.pdf', { id: 'large' }, 1)
  assert.equal(large.calls.whole, 0)
  assert.equal(transport.length, 100 * 1024 * 1024)
  assert.equal(transport.initialData.length, 16)
  // A large request is split into slices of at most 8 MiB, each reported at its own offset.
  transport.requestDataRange(1024 * 1024, 18 * 1024 * 1024)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requests.map(([, begin, end]) => end - begin), [8, 8, 1].map(size => size * 1024 * 1024))
  assert.deepEqual(transport.received.map(([begin]) => begin), [1, 9, 17].map(size => size * 1024 * 1024))
  // A failed read releases the document instead of leaving pdf.js waiting.
  transport.requestDataRange(19 * 1024 * 1024, 22 * 1024 * 1024)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(destroyed, 1)
  assert.equal(errors.length, 1)
})
