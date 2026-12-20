const test = require('node:test')
const assert = require('node:assert/strict')
const { createRemoteControlBridge } = require('../src/remote-control-bridge')

test('Remote requests use trusted admin replies, correlation and explicit failure results', async () => {
  const sent = []
  const admin = { isDestroyed: () => false, webContents: { send: (...args) => sent.push(args) } }
  const bridge = createRemoteControlBridge({ getAdminWindow: () => admin, isAdminFrame: event => event.trusted })
  const state = bridge.request('state')
  const request = sent[0][1]
  assert.equal(bridge.reply({}, request.id, { ok: true, data: {} }).ok, false)
  assert.equal(bridge.reply({ trusted: true }, request.id, { ok: true, data: { busy: false } }).ok, true)
  assert.deepEqual(await state, { busy: false })
  assert.equal(bridge.reply({ trusted: true }, request.id, { ok: true }).ok, false)
  const command = bridge.request('command', { action: 'show', slide: 'blank' })
  bridge.reply({ trusted: true }, sent[1][1].id, { ok: false, error: 'Failed' })
  await assert.rejects(command, /Failed/)
})

test('Disabling, closed admin and timeout explicitly terminate remote requests', async () => {
  let admin = { isDestroyed: () => false, webContents: { send() {} } }
  const bridge = createRemoteControlBridge({ getAdminWindow: () => admin, isAdminFrame: () => true, timeout: 5 })
  const first = bridge.request('state')
  bridge.close()
  await assert.rejects(first, /disabled/)
  await assert.rejects(bridge.request('state'), /did not respond/)
  admin = null
  await assert.rejects(bridge.request('state'), /closed/)
})
