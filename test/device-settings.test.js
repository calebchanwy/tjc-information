const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const settings = require('../src/device-settings')
const { createSettingsStore, readBackup } = require('../src/settings-store')
const { createSettingsSaveQueue } = require('../src/settings-save-queue')
const { clearSessionData } = require('../src/session-data')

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

test('Standard edition loads and validates device settings without integration files', t => {
  const directory = temporaryProfile(t)
  const source = path.join(__dirname, '../src')
  const excluded = new Set(['integrations', 'remote'].map(name => path.join(source, name)))
  fs.cpSync(source, path.join(directory, 'src'), { recursive: true, filter: file => !excluded.has(file) })
  const standardSettings = require(path.join(directory, 'src/device-settings.js'))
  const preset = {
    id: 'a4d1f6c3-590b-4ee3-a398-ab6055c3cb6e',
    name: 'Evening',
    controller: { host: '192.168.1.20', port: 5020 },
    steps: [{ type: 'roomOff', roomId: 22 }]
  }
  const device = { projectorDisplayId: null, integrations: { control4: { enabled: true, presets: [preset] } } }
  assert.deepEqual(standardSettings.validateDeviceSettings(device).integrations.control4.presets, [preset])
  assert.throws(() => standardSettings.validateDeviceSettings({
    ...device, integrations: { control4: { enabled: true, presets: [{ ...preset, steps: [] }] } }
  }), /Invalid saved control4 presets/)
})

function savedSlides() {
  return {
    currentType: 'custom-1', hiddenSlides: ['times'],
    shared: { englishTitle: '', chineseTitle: '', service: 'Sabbath', showReminder: true },
    settings: { autofill: false, maxHymns: 6, maxHymnal: 3, maxCommunion: 2,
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
      createSettingsSaveQueue, clearSessionData,
      electronAPI: { loadSettings: () => profile, saveSettings: async () => ({ ok: false, error: 'Disk full' }) }
    }
    const localStorage = { getItem(key) { reads++; return legacy[key] } }
    vm.runInNewContext(source, { window, localStorage, console: { error() {} }, structuredClone })
    return window.controlSettings
  }
  const imported = launch()
  assert.deepEqual(structuredClone(imported.controls), clearSessionData(savedSlides()))
  await assert.rejects(imported.save(imported.controls), /Disk full/)
  assert.equal(legacy['tjc-presentation-drafts-v1'], JSON.stringify(drafts))
  const initialReads = reads
  profile = { ok: true, controls: { ...savedSlides(), language: 'en' } }
  assert.equal(launch().controls.language, 'en')
  profile = { ok: false }
  assert.equal(launch().ok, false)
  assert.equal(reads, initialReads)
})

test('legacy drafts start a fresh service without changing other slide content', () => {
  const controls = savedSlides()
  controls.shared = { englishTitle: 'Sermon', chineseTitle: '講道', service: 'Sabbath', showReminder: true }
  controls.drafts.bible = { englishBook: 'John', chapter: '3', verse: '16' }
  controls.drafts.hymns = { hymnNumbers: '1', selectedHymn: '1' }
  controls.drafts.hymnal = { hymnNumbers: '2', selectedHymn: '2' }
  controls.drafts.communion = { hymnNumbers: '3', selectedHymn: '3', bread: 'Names' }
  const { language, panels, ...drafts } = controls
  const legacy = {
    'tjc-presentation-drafts-v1': JSON.stringify(drafts),
    'tjc-slide-panels-v1': JSON.stringify(panels),
    'tjc-control-center-language': language
  }
  const window = {
    createSettingsSaveQueue, clearSessionData,
    electronAPI: { loadSettings: () => ({ ok: true, controls: null }) }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/control-settings.js'), 'utf8'), {
    window, localStorage: { getItem: key => legacy[key] }, console, structuredClone
  })
  const imported = structuredClone(window.controlSettings.controls)
  assert.deepEqual(imported.shared, { englishTitle: '', chineseTitle: '', service: '', showReminder: true })
  assert.deepEqual(imported.drafts.bible, { englishBook: '', chapter: '', verse: '' })
  assert.deepEqual(imported.drafts.hymns, { hymnNumbers: '', selectedHymn: '' })
  assert.deepEqual(imported.drafts.hymnal, { hymnNumbers: '', selectedHymn: '' })
  assert.deepEqual(imported.drafts.communion, controls.drafts.communion)
  assert.deepEqual(imported.drafts['custom-1'], controls.drafts['custom-1'])
  assert.equal(legacy['tjc-presentation-drafts-v1'], JSON.stringify(drafts))
})

test('saved slides, preferences and projector survive restart and a backup round trip', t => {
  const directory = temporaryProfile(t)
  const file = path.join(directory, 'backup.json')
  const device = { projectorDisplayId: 42, projectorAspectRatio: '16/10' }
  fs.writeFileSync(path.join(directory, 'device-settings.json'), JSON.stringify(device))
  const store = createSettingsStore(directory)
  assert.equal(store.load().controls, null)
  const controls = { ...savedSlides(), hiddenSlides: ['times', 'pdf', 'devices'], language: 'en', slideLanguage: 'zh-Hans',
    primaryLanguage: 'zh-Hans', secondaryLanguage: 'en' }
  controls.drafts.pdf = { type: 'pdf', pdfPath: '/slides/service.pdf', pdfPage: 3 }
  controls.drafts.devices = { type: 'devices', styleReminderEnColor: '#123456' }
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

test('presentation saves and backups preserve settings for integrations absent from the running edition', async t => {
  const directory = temporaryProfile(t)
  const file = path.join(directory, 'backup.json')
  const endpoint = { host: 'director.local', port: 5020 }
  const other = { enabled: true, options: { scene: 'Welcome' } }
  fs.writeFileSync(path.join(directory, 'profile.json'), JSON.stringify({
    format: 'tjc-information/1', controls: savedSlides(),
    device: { projectorDisplayId: 7, control4Enabled: true, control4Controller: endpoint, integrations: { other } }
  }))
  const store = createSettingsStore(directory)
  store.load()
  store.clearSession()
  await store.saveDeviceAsync({ projectorDisplayId: 9 })
  store.exportTo(file)
  const backup = readBackup(file)
  assert.deepEqual(backup.device.integrations, { control4: { enabled: true, endpoint }, other })
  assert.equal(Object.hasOwn(backup.device, 'control4Enabled'), false)
  const pending = store.saveAsync({ ...savedSlides(), language: 'en' })
  store.updateIntegration('control4', { enabled: false })
  await pending
  const saved = createSettingsStore(directory).load()
  assert.equal(saved.controls.language, 'en')
  assert.deepEqual(saved.device.integrations, { control4: { enabled: false, endpoint }, other })
  store.restore(backup)
  assert.deepEqual(createSettingsStore(directory).load(), backup)
})

test('automation bindings survive backups and hiding slides but cannot transfer to a reused custom ID', async t => {
  const directory = temporaryProfile(t)
  const store = createSettingsStore(directory)
  store.load()
  const controls = savedSlides()
  const view = { provider: 'obsbot', method: 'recallView', value: 2, name: 'Hymnal', deviceId: 'usb', deviceName: 'Tiny' }
  const custom = { provider: 'projector', value: 'custom-1' }
  const rules = [
    { id: 'a', trigger: view, action: custom, enabled: false },
    { id: 'b', trigger: custom, action: view, enabled: true },
    { id: 'c', trigger: { provider: 'projector', value: 'times' }, action: view, enabled: true }
  ]
  store.save(controls)
  store.saveDevice({ automations: rules })
  const backup = path.join(directory, 'slides.json')
  store.exportTo(backup)
  store.clearSession()
  assert.deepEqual(createSettingsStore(directory).load().device.automations, rules)
  const removed = { ...controls, currentType: 'hymnal', drafts: {} }
  await store.saveAsync(removed)
  store.save(controls)
  assert.deepEqual(store.device.automations, [rules[2]])
  store.restore(readBackup(backup))
  assert.deepEqual(store.device.automations, rules)
  store.save(removed)
  assert.deepEqual(store.device.automations, [rules[2]])
  const conflict = { ...rules[0], id: 'd', action: { provider: 'projector', value: 'hymns' } }
  for (const automations of [null, [rules[0], rules[0]], [rules[0], conflict], [{ ...rules[0], action: { provider: 'projector', value: 'missing' } }]]) {
    assert.throws(() => store.saveDevice({ automations }), /automations/)
  }
})

test('Control4 automation source and preset values are narrowly validated and survive reload', t => {
  const { validAutomationTarget } = require('../src/device-settings')
  const base = { provider: 'control4', deviceId: 'host:5020', deviceName: 'host:5020', name: 'Test' }
  const source = value => ({ ...base, method: 'selectSource', value })
  const preset = value => ({ ...base, method: 'runPreset', value })
  assert.equal(validAutomationTarget(source('video:22:40')), true)
  assert.equal(validAutomationTarget(source('audio:23:40')), true)
  assert.equal(validAutomationTarget(preset('123e4567-e89b-42d3-a456-426614174000')), true)
  for (const value of ['video:022:40', 'video:0:1', 'audio:1:9007199254740992', 'other:1:2', { roomId: 22 }]) {
    assert.equal(validAutomationTarget(source(value)), false)
  }
  assert.equal(validAutomationTarget(preset('invalid')), false)
  assert.equal(validAutomationTarget({ ...source('video:22:40'), provider: 'obsbot' }), false)
  assert.equal(validAutomationTarget({ ...preset('123e4567-e89b-42d3-a456-426614174000'), method: 'runMacro' }), false)
  assert.equal(validAutomationTarget({ ...base, method: 'runMacro', value: 8 }), true)
  const directory = temporaryProfile(t)
  const store = createSettingsStore(directory)
  store.load()
  store.save(savedSlides())
  const rules = [
    { id: 'source', trigger: source('video:22:40'), action: { provider: 'projector', value: 'hymns' }, enabled: true },
    { id: 'preset', trigger: { provider: 'projector', value: 'hymnal' },
      action: preset('123e4567-e89b-42d3-a456-426614174000'), enabled: true }
  ]
  store.saveDevice({ automations: rules })
  assert.deepEqual(createSettingsStore(directory).load().device.automations, rules)
})

test('settings rejects invalid projector language pairs without changing the saved profile', t => {
  const store = createSettingsStore(temporaryProfile(t))
  store.load()
  store.save(savedSlides())
  for (const [primaryLanguage, secondaryLanguage] of [['en', 'en'], ['zh-Hant', 'zh-Hans'], ['fr', 'en'], ['en', undefined]]) {
    assert.throws(() => store.save({ ...savedSlides(), primaryLanguage, secondaryLanguage }), /Invalid projector languages/)
  }
  assert.deepEqual(store.controls, savedSlides())
})

test('projector order survives restart, backup and session reset while rejecting invalid orders', t => {
  const directory = temporaryProfile(t)
  const file = path.join(directory, 'backup.json')
  const store = createSettingsStore(directory)
  store.load()
  const controls = { ...savedSlides(), outputOrder: ['custom-1', 'hymns', 'bible'] }
  store.save(controls)
  store.exportTo(file)
  store.clearSession()
  assert.deepEqual(createSettingsStore(directory).load().controls.outputOrder, controls.outputOrder)
  assert.deepEqual(readBackup(file).controls.outputOrder, controls.outputOrder)
  for (const outputOrder of [['hymns', 'hymns'], ['blank'], ['custom-2'], 'hymns']) {
    assert.throws(() => store.save({ ...controls, outputOrder }), /Invalid projector output order/)
  }
  store.save(savedSlides())
  assert.equal(createSettingsStore(directory).load().controls.outputOrder, undefined)
})

test('editor order survives restart, backup, restore and session reset independently of output order', t => {
  const directory = temporaryProfile(t)
  const file = path.join(directory, 'editor-backup.json')
  const store = createSettingsStore(directory)
  store.load()
  const controls = {
    ...savedSlides(), editorOrder: ['custom-1', 'bible', 'welcome'],
    outputOrder: ['hymns', 'bible', 'custom-1']
  }
  store.save(controls)
  store.exportTo(file)
  store.clearSession()
  assert.deepEqual(createSettingsStore(directory).load().controls.editorOrder, controls.editorOrder)
  assert.deepEqual(readBackup(file).controls.editorOrder, controls.editorOrder)
  store.save({ ...controls, editorOrder: ['welcome'] })
  store.restore(readBackup(file))
  assert.deepEqual(store.controls.editorOrder, controls.editorOrder)
  assert.deepEqual(store.controls.outputOrder, controls.outputOrder)
  for (const editorOrder of [['bible', 'bible'], ['blank'], ['custom-2'], 'bible']) {
    assert.throws(() => store.save({ ...controls, editorOrder }), /Invalid editor slide order/)
  }
  store.save(savedSlides())
  assert.equal(createSettingsStore(directory).load().controls.editorOrder, undefined)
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

test('opening clears sermon and hymnal data without losing other slides or queued changes', async t => {
  const directory = temporaryProfile(t)
  const store = createSettingsStore(directory)
  store.load()
  const controls = savedSlides()
  controls.shared = { englishTitle: 'Sermon', chineseTitle: '講道', service: 'Sabbath', showReminder: true }
  controls.drafts = {
    ...controls.drafts,
    welcome: { type: 'welcome', welcomeLayout: 'centered', welcomeDisplay: 'time-only',
      welcomeEn: 'Welcome back', clock24: true, styleClockSize: 120 },
    service: { englishTitle: 'Sermon', chineseTitle: '講道', service: 'Sabbath', styleTitleEnBold: 'true' },
    bible: { englishBook: 'John', chineseBook: '約翰福音', chapter: '3', verse: '16', englishTitle: 'Sermon', styleTitleEnBold: 'true' },
    hymns: { hymnNumbers: '1, 2', selectedHymn: '2', englishTitle: 'Sermon', maxHymns: 2 },
    hymnal: { hymnNumbers: '3, 4', selectedHymn: '3', maxHymns: 3 },
    communion: { hymnNumbers: '5', selectedHymn: '5', bread: 'Names', service: 'Sabbath' },
    announcements: { bodyEn: 'Notices', embedWebsite: true, websiteUrl: 'https://example.com' }
  }
  const device = { projectorDisplayId: 42, projectorAspectRatio: '16/10' }
  store.save(controls, device)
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
  const latest = { ...controls, language: 'en' }
  const pendingWrite = store.saveAsync(latest)
  await writeStarted
  try {
    store.clearSession()
  } finally {
    releaseWrite()
  }
  await pendingWrite
  open.mock.restore()

  const saved = createSettingsStore(directory).load()
  const expected = structuredClone(latest)
  Object.assign(expected.shared, { englishTitle: '', chineseTitle: '', service: '' })
  for (const draft of Object.values(expected.drafts)) {
    for (const field of ['englishTitle', 'chineseTitle', 'service']) if (field in draft) draft[field] = ''
  }
  Object.assign(expected.drafts.bible, { englishBook: '', chineseBook: '', chapter: '', verse: '' })
  Object.assign(expected.drafts.hymns, { hymnNumbers: '', selectedHymn: '' })
  Object.assign(expected.drafts.hymnal, { hymnNumbers: '', selectedHymn: '' })
  assert.deepEqual(saved.controls, expected)
  assert.deepEqual(saved.controls.drafts.welcome, controls.drafts.welcome)
  assert.deepEqual(saved.device, device)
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
  await assert.rejects(store.saveDeviceAsync({ projectorDisplayId: 42 }), /Disk full/)

  assert.deepEqual(store.controls, previous.controls)
  assert.deepEqual(store.device, previous.device)
  assert.deepEqual(readBackup(file), previous)
  assert.deepEqual(fs.readdirSync(directory), ['profile.json'])
  rename.mock.restore()
  store.updateIntegration('control4', { enabled: true })
  const saved = readBackup(file)
  assert.deepEqual(saved.controls, previous.controls)
  assert.deepEqual(saved.device, { ...previous.device, integrations: { control4: { enabled: true } } })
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

test('reset removes every saved file and the next launch starts from defaults, even from a damaged profile', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tjc-reset-test-'))
  try {
    const store = createSettingsStore(directory)
    store.load()
    store.save({ ...savedSlides(), language: 'zh-Hans' })
    store.saveDevice({ projectorDisplayId: 7, projectorAspectRatio: '4/3' })
    store.restore(readBackup(path.join(directory, 'profile.json')))
    fs.writeFileSync(path.join(directory, 'device-settings.json'), '{}')
    fs.writeFileSync(path.join(directory, 'profile.json.stale.tmp'), '{}')
    fs.writeFileSync(path.join(directory, 'unrelated.txt'), 'keep')
    const pending = store.saveAsync({ ...savedSlides(), language: 'en' })
    store.reset()
    await pending
    assert.deepEqual(fs.readdirSync(directory), ['unrelated.txt'])
    assert.equal(store.controls, null)
    assert.deepEqual(store.device, { projectorDisplayId: null, projectorAspectRatio: 'auto' })
    const restarted = createSettingsStore(directory).load()
    assert.equal(restarted.controls, null)
    assert.equal(restarted.device.projectorDisplayId, null)

    fs.writeFileSync(path.join(directory, 'profile.json'), '{damaged')
    const damaged = createSettingsStore(directory)
    assert.throws(() => damaged.load())
    damaged.reset()
    assert.equal(createSettingsStore(directory).load().controls, null)
    createSettingsStore(path.join(directory, 'missing')).reset()
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('the sermon-title auto-size preference is saved as a boolean and rejects other values', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tjc-autofit-test-'))
  try {
    const store = createSettingsStore(directory)
    store.load()
    const controls = savedSlides()
    store.save({ ...controls, settings: { ...controls.settings, autoFitTitles: false } })
    assert.equal(createSettingsStore(directory).load().controls.settings.autoFitTitles, false)
    assert.throws(() => store.save({ ...controls, settings: { ...controls.settings, autoFitTitles: 'false' } }), /Invalid presentation settings/)
    store.save(controls)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
