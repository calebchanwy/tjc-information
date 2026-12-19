const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const settings = require('../src/device-settings')
const { createSettingsStore, readBackup } = require('../src/settings-store')
const { createSettingsSaveQueue } = require('../src/settings-save-queue')

test('legacy monitor preferences support missing ratios and reject damaged files', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tjc-monitor-test-'))
  try {
    assert.equal(settings.readDeviceSettings(directory).projectorDisplayId, null)
    fs.writeFileSync(path.join(directory, 'device-settings.json'), '{"projectorDisplayId":12345}')
    assert.equal(settings.readDeviceSettings(directory).projectorDisplayId, 12345)
    assert.equal(settings.readDeviceSettings(directory).projectorAspectRatio, 'auto')
    fs.writeFileSync(path.join(directory, 'device-settings.json'), '{"projectorDisplayId":"bad"}')
    assert.throws(() => settings.readDeviceSettings(directory), /Invalid saved/)
    fs.writeFileSync(path.join(directory, 'device-settings.json'), '{')
    assert.throws(() => settings.readDeviceSettings(directory), SyntaxError)
  } finally {
    fs.unlinkSync(path.join(directory, 'device-settings.json'))
    fs.rmdirSync(directory)
  }
})

function temporaryProfile(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tjc-profile-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  return directory
}

function savedSlides() {
  return {
    currentType: 'custom-1', hiddenSlides: ['times'],
    shared: { englishTitle: '', chineseTitle: '', service: 'Sabbath', showReminder: true },
    settings: { autofill: false, enter: true, maxHymns: 6, maxHymnal: 3, maxCommunion: 2,
      serviceSchedule: [{ day: 6, start: '10:30', name: 'Morning' }], scheduleEnabled: true },
    drafts: { 'custom-1': { type: 'custom-1', bodyEn: 'Hello', styleBodyEnColor: '#23356f',
      richText: { bodyEn: [{ insert: 'Hello', attributes: { bold: true } }, { insert: '\n' }] } } },
    language: 'zh-Hant', panels: { editorExpanded: true, sidebarCollapsed: false, previewShape: '4/3' }
  }
}

test('the renderer imports old storage once and never falls back to stale drafts after migration', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/control-settings.js'), 'utf8')
  const { language, panels, ...drafts } = savedSlides()
  const legacy = {
    'tjc-presentation-drafts-v1': JSON.stringify(drafts),
    'tjc-slide-panels-v1': JSON.stringify(panels),
    'tjc-control-center-language': language
  }
  let profile = { ok: true, controls: null }
  let reads = 0
  function launch() {
    const window = {
      createSettingsSaveQueue,
      electronAPI: { loadSettings: () => profile, saveSettings: async () => ({ ok: false, error: 'Disk full' }) }
    }
    const localStorage = { getItem(key) { reads++; return legacy[key] } }
    vm.runInNewContext(source, { window, localStorage, console: { error() {} }, structuredClone })
    return window.controlSettings
  }
  const imported = launch()
  assert.deepEqual(structuredClone(imported.controls), savedSlides())
  await assert.rejects(imported.save(imported.controls), /Disk full/)
  assert.equal(legacy['tjc-presentation-drafts-v1'], JSON.stringify(drafts))
  const initialReads = reads
  profile = { ok: true, controls: { ...savedSlides(), language: 'en' } }
  assert.equal(launch().controls.language, 'en')
  profile = { ok: false }
  assert.equal(launch().ok, false)
  assert.equal(reads, initialReads)
})

test('saved slides, preferences and projector survive restart and a backup round trip', t => {
  const directory = temporaryProfile(t)
  const file = path.join(directory, 'backup.json')
  const device = { projectorDisplayId: 42, projectorAspectRatio: '16/10' }
  fs.writeFileSync(path.join(directory, 'device-settings.json'), JSON.stringify(device))
  const store = createSettingsStore(directory)
  assert.equal(store.load().controls, null)
  const controls = { ...savedSlides(), language: 'en', slideLanguage: 'zh-Hans' }
  store.save(controls)
  const saved = createSettingsStore(directory).load()
  assert.deepEqual(saved.controls, controls)
  assert.deepEqual(saved.device, device)
  store.exportTo(file)
  store.saveDevice({ projectorDisplayId: 12, projectorAspectRatio: 'auto' })
  store.save({ ...savedSlides(), language: 'zh-Hans' })
  const changed = createSettingsStore(directory).load()
  assert.equal(changed.device.projectorDisplayId, 12)
  assert.equal(changed.controls.language, 'zh-Hans')
  store.restore(readBackup(file))
  assert.deepEqual(createSettingsStore(directory).load(), saved)
  assert.deepEqual(readBackup(path.join(directory, 'before-restore.json')), changed)
})

test('async settings writes persist a complete snapshot', async t => {
  const directory = temporaryProfile(t)
  const store = createSettingsStore(directory)
  store.load()

  const controls = { ...savedSlides(), language: 'en' }
  await store.saveAsync(controls)

  assert.deepEqual(store.controls, controls)
  assert.deepEqual(createSettingsStore(directory).load().controls, controls)
})

test('an async settings write cannot overwrite a newer close-time flush', async t => {
  const directory = temporaryProfile(t)
  const file = path.join(directory, 'profile.json')
  const store = createSettingsStore(directory)
  store.load()

  let releaseWrite
  let signalWriteStarted
  const writeStarted = new Promise(resolve => { signalWriteStarted = resolve })
  const writeGate = new Promise(resolve => { releaseWrite = resolve })
  const openFile = fs.promises.open
  const open = t.mock.method(fs.promises, 'open', async (...args) => {
    if (String(args[0]).endsWith('.tmp')) {
      signalWriteStarted()
      await writeGate
    }
    return openFile(...args)
  })

  const pendingWrite = store.saveAsync(savedSlides())
  await writeStarted
  const flushed = { ...savedSlides(), language: 'en' }
  store.save(flushed)
  releaseWrite()
  await pendingWrite

  assert.deepEqual(store.controls, flushed)
  assert.deepEqual(readBackup(file).controls, flushed)
  assert.deepEqual(fs.readdirSync(directory), ['profile.json'])
  open.mock.restore()
})

test('a failed async settings replacement preserves the previous profile and removes its temporary file', async t => {
  const directory = temporaryProfile(t)
  const file = path.join(directory, 'profile.json')
  const store = createSettingsStore(directory)
  store.load()
  store.save(savedSlides())
  const previous = readBackup(file)
  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('Disk full') })

  await assert.rejects(store.saveAsync({ ...savedSlides(), language: 'en' }), /Disk full/)

  assert.deepEqual(store.controls, previous.controls)
  assert.deepEqual(readBackup(file), previous)
  assert.deepEqual(fs.readdirSync(directory), ['profile.json'])
  rename.mock.restore()
})

test('invalid restores, failed saves and startup after corruption preserve the original file', t => {
  const directory = temporaryProfile(t)
  const file = path.join(directory, 'profile.json')
  const store = createSettingsStore(directory)
  store.load()
  store.save(savedSlides())
  const saved = readBackup(file)
  const invalid = structuredClone(saved)
  invalid.controls.settings.serviceSchedule = 'bad schedule'
  assert.throws(() => store.restore(invalid), /Invalid presentation settings/)
  assert.throws(() => store.restore({ ...saved, format: 'future' }), /Unsupported/)
  assert.throws(() => store.restore({ ...saved, device: {} }), /Invalid saved/)
  const invalidTitles = structuredClone(saved)
  invalidTitles.controls.settings.showHymnTitles = 'yes'
  assert.throws(() => store.restore(invalidTitles), /Invalid presentation settings/)
  assert.throws(() => store.restore({ ...saved, controls: { ...saved.controls, slideLanguage: 'en' } }), /Invalid Control Center preferences/)
  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('Disk full') })
  assert.throws(() => store.save({ ...savedSlides(), language: 'en' }), /Disk full/)
  rename.mock.restore()
  assert.deepEqual(store.controls, saved.controls)
  assert.deepEqual(readBackup(file), saved)
  assert.deepEqual(fs.readdirSync(directory), ['profile.json'])
  fs.writeFileSync(file, '{')
  const reopened = createSettingsStore(directory)
  assert.throws(() => reopened.load(), SyntaxError)
  assert.throws(() => reopened.save(savedSlides()), /could not be loaded/)
  assert.equal(fs.readFileSync(file, 'utf8'), '{')
  reopened.restore(saved)
  assert.equal(fs.readFileSync(path.join(directory, 'before-restore.json'), 'utf8'), '{')
  assert.deepEqual(readBackup(file), saved)
})

test('startup matches the saved monitor by ID, not its position in the display list', () => {
  const primary = { id: 1 }
  const projector = { id: 2 }
  assert.equal(settings.selectDisplay([primary, projector], 2), projector)
  assert.equal(settings.selectDisplay([projector, primary], 2), projector)
  assert.equal(settings.selectDisplay([primary, projector], 99), projector)
  assert.equal(settings.selectDisplay([primary], 99), primary)
  assert.equal(settings.selectDisplay([primary, projector], null), projector)
})
