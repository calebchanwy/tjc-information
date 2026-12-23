const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createHash } = require('node:crypto')
const { createControl4 } = require('../src/control4')

function fakeTLS(raw) {
  const sockets = []
  function connect(options, ready) {
    const socket = new EventEmitter()
    socket.setTimeout = () => {}
    socket.getPeerCertificate = () => ({ raw })
    socket.destroy = () => { socket.destroyed = true }
    socket.options = options
    sockets.push(socket)
    queueMicrotask(ready)
    return socket
  }
  return { connect, sockets }
}

test('inspection accepts IPv4 and IPv6 addresses and returns the SHA-256 fingerprint', async () => {
  const raw = Buffer.from('fake-certificate')
  const transport = fakeTLS(raw)
  const control = createControl4({ connectTLS: transport.connect })
  await assert.rejects(control.inspectCertificate('example.com'), /valid IPv4 or IPv6/)
  await assert.rejects(control.inspectCertificate('192.168.1.999'), /valid IPv4 or IPv6/)
  for (const host of ['8.8.8.8', '127.0.0.1', '2001:db8::1', '::1']) {
    await control.inspectCertificate(host)
    assert.equal(transport.sockets.at(-1).options.host, host)
  }
  const result = await control.inspectCertificate('192.168.1.20')
  const fingerprint = createHash('sha256').update(raw).digest('hex').toUpperCase().match(/../g).join(':')
  assert.deepEqual(result, { fingerprint })
  assert.deepEqual(transport.sockets.at(-1).options, {
    host: '192.168.1.20', port: 443, rejectUnauthorized: false
  })
  assert.equal(transport.sockets.at(-1).destroyed, true)
  await assert.rejects(control.connect({ host: '192.168.1.20', fingerprint: '00'.repeat(32) }), /confirm/)
  await assert.rejects(control.connect({ host: '192.168.1.21', fingerprint }), /confirm/)
  await assert.rejects(control.connect({ host: '192.168.1.20', fingerprint }), /helper is unavailable/)
  assert.equal(transport.sockets.length, 5)
  control.disconnect()
  await assert.rejects(control.connect({ host: '192.168.1.20', fingerprint }), /confirm/)
  assert.throws(() => control.activateScene(1), /not connected/)
  assert.throws(() => control.getRoomSources(1), /not connected/)
  assert.throws(() => control.setRoomSources({ roomId: 1, audioId: 2 }), /not connected/)
})

test('verified sign-in starts a helper and disconnect destroys its session', async () => {
  const transport = fakeTLS(Buffer.from('fake-certificate'))
  const calls = []
  const helper = {
    request: async (method, params) => {
      calls.push({ method, params })
      if (method === 'connect') return { scenes: [{ id: 1, name: 'Friday Night' }], rooms: [] }
      return true
    },
    close: () => { calls.push({ method: 'close' }) }
  }
  const control = createControl4({ connectTLS: transport.connect, createClient: () => helper })
  const { fingerprint } = await control.inspectCertificate('192.168.1.20')
  const result = await control.connect({ host: '192.168.1.20', username: 'name', password: 'secret', fingerprint })
  assert.equal(result.scenes[0].name, 'Friday Night')
  await control.activateScene(1)
  await control.getRoomSources(3)
  await control.setRoomSources({ roomId: 3, audioId: 6 })
  control.disconnect()
  assert.deepEqual(calls.map(call => call.method), ['connect', 'activateScene', 'getRoomSources', 'setRoomSources', 'close'])
  assert.throws(() => control.activateScene(1), /not connected/)
})
