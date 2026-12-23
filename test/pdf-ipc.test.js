const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

function mainHarness(t) {
  const directory = fs.mkdtempSync(path.join(__dirname, '.pdf-ipc-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const handlers = new Map()
  const store = {
    controls: null,
    load: () => ({ device: {}, controls: store.controls }),
    async saveAsync(controls) { store.controls = controls }
  }
  let ready
  let selection
  let dialogCalls = 0
  const electron = {
    app: {
      isPackaged: false, commandLine: { hasSwitch: () => false },
      getPath: () => directory, on() {},
      dock: { setIcon() {} },
      whenReady: () => ({ then(callback) { ready = callback } })
    },
    ipcMain: { handle: (name, callback) => handlers.set(name, callback), on() {} },
    screen: { on() {} },
    dialog: { async showOpenDialog() { dialogCalls++; return selection } }
  }
  const dependencies = {
    electron,
    path,
    'node:url': require('node:url'),
    './control4': { createControl4: () => ({ disconnect() {} }) },
    './control4-ipc': { createControl4IPC() {} },
    './control4-sidecar-client': { createSidecarClient() {} },
    './control4-credentials': { createControl4Credentials: () => ({}) },
    './presentation': { defaults: () => ({ type: 'welcome' }), normalize: data => ({ ...data }) },
    './device-settings': {},
    './settings-store': { createSettingsStore: () => store },
    './app-updates': {},
    './pdf-files': require('../src/pdf-files'),
    './remote-control-server': { createRemoteControlServer: () => ({}) },
    './remote-control-bridge': { createRemoteControlBridge: () => ({}) },
    './i18n/i18n': {
      defaultLanguage: 'en', resolveLanguage: () => 'en',
      translate: (language, key) => key
    }
  }
  const context = vm.createContext({
    require: name => {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`)
      return dependencies[name]
    },
    __dirname: path.join(__dirname, '../src'), process,
    console: { error() {} }, setTimeout, clearTimeout
  })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), context)
  const admin = { isDestroyed: () => false, webContents: { mainFrame: {} } }
  const sent = []
  const projector = {
    isDestroyed: () => false,
    webContents: { mainFrame: {}, send: (...args) => sent.push(args) }
  }
  context.admin = admin
  context.projector = projector
  vm.runInContext('adminWindow = admin; projectorWindow = projector; createWindows = () => {}', context)
  const event = window => ({ sender: window.webContents, senderFrame: window.webContents.mainFrame })
  function write(name) {
    const filePath = path.join(directory, name)
    fs.writeFileSync(filePath, '%PDF-1.7\nfixture')
    return filePath
  }
  return {
    handlers, store, admin, projector, event, write, sent,
    ready: () => ready(),
    select: filePath => { selection = { canceled: false, filePaths: [filePath] } },
    dialogCalls: () => dialogCalls
  }
}

test('main IPC allows only admin selection and admin/projector top-level reads', async t => {
  const f = mainHarness(t)
  const filePath = f.write('deck.pdf')
  f.select(filePath)
  const choose = f.handlers.get('pdf:choose')
  const read = f.handlers.get('pdf:read')
  const rejected = [
    { sender: f.admin.webContents, senderFrame: {} },
    { sender: f.projector.webContents, senderFrame: {} },
    { sender: { mainFrame: f.admin.webContents.mainFrame }, senderFrame: f.admin.webContents.mainFrame }
  ]
  for (const event of [...rejected, f.event(f.projector)]) {
    assert.equal((await choose(event)).error, 'pdf.notAuthorized')
  }
  assert.equal(f.dialogCalls(), 0)
  assert.equal((await choose(f.event(f.admin))).path, filePath)
  for (const event of rejected) assert.equal((await read(event, filePath)).error, 'pdf.notAuthorized')
  for (const window of [f.admin, f.projector]) {
    assert.equal((await read(f.event(window), filePath)).ok, true)
  }
  f.admin.isDestroyed = () => true
  assert.equal((await choose(f.event(f.admin))).error, 'pdf.notAuthorized')
  assert.equal((await read(f.event(f.admin), filePath)).error, 'pdf.notAuthorized')
  f.projector.isDestroyed = () => true
  assert.equal((await read(f.event(f.projector), filePath)).error, 'pdf.notAuthorized')
})

test('startup authorizes restored persisted PDF, but renderer settings saves do not grant file access', async t => {
  const f = mainHarness(t)
  const restored = f.write('restored.pdf')
  const privateFile = f.write('private.pdf')
  f.store.controls = { drafts: { pdf: { pdfPath: restored } } }
  await f.ready()
  const read = f.handlers.get('pdf:read')
  assert.equal((await read(f.event(f.projector), restored)).ok, true)
  const saved = await f.handlers.get('settings:save')(f.event(f.admin), {
    revision: 1, controls: { drafts: { pdf: { pdfPath: privateFile } } }
  })
  assert.equal(saved.ok, true)
  assert.equal((await read(f.event(f.admin), privateFile)).error, 'pdf.notAuthorized')
})

test('PDF sends require authorized valid links and cannot grant read access', async t => {
  const f = mainHarness(t)
  const filePath = f.write('deck.pdf')
  const update = f.handlers.get('verse:update')
  const data = { type: 'pdf', pdfPath: filePath, pdfName: 'forged.pdf' }
  assert.equal((await update(f.event(f.admin), data)).error, 'pdf.notAuthorized')
  assert.equal(f.sent.length, 0)
  assert.equal((await f.handlers.get('pdf:read')(f.event(f.projector), filePath)).error, 'pdf.notAuthorized')
  f.select(filePath)
  await f.handlers.get('pdf:choose')(f.event(f.admin))
  assert.equal((await update({ sender: f.admin.webContents, senderFrame: {} }, data)).ok, false)
  assert.equal((await update(f.event(f.admin), data)).ok, true)
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0][1].pdfName, 'deck.pdf')
  fs.writeFileSync(filePath, 'invalid')
  assert.equal((await update(f.event(f.admin), data)).error, 'pdf.invalidFile')
  assert.equal(f.sent.length, 1)
})

test('an older pending PDF send cannot overwrite a newer slide', async t => {
  const f = mainHarness(t)
  const filePath = f.write('deck.pdf')
  f.select(filePath)
  await f.handlers.get('pdf:choose')(f.event(f.admin))
  const update = f.handlers.get('verse:update')
  const pending = update(f.event(f.admin), { type: 'pdf', pdfPath: filePath })
  assert.equal((await update(f.event(f.admin), { type: 'welcome' })).ok, true)
  assert.equal((await pending).error, 'main.slideNoLongerLive')
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0][1].type, 'welcome')
})

test('preload exposes only the PDF invocation methods, preserving their result shapes', async () => {
  let api
  const calls = []
  const result = { ok: true, data: new Uint8Array([1, 2, 3]) }
  const electron = {
    contextBridge: { exposeInMainWorld(name, exposed) { assert.equal(name, 'electronAPI'); api = exposed } },
    ipcRenderer: { async invoke(...args) { calls.push(args); return result } }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8'), {
    process: { argv: [], isMainFrame: true },
    require: name => { assert.equal(name, 'electron'); return electron }
  })
  assert.equal(await api.choosePDF(), result)
  assert.equal(await api.readPDF('/selected/deck.pdf'), result)
  assert.deepEqual(calls, [['pdf:choose'], ['pdf:read', '/selected/deck.pdf']])
})
