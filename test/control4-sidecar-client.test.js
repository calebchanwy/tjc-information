const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createSidecarClient } = require('../src/control4-sidecar-client')

function harness() {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stdout.setEncoding = () => {}
  child.stdin = new EventEmitter()
  const messages = []
  child.stdin.write = data => messages.push(JSON.parse(data))
  child.kill = () => { child.killed = true }
  const client = createSidecarClient({ executable: 'helper', spawnProcess: () => child, timeout: 100 })
  return { client, child, messages }
}

test('sidecar exchanges correlated JSON messages and closes pending work', async () => {
  const { client, child, messages } = harness()
  const first = client.request('connect', { username: 'name', password: 'secret' })
  const second = client.request('activateScene', { sceneId: 2 })
  assert.deepEqual(messages.map(message => message.method), ['connect', 'activateScene'])
  child.stdout.emit('data', JSON.stringify({ id: messages[1].id, result: true }) + '\n')
  assert.equal(await second, true)
  child.stdout.emit('data', JSON.stringify({ id: messages[0].id, result: { scenes: [], rooms: [] } }) + '\n')
  assert.deepEqual(await first, { scenes: [], rooms: [] })
  const pending = client.request('getRoomSources', { roomId: 1 })
  client.close()
  await assert.rejects(pending, /closed/)
  assert.equal(child.killed, true)
})

test('sidecar errors are explicit and malformed responses terminate the session', async () => {
  const { client, child, messages } = harness()
  const rejected = client.request('connect')
  child.stdout.emit('data', JSON.stringify({ id: messages[0].id, error: 'Login failed' }) + '\n')
  await assert.rejects(rejected, /Login failed/)
  const pending = client.request('connect')
  child.stdout.emit('data', 'invalid\n')
  await assert.rejects(pending, /invalid response/)
  assert.equal(child.killed, true)
})

test('a timed-out sidecar request ends the process', async () => {
  const { client, child } = harness()
  await assert.rejects(client.request('connect'), /timed out/)
  assert.equal(child.killed, true)
})
