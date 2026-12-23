const test = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const { createSoapConnection, encodeCall, encodeDeviceCommand } = require('../src/integrations/control4/soap')
const { childText } = require('../src/integrations/control4/xml')

async function director(onMessage) {
  const received = []
  const sockets = new Set()
  const server = net.createServer(socket => {
    sockets.add(socket)
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('data', chunk => {
      buffer += chunk
      let end
      while ((end = buffer.indexOf('\0')) !== -1) {
        const message = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        received.push(message)
        onMessage(message, socket)
      }
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    port: server.address().port,
    received,
    close: () => new Promise(resolve => {
      for (const socket of sockets) socket.destroy()
      server.close(resolve)
    })
  }
}

const nameOf = message => /name="([^"]+)"/.exec(message)[1]

test('encodes calls and device commands in the Director wire format', () => {
  assert.equal(
    encodeCall('GetItems', [{ name: 'filter', type: 'number', value: 0 }, { name: 'n', type: 'string', value: 'a<b' }]),
    '<c4soap name="GetItems" session="0" operation="RWX" category="composer" async="False"><param name="filter" type="number">0</param><param name="n" type="string">a&lt;b</param></c4soap>'
  )
  assert.equal(
    encodeDeviceCommand('ACTIVATE_SCENE', [['SCENE_ID', 'INTEGER', 3]]),
    '<devicecommand owneridtype="" owneriditem="-1"><command>ACTIVATE_SCENE</command><params><param><name>SCENE_ID</name><value type="INTEGER"><static>3</static></value></param></params></devicecommand>'
  )
})

test('matches replies by name, skips events, splits chunks and runs calls in order', async () => {
  const fake = await director((message, socket) => {
    const name = nameOf(message)
    const reply = `<c4soap name="${name}" result="1"><answer>${name}</answer></c4soap>\0`
    socket.write(`<c4soap name="OnDataToUI" async="1" result="0"/>\0<c4soap name="Other" result="1"/>\0`)
    socket.write(reply.slice(0, 10))
    setTimeout(() => socket.write(reply.slice(10)), 5)
  })
  const connection = createSoapConnection({ host: '127.0.0.1', port: fake.port })
  await connection.open()
  const [first, second] = await Promise.all([connection.call('GetVersionInfo'), connection.sendToDevice(42, 'ROOM_OFF')])
  assert.equal(childText(first, 'answer'), 'GetVersionInfo')
  assert.equal(childText(second, 'answer'), 'SendToDevice')
  assert.equal(fake.received[1], `${encodeCall('SendToDevice', [{ name: 'iddevice', type: 'number', value: 42 }])
    .replace('</c4soap>', '')}<param name="data" type="string">${encodeDeviceCommand('ROOM_OFF')}</param></c4soap>`)
  connection.close()
  await fake.close()
})

test('accepts replies that end with the closing tag instead of a NUL byte', async () => {
  const fake = await director((message, socket) => socket.write(`<c4soap name="${nameOf(message)}" result="1"/>`))
  const connection = createSoapConnection({ host: '127.0.0.1', port: fake.port })
  await connection.open()
  assert.equal((await connection.call('GetVersionInfo')).attributes.result, '1')
  connection.close()
  await fake.close()
})

test('reports Director refusals and closes the connection when a call times out', async () => {
  const replies = [
    '<c4soap name="GetItems" result="1">Access denied</c4soap>',
    '<c4soap name="GetItems" result="1"><error>Bad filter</error></c4soap>',
    '<c4soap name="SendToDevice" result="1"><failure>No such scene</failure></c4soap>',
    '<c4soap name="GetItems" result="0">nope</c4soap>',
    '<c4soap name="GetItems" seq="" result="1"><fault><error>Unknown or invalid method</error><majorversion>2</majorversion></fault></c4soap>'
  ]
  const fake = await director((message, socket) => {
    const reply = replies.shift()
    if (reply) socket.write(`${reply}\0`)
  })
  const connection = createSoapConnection({ host: '127.0.0.1', port: fake.port, timeout: 100 })
  await connection.open()
  await assert.rejects(connection.call('GetItems'), /access denied/)
  await assert.rejects(connection.call('GetItems'), /Bad filter/)
  await assert.rejects(connection.sendToDevice(1, 'ACTIVATE_SCENE'), /No such scene/)
  await assert.rejects(connection.call('GetItems'), /refused GetItems: nope/)
  await assert.rejects(connection.call('GetItems'), /refused GetItems: Unknown or invalid method$/)
  await assert.rejects(connection.call('GetItems'), /did not answer GetItems in time/)
  assert.equal(connection.isOpen, false)
  await assert.rejects(connection.call('GetItems'), /did not answer GetItems in time/)
  await fake.close()
})

test('explains connection failures', async () => {
  const fake = await director(() => {})
  const { port } = fake
  await fake.close()
  const connection = createSoapConnection({ host: '127.0.0.1', port })
  await assert.rejects(connection.open(), /refused the connection\. Check the address and that port \d+ is open/)
  assert.throws(() => createSoapConnection({ host: ' ' }), /address is required/)
})
