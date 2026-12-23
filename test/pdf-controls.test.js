const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function harness() {
  const elements = new Map()
  function get(id) {
    if (!elements.has(id)) elements.set(id, {
      value: '', classList: { toggle(name, enabled) { this[name] = enabled } }, listeners: {},
      addEventListener(name, callback) { this.listeners[name] = callback },
      replaceChildren(...children) { this.children = children }
    })
    return elements.get(id)
  }
  let draft = { pdfPath: '', pdfName: '', pdfPage: 1, pdfPages: 0 }
  let selected = true
  const changes = []
  const pageChanges = []
  const reads = []
  const releases = []
  const window = {
    I18n: { t: key => key, setText: (node, key, params) => { node.text = key; node.params = params }, setPlainText: (node, text) => { node.text = text } },
    electronAPI: { choosePDF: async () => ({ ok: true, path: '/example.pdf', name: 'example.pdf' }) },
    PDFPresenter: {
      prepare: (path, host, revision) => new Promise((resolve, reject) => reads.push({ path, host, revision, resolve, reject })),
      release: host => releases.push(host)
    }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/tabs/pdf-controls.js'), 'utf8'), {
    window, document: { getElementById: get, addEventListener() {} }, console: { error() {} }
  })
  const controller = window.initPDFControls({
    getDraft: () => draft, isSelected: () => selected,
    setDraft: fields => { changes.push(fields); draft = { ...draft, ...fields } },
    onPageChange: draft => pageChanges.push(draft.pdfPage)
  })
  const tick = () => new Promise(resolve => setImmediate(resolve))
  return {
    window, controller, changes, pageChanges, reads, releases, get, tick,
    getDraft: () => draft, setDraftValue: value => { draft = value },
    deselect: () => { selected = false; controller.select() },
    reselect: () => { selected = true; controller.select() }
  }
}

test('PDF navigation notifies live updates, but imports and invalid pages do not', async () => {
  const h = harness()
  h.controller.select()
  const opening = h.get('choose-pdf').listeners.click()
  await h.tick()
  assert.equal(h.get('choose-pdf').disabled, true)
  assert.equal(h.reads[0].path, '/example.pdf')
  assert.equal(h.reads[0].host, h.get('preview-slide'))
  assert.equal(h.reads[0].revision, 1)
  h.reads[0].resolve({ pages: 2 })
  await opening
  assert.equal(h.getDraft().pdfPages, 2)
  assert.equal(h.releases.length, 0)
  assert.deepEqual(h.pageChanges, [])
  assert.equal(h.get('pdf-previous').disabled, true)
  h.get('pdf-next').listeners.click()
  assert.equal(h.getDraft().pdfPage, 2)
  assert.equal(h.get('pdf-next').disabled, true)
  h.get('pdf-page').listeners.change({ target: { value: '3' } })
  assert.equal(h.getDraft().pdfPage, 2)
  assert.equal(h.get('pdf-status').text, 'pdf.invalidPage')
  h.get('pdf-previous').listeners.click()
  assert.equal(h.getDraft().pdfPage, 1)
  assert.equal(h.changes.length, 3)
  assert.deepEqual(h.pageChanges, [2, 1])
})

test('PDF live updates synchronize loaded files and queued navigation without replacing other slides', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const updates = []
  const live = { type: 'pdf', pdfPath: '/live.pdf', pdfRevision: 1, pdfPage: 1, pdfPages: 4 }
  const context = vm.createContext({
    liveType: 'pdf', liveSlide: live, queuedLiveUpdate: null, pendingOutput: null,
    updateLiveDraft: data => updates.push(data)
  })
  vm.runInContext(source.slice(source.indexOf('  function updatePDFPage('),
    source.indexOf('  bindLiveControls?.(')), context)
  context.updatePDFPage({ ...live, pdfPage: 2 })
  assert.equal(updates[0].pdfPage, 2)
  context.liveType = 'welcome'
  context.updatePDFPage({ ...live, pdfPage: 3 })
  context.liveType = 'pdf'
  context.updatePDFPage({ ...live, pdfPath: '/unsent.pdf', pdfPage: 3 })
  context.updatePDFPage({ ...live, pdfRevision: 2, pdfPage: 3 })
  assert.equal(updates.length, 3)
  assert.equal(updates[1].pdfPath, '/unsent.pdf')
  assert.equal(updates[2].pdfRevision, 2)
  context.pendingOutput = { ...live, pdfPage: 2 }
  context.queuedLiveUpdate = { ...live, pdfPage: 3 }
  context.updatePDFPage({ ...live, pdfPage: 4 })
  assert.equal(updates.at(-1).pdfPage, 4)
  context.pendingOutput = { type: 'welcome' }
  context.queuedLiveUpdate = null
  context.updatePDFPage({ ...live, pdfPage: 2 })
  assert.equal(updates.length, 4)
})

test('PDF editor hides save actions and automatically persists file and page changes', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
  const elements = new Map()
  const context = vm.createContext({
    currentType: 'pdf', presentation: { supportsWebsite: () => false },
    savesAutomatically: () => false, hymnLimits: {},
    get: id => {
      if (!elements.has(id)) elements.set(id, {})
      return elements.get(id)
    }
  })
  vm.runInContext(source.slice(source.indexOf('  function configureWebsite()'),
    source.indexOf('  function readEditorDraft(')), context)
  context.configureWebsite()
  assert.equal(elements.get('slide-update-actions').hidden, true)
  context.currentType = 'welcome'
  context.configureWebsite()
  assert.equal(elements.get('slide-update-actions').hidden, false)
  const writes = []
  const updates = []
  const draft = { type: 'pdf', pdfPath: '/live.pdf', pdfPage: 1 }
  Object.assign(context, {
    window: { initPDFControls: options => options },
    drafts: { pdf: draft }, revision: 0,
    presentation: { normalize: data => data },
    slideDraft: () => context.drafts.pdf, preview() {},
    latestDrafts: () => ({ welcome: { type: 'welcome' } }), latestShared: () => ({}),
    scheduleSave: data => writes.push(data),
    updatePDFPage: data => updates.push(data)
  })
  vm.runInContext(source.slice(source.indexOf('  pdfEditor = window.initPDFControls('),
    source.indexOf("  window.addEventListener('beforeunload'")), context)
  context.pdfEditor.setDraft({ pdfPath: '/new.pdf', pdfPage: 1 })
  assert.equal(writes[0].pdf.pdfPath, '/new.pdf')
  assert.equal(updates.length, 1)
  context.pdfEditor.setDraft({ pdfPage: 2 })
  context.pdfEditor.onPageChange(context.drafts.pdf)
  assert.equal(writes[1].pdf.pdfPage, 2)
  assert.equal(updates.at(-1).pdfPage, 2)
})

test('canceling or failing PDF selection does not overwrite the existing draft', async () => {
  const h = harness()
  h.window.electronAPI.choosePDF = async () => ({ ok: true, canceled: true })
  await h.get('choose-pdf').listeners.click()
  assert.equal(h.changes.length, 0)
  h.window.electronAPI.choosePDF = async () => ({ ok: false, error: 'Unable to read file' })
  await h.get('choose-pdf').listeners.click()
  assert.equal(h.changes.length, 0)
  assert.equal(h.get('pdf-status').text, 'pdf.renderFailed')
  assert.equal(h.get('pdf-status').params.error, 'Unable to read file')
})

test('superseded PDF preparation is canceled without surfacing an error', async () => {
  const h = harness()
  h.window.PDFPresenter.prepare = async () => {
    throw Object.assign(new Error('PDF preparation was superseded'), { name: 'AbortError' })
  }
  await h.get('choose-pdf').listeners.click()
  assert.equal(h.changes.length, 0)
  assert.equal(h.get('pdf-status').text, '')
  assert.equal(h.get('pdf-status').classList.error, false)
})

test('PDF preparation completing after leaving the editor cannot replace its draft', async () => {
  const h = harness()
  const opening = h.get('choose-pdf').listeners.click()
  await h.tick()
  h.deselect()
  h.reads[0].resolve({ pages: 4 })
  await opening
  assert.equal(h.changes.length, 0)
  assert.equal(h.get('choose-pdf').disabled, false)
})

test('hiding the PDF editor clears pending status and a late cancellation cannot erase a newer error', async () => {
  const h = harness()
  const selection = Promise.withResolvers()
  h.window.electronAPI.choosePDF = () => selection.promise
  const pending = h.get('choose-pdf').listeners.click()
  assert.equal(h.get('pdf-status').text, 'pdf.loading')
  h.deselect()
  assert.equal(h.get('pdf-status').text, '')
  h.reselect()
  h.window.electronAPI.choosePDF = async () => ({ ok: false, error: 'File not found' })
  await h.get('choose-pdf').listeners.click()
  selection.resolve({ ok: true, canceled: true })
  await pending
  assert.equal(h.get('pdf-status').text, 'pdf.renderFailed')
  assert.equal(h.changes.length, 0)
})

test('opening a saved PDF reuses its revision and explicit reload prepares a fresh revision', async () => {
  const h = harness()
  h.setDraftValue({ pdfPath: '/saved.pdf', pdfName: 'saved.pdf', pdfPage: 2, pdfPages: 3, pdfRevision: 4 })
  h.controller.select()
  await h.tick()
  assert.equal(h.reads[0].revision, 4)
  h.reads[0].resolve({ pages: 3 })
  await h.tick()
  assert.equal(h.changes[0].pdfRevision, 4)
  assert.equal(h.releases.length, 0)

  h.get('reload-pdf').listeners.click()
  await h.tick()
  assert.deepEqual(h.releases, [h.get('preview-slide')])
  assert.equal(h.reads[1].revision, 5)
  h.reads[1].resolve({ pages: 3 })
  await h.tick()
  assert.equal(h.changes[1].pdfRevision, 5)
  assert.equal(h.releases.length, 1)
})
