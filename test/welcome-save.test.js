const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const presentation = require('../src/presentation')

const source = fs.readFileSync(path.join(__dirname, '../src/tabs/service-controls.js'), 'utf8')
function implementation(start, end) {
  return source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)))
}

function createSaveHarness() {
  const welcome = presentation.defaults('welcome')
  const elements = {
    'slide-update-actions': { hidden: false },
    'slide-status': { dataset: {} },
    'slide-status-error': { dataset: {} }
  }
  const writes = []
  const errors = []
  const context = vm.createContext({
    presentation, structuredClone, clearTimeout, Promise,
    console: { error: (...args) => errors.push(args) },
    get: id => elements[id],
    i18n: {
      slideLanguage: 'zh-Hant',
      setText: (node, key) => { node.text = key },
      setAttribute: (node, key, value) => { node[key] = value }
    },
    currentType: 'welcome', hymnLimits: {}, bibleReferenceKeys: [],
    liveType: null, liveSlide: null, queuedLiveUpdate: null, pendingOutput: null,
    drafts: { welcome }, savedDrafts: structuredClone({ welcome }),
    shared: {}, savedShared: {}, settings: { serviceSchedule: [], scheduleEnabled: true },
    savedSettings: { serviceSchedule: [], scheduleEnabled: true },
    scheduledSave: null, scheduledSaveTimer: null, pendingSave: null,
    saveRevision: 0, storageError: '', draftSaveFailed: false,
    slideError: key => { errors.push(key) },
    settingsSnapshot: (drafts, shared) => ({ drafts, shared, settings: context.settings }),
    slideDraft: type => ({ ...context.drafts[type], ...context.shared,
      serviceSchedule: context.settings.serviceSchedule, scheduleEnabled: context.settings.scheduleEnabled }),
    profile: { save: snapshot => new Promise((resolve, reject) => writes.push({ snapshot, resolve, reject })) }
  })
  vm.runInContext([
    implementation('  function latestDrafts()', '  function flushScheduledSave()'),
    implementation('  function refreshDraftSaveStatus()', '  function outputStatus('),
    implementation('  function save(nextDrafts', '  function updateAppearance(')
  ].join('\n'), context)
  return { context, writes, errors, status: elements['slide-status'] }
}

test('changing the footer from PDF saves only the preference without sending a live update', () => {
  const { context } = createSaveHarness()
  const stored = { englishTitle: 'Saved', chineseTitle: '', service: 'Sabbath', showReminder: true }
  const editing = { ...stored, englishTitle: 'Unfinished' }
  Object.assign(context, {
    currentType: 'pdf', liveType: 'welcome', revision: 0, shared: editing,
    pendingSave: { shared: stored, drafts: context.savedDrafts },
    gather: () => ({ type: 'pdf', ...editing, showReminder: false }),
    configureWebsite() {}, scheduleDraftPreview() {}, scheduleDraftStatus() {},
    savesAutomatically: () => false, setTimeout: () => 1,
    updateLiveDraft: () => assert.fail('Footer settings must not replace the live Welcome slide')
  })
  vm.runInContext([
    implementation('  const titleKeys =', '  const textAppearanceFields ='),
    implementation('  function flushScheduledSave()', '  function scheduleDraftPreview()'),
    implementation('  function readEditorDraft(', '  function updateWebsite()')
  ].join('\n'), context)
  context.update()
  assert.deepEqual(structuredClone(context.latestShared()), { ...stored, showReminder: false })
  assert.equal(context.latestDrafts(), context.savedDrafts)
  assert.equal(context.shared.englishTitle, 'Unfinished')
})

test('service type edits save without replacing live Welcome but still update slides displaying the service label', () => {
  for (const liveType of ['welcome', 'service', 'hymns', 'bible', 'hymnal']) {
    const { context } = createSaveHarness()
    const sends = []
    const saves = []
    context.liveType = liveType
    context.currentType = 'announcements'
    context.shared = { service: 'Sabbath' }
    Object.assign(context, {
      titleKeys: ['englishTitle', 'chineseTitle'],
      sharedKeys: ['englishTitle', 'chineseTitle', 'service', 'showReminder'],
      readEditorDraft() {
        context.shared = { service: 'Bible Study' }
        return { data: { type: 'announcements', service: 'Bible Study' } }
      },
      scheduleDraftPreview() {}, scheduleDraftStatus() {},
      savesAutomatically: () => false,
      scheduleSave(drafts, shared) { saves.push(shared); context.savedShared = shared },
      updateLiveDraft: data => sends.push(data)
    })
    vm.runInContext([
      implementation('  function update() {', '  function updateHymnPlan()'),
      implementation('  function sharedChangesAffectSlide(', '  function updateWebsite()')
    ].join('\n'), context)
    context.update()
    assert.equal(saves[0].service, 'Bible Study')
    assert.equal(sends.length, liveType === 'welcome' ? 0 : 1)
    if (sends.length) assert.equal(sends[0].service, 'Bible Study')
    assert.equal(context.sharedChangesAffectSlide('welcome', ['englishTitle', 'chineseTitle', 'service']), false)
  }
})

test('Welcome only reports saved after confirmation and preserves the confirmed snapshot', async () => {
  const { context, writes, status } = createSaveHarness()
  context.drafts.welcome.welcomeLayout = 'centered'
  context.drafts.welcome.welcomeEn = 'Welcome back'
  const saving = context.saveSlide('welcome')
  assert.equal(status.dataset.state, 'unsaved')
  assert.equal(status.text, 'editor.notSaved')
  context.drafts.welcome.welcomeEn = 'Newer greeting'
  context.settings.scheduleEnabled = false
  writes[0].resolve()
  assert.equal(await saving, true)
  assert.equal(context.savedDrafts.welcome.welcomeEn, 'Welcome back')
  assert.equal(context.savedSettings.scheduleEnabled, true)
  assert.equal(status.dataset.state, 'unsaved')
  const next = context.saveSlide('welcome')
  assert.equal(status.dataset.state, 'unsaved')
  writes[1].resolve()
  assert.equal(await next, true)
  assert.equal(status.dataset.state, 'saved')
  assert.equal(context.savedSettings.scheduleEnabled, false)
})

test('failed Welcome preference saves remain unsaved and can be retried', async () => {
  const { context, writes, status } = createSaveHarness()
  context.drafts.welcome.welcomeLayout = 'centered'
  const preference = { ...context.savedDrafts,
    welcome: { ...context.savedDrafts.welcome, welcomeLayout: 'centered' } }
  const saving = context.save(preference, {})
  assert.equal(status.dataset.state, 'unsaved')
  writes[0].reject(new Error('Disk full'))
  assert.equal(await saving, false)
  assert.equal(status.dataset.state, 'unsaved')
  assert.equal(status.title, 'storage.saveFailed')
  assert.equal(context.savedDrafts.welcome.welcomeLayout, 'side')
  const retry = context.saveSlide('welcome')
  writes[1].resolve()
  assert.equal(await retry, true)
  assert.equal(status.dataset.state, 'saved')
  assert.equal(context.draftSaveFailed, false)
})

test('Welcome preference autosaves do not mark unrelated greeting edits as saved', async () => {
  const { context, writes, status } = createSaveHarness()
  context.drafts.welcome.welcomeLayout = 'centered'
  context.drafts.welcome.welcomeEn = 'Unsent greeting'
  const saving = context.save({ ...context.savedDrafts,
    welcome: { ...context.savedDrafts.welcome, welcomeLayout: 'centered' } }, {})
  writes[0].resolve()
  await saving
  assert.equal(context.savedDrafts.welcome.welcomeLayout, 'centered')
  assert.notEqual(context.savedDrafts.welcome.welcomeEn, 'Unsent greeting')
  assert.equal(status.dataset.state, 'unsaved')
})

test('confirmed Welcome preferences update live output without projecting unsaved greetings', async () => {
  const { context, writes } = createSaveHarness()
  const sent = []
  context.liveType = 'welcome'
  context.liveSlide = presentation.defaults('welcome')
  context.updateLiveDraft = data => sent.push(data)
  context.drafts.welcome.welcomeEn = 'Unsent greeting'
  context.drafts.welcome.welcomeLayout = 'centered'
  const saving = context.saveWelcomePreference('welcomeLayout', 'centered')
  assert.equal(sent.length, 0)
  writes[0].resolve()
  await saving
  assert.equal(sent[0].welcomeLayout, 'centered')
  assert.equal(sent[0].welcomeEn, context.liveSlide.welcomeEn)
})

test('failed or superseded Welcome preference saves never update live output', async () => {
  const { context, writes } = createSaveHarness()
  const sent = []
  context.liveType = 'welcome'
  context.liveSlide = presentation.defaults('welcome')
  context.updateLiveDraft = data => sent.push(data)
  const failed = context.saveWelcomePreference('welcomeLayout', 'centered')
  writes[0].reject(new Error('Disk full'))
  await failed
  assert.equal(sent.length, 0)
  const first = context.saveWelcomePreference('welcomeLayout', 'centered')
  const second = context.saveWelcomePreference('welcomeLayout', 'side')
  writes[1].resolve()
  await first
  assert.equal(sent.length, 0)
  writes[2].resolve()
  await second
  assert.equal(sent[0].welcomeLayout, 'side')
})

test('saved Welcome drafts explicitly indicate when the projector differs', () => {
  const { context, status } = createSaveHarness()
  context.liveType = 'welcome'
  context.liveSlide = presentation.defaults('welcome')
  context.liveSlide.welcomeLayout = 'centered'
  context.refreshDraftSaveStatus()
  assert.equal(status.text, 'editor.savedNotLive')
  context.liveSlide.welcomeLayout = 'side'
  context.refreshDraftSaveStatus()
  assert.equal(status.text, 'editor.saved')
})

function createUpdateHarness() {
  let complete
  const sent = []
  const context = vm.createContext({
    currentType: 'welcome', liveType: 'welcome', revision: 0, drafts: {},
    savesAutomatically: () => false,
    readEditorDraft: () => {
      context.revision++
      return { data: { type: 'welcome', welcomeLayout: 'centered' }, fits: true }
    },
    saveSlide: () => new Promise(resolve => { complete = resolve }),
    window: { electronAPI: { sendVerse() {} } },
    document: { querySelectorAll: () => [] },
    slideError: () => {}, updateLiveDraft: data => sent.push(data)
  })
  vm.runInContext(implementation('  async function updateCurrentSlide(', "  get('update-slide').addEventListener"), context)
  return { context, sent, finish: value => complete(value) }
}

test('Save & update Welcome waits for successful persistence before sending', async () => {
  const { context, sent, finish } = createUpdateHarness()
  const updating = context.updateCurrentSlide()
  assert.equal(sent.length, 0)
  finish(true)
  await updating
  assert.equal(sent.length, 1)
  assert.equal(sent[0].welcomeLayout, 'centered')
})

test('Save & update Welcome never sends a failed save or stale edits', async () => {
  for (const change of ['failure', 'edit', 'switch']) {
    const { context, sent, finish } = createUpdateHarness()
    const updating = context.updateCurrentSlide()
    if (change === 'edit') context.revision++
    if (change === 'switch') context.currentType = 'announcements'
    finish(change !== 'failure')
    await updating
    assert.equal(sent.length, 0, change)
  }
})
