const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { pathToFileURL } = require('node:url')

function harness(edition) {
  const handlers = new Map()
  const events = new Map()
  const loaded = []
  const dependencies = {
    electron: {
      app: {
        isPackaged: true, commandLine: { hasSwitch: () => false, getSwitchValue: () => 'extended' }, getPath: () => '/test',
        on: (name, callback) => events.set(name, callback), whenReady: () => ({ then() {} })
      },
      ipcMain: { handle: (name, callback) => handlers.set(name, callback), on() {} }
    },
    '../package.json': { edition },
    path, './presentation': require('../src/presentation'),
    'node:url': require('node:url'),
    './settings-store': { createSettingsStore: () => ({}) },
    './device-settings': {}, './app-updates': {}, './pdf-files': { createPDFFiles: () => ({}) },
    './i18n/i18n': require('../src/i18n/i18n'),
    './integrations/registry': require('../src/integrations/registry'),
    './remote/bridge': require('../src/remote/bridge')
  }
  const context = vm.createContext({
    require: name => { loaded.push(name); return dependencies[name] }, __dirname: path.join(__dirname, '../src'), process,
    console: { error() {} }, setTimeout, clearTimeout
  })
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), context)
  return { handlers, events, loaded, context }
}

test('packaged Standard ignores the Extended launch flag and neither loads nor registers the remote', () => {
  const { handlers, events, loaded } = harness('standard')
  assert.equal(events.has('will-quit'), false)
  assert.equal(loaded.includes('./integrations/registry'), false)
  assert.equal(handlers.has('integrations:call'), false)
  assert.equal(handlers.has('automations:list'), false)
  assert.equal(loaded.some(name => name.startsWith('./remote')), false)
  assert.deepEqual([...handlers.keys()].filter(name => name.startsWith('remote:')), [])
  for (const channel of ['verse:update', 'pdf:read', 'projector:step-google-slides', 'projector:youtube-control']) {
    assert.ok(handlers.has(channel), channel)
  }
})

test('only accepted operator output changes trigger rules, using the chosen card rather than its fallback', async () => {
  const { handlers, context } = harness('extended')
  const changes = []
  const mainFrame = { url: pathToFileURL(path.join(__dirname, '../src/admin.html')).href }
  const admin = { isDestroyed: () => false, webContents: { mainFrame } }
  const event = { sender: admin.webContents, senderFrame: mainFrame }
  const projector = { isDestroyed: () => false, webContents: { send(channel, slide) { changes.push(slide.type) } } }
  Object.assign(context, { admin, projector, changed: (sender, type) => {
    assert.equal(sender, event)
    changes.push(`trigger:${type}`)
  } })
  vm.runInContext('adminWindow = admin; projectorWindow = projector; integrations.outputChanged = changed', context)
  const send = (type, options) => handlers.get('verse:update')(event, { type }, options)
  assert.equal((await send('welcome')).ok, true)
  assert.equal((await send('service', { selectedType: 'hymns' })).ok, true)
  assert.equal((await send('hymns', { onlyIfLive: true })).ok, true)
  assert.equal((await send('hymns')).ok, true)
  assert.equal((await send('hymnal', { onlyIfLive: true })).ok, false)
  assert.equal((await send('hymnal', { automated: true })).ok, true)
  assert.equal((await send('hymnal')).ok, true)
  assert.equal((await send('blank')).ok, true)
  assert.equal((await send('hymns')).ok, true)
  projector.isDestroyed = () => true
  assert.equal((await send('bible')).ok, false)
  assert.deepEqual(changes, [
    'welcome', 'service', 'trigger:hymns', 'hymns', 'hymns', 'hymnal', 'hymnal', 'blank', 'trigger:blank', 'hymns', 'trigger:hymns'
  ])
})

test('Extended remote IPC requires trusted admin frames, explicit activation and correlated command replies', async t => {
  const { handlers, context } = harness('extended')
  const sent = []
  const mainFrame = { url: pathToFileURL(path.join(__dirname, '../src/admin.html')).href }
  const admin = { isDestroyed: () => false, webContents: { mainFrame, send: (...args) => sent.push(args) } }
  context.admin = admin
  vm.runInContext('adminWindow = admin', context)
  const event = { sender: admin.webContents, senderFrame: admin.webContents.mainFrame }
  assert.equal(handlers.get('remote:status')(event).enabled, false)
  for (const other of [{ ...event, sender: {} }, { ...event, senderFrame: { ...mainFrame } }]) {
    assert.equal(handlers.get('remote:status')(other).ok, false)
    assert.equal((await handlers.get('remote:set-enabled')(other, true)).ok, false)
  }
  const url = mainFrame.url
  mainFrame.url = 'about:blank'
  assert.equal((await handlers.get('remote:set-enabled')(event, true)).ok, false)
  mainFrame.url = url
  assert.equal((await handlers.get('remote:set-enabled')(event, 'true')).ok, false)
  assert.equal((await handlers.get('remote:set-enabled')(event, false)).enabled, false)
  assert.equal(require.cache[require.resolve('../src/remote/server')], undefined)
  const changes = []
  let callbacks
  let enabled = false
  const create = t.mock.method(require('../src/remote/server'), 'createRemoteControlServer', options => {
    callbacks = options
    return {
      status: () => ({ enabled }),
      start: async () => { changes.push('start'); enabled = true; return { enabled, code: '123456', urls: [] } },
      stop: async () => { changes.push('stop'); enabled = false; return { enabled } }
    }
  })
  assert.equal((await handlers.get('remote:set-enabled')(event, true)).code, '123456')
  assert.equal(create.mock.callCount(), 1)
  const state = callbacks.getState()
  const request = sent[0][1]
  assert.equal(sent[0][0], 'remote:request')
  assert.equal(request.action, 'state')
  assert.equal(handlers.get('remote:reply')({}, request.id, { ok: true, data: {} }).ok, false)
  handlers.get('remote:reply')(event, request.id, { ok: true, data: { slides: [], busy: false } })
  assert.deepEqual(await state, { slides: [], busy: false })
  const command = callbacks.execute({ action: 'show', slide: 'blank' })
  handlers.get('remote:reply')(event, sent[1][1].id, { ok: true, data: { ok: true } })
  assert.deepEqual(await command, { ok: true })
  await assert.rejects(callbacks.getPreview(), /projector window is closed/i)
  let captures = 0
  let release
  context.projector = {
    isDestroyed: () => false,
    webContents: {
      capturePage: () => {
        captures++
        return new Promise(resolve => {
          release = () => resolve({
            isEmpty: () => false,
            getSize: () => ({ width: 1000 }),
            resize: options => {
              assert.equal(options.width, 720)
              return { toJPEG: quality => { assert.equal(quality, 82); return Buffer.from('live-output') } }
            }
          })
        })
      }
    }
  }
  vm.runInContext('projectorWindow = projector', context)
  const previews = [callbacks.getPreview(), callbacks.getPreview()]
  release()
  for (const image of await Promise.all(previews)) assert.equal(image.toString(), 'live-output')
  assert.equal(captures, 1)
  const stale = callbacks.getPreview()
  vm.runInContext('projectorPreviewRevision++', context)
  release()
  await assert.rejects(stale, /preview.*ready/i)
  assert.equal((await handlers.get('remote:set-enabled')(event, false)).enabled, false)
  assert.deepEqual(changes, ['start', 'stop'])
  assert.equal((await handlers.get('remote:set-enabled')(event, true)).enabled, true)
  assert.equal(create.mock.callCount(), 1)
  const pending = callbacks.getState()
  await vm.runInContext('remoteControl.shutdown()', context)
  await assert.rejects(pending, /disabled/)
  assert.deepEqual(changes, ['start', 'stop', 'start', 'stop'])
})

test('Extended quits only after integrations and the remote server close, or after a bounded wait', async () => {
  function quitting(disconnect) {
    const { events, context } = harness('extended')
    const calls = []
    const timers = []
    Object.assign(context, {
      calls, disconnect, setTimeout: (callback, delay) => timers.push([callback, delay]), setImmediate
    })
    vm.runInContext(`
      integrations.disconnectAll = () => { calls.push('integrations'); return disconnect() }
      remoteControl.shutdown = () => { calls.push('remote') }
      app.quit = () => calls.push('quit')
    `, context)
    let prevented = 0
    const quit = () => events.get('will-quit')({ preventDefault: () => prevented++ })
    return { calls, timers, quit, prevented: () => prevented }
  }
  const tick = () => new Promise(resolve => setImmediate(() => setImmediate(resolve)))
  const closing = Promise.withResolvers()
  const closed = quitting(() => closing.promise)
  closed.quit()
  closed.quit()
  await tick()
  assert.deepEqual(closed.calls, ['integrations', 'remote'])
  assert.equal(closed.prevented(), 2)
  closing.resolve()
  await tick()
  assert.deepEqual(closed.calls, ['integrations', 'remote', 'quit'])
  closed.quit()
  assert.equal(closed.prevented(), 2)

  const done = quitting(async () => {})
  done.quit()
  for (let i = 0; i < 20; i++) await null
  assert.deepEqual(done.calls, ['integrations', 'remote'])
  await tick()
  assert.deepEqual(done.calls, ['integrations', 'remote', 'quit'])

  const stuck = quitting(() => new Promise(() => {}))
  stuck.quit()
  assert.deepEqual(stuck.timers.map(([, delay]) => delay), [2000])
  stuck.timers[0][0]()
  await tick()
  assert.deepEqual(stuck.calls, ['integrations', 'remote', 'quit'])
})
