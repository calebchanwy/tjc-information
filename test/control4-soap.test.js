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

function simulatedSocket(t, options = {}) {
  const socket = new net.Socket()
  const connection = createSoapConnection({ host: 'director.local', connect: () => socket, timeout: 250, ...options })
  t.after(() => connection.close())
  return { connection, socket }
}

async function connectedSocket(t, options) {
  const { connection, socket } = simulatedSocket(t, options)
  const opening = connection.open()
  socket.emit('connect')
  await opening
  return { connection, socket }
}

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

test('the reply limit applies per message, including complete and fragmented replies', async t => {
  const reply = '<c4soap name="Read" result="1"><value>1</value></c4soap>'
  for (const terminator of ['\0', '']) {
    const { connection, socket } = await connectedSocket(t, { maxMessageLength: reply.length })
    socket.write = () => {
      socket.emit('data', `<c4soap async="1" name="Read"/>\0${reply.slice(0, -3)}`)
      socket.emit('data', reply.slice(-3) + terminator)
    }
    assert.equal(childText(await connection.call('Read'), 'value'), '1')
    socket.write = () => socket.emit('data', reply.replace('>1<', '>12<') + terminator)
    await assert.rejects(connection.call('Read'), { code: 'CONTROL4_PROTOCOL', message: /too large/ })
    assert.equal(connection.isOpen, false)
  }
})

test('the SOAP header accepts XML quotes and keeps self-closing children inside a reply', async t => {
  const { connection, socket } = await connectedSocket(t)
  socket.write = () => {
    socket.emit('data', "<c4soap async='1' name='Read'/>\0<c4soap name='Read' result='1'>")
    socket.emit('data', '<empty/>')
    socket.emit('data', '<value>ok</value></c4soap>')
  }
  assert.equal(childText(await connection.call('Read'), 'value'), 'ok')
})

test('coalesced events and replies without NULs retain their own boundaries and size limits', async t => {
  const reply = '<c4soap name="Read" result="1"><value><![CDATA[</c4soap>]]></value></c4soap>'
  const { connection, socket } = await connectedSocket(t, { maxMessageLength: reply.length })
  socket.write = () => {
    socket.emit('data', '<c4soap async="1" name="Read"/><c4soap name="Other"><empty/></c4')
    socket.emit('data', `soap>${reply.slice(0, 40)}`)
    socket.emit('data', reply.slice(40))
  }
  assert.equal(childText(await connection.call('Read'), 'value'), '</c4soap>')
})

test('a late connect cannot reopen a cancelled socket', async t => {
  const { connection, socket } = simulatedSocket(t)
  const opening = connection.open()
  connection.close()
  socket.emit('connect')
  await assert.rejects(opening, { code: 'CONTROL4_CLOSED' })
  assert.equal(connection.isOpen, false)
})

test('opening timeout also rejects queued work without writing to the socket', async t => {
  const { connection, socket } = simulatedSocket(t, { timeout: 20 })
  socket.write = t.mock.fn()
  const opening = connection.open()
  const queued = connection.call('Read')
  await Promise.all([opening, queued].map(result => assert.rejects(result, { code: 'ETIMEDOUT' })))
  assert.equal(socket.write.mock.callCount(), 0)
  assert.equal(connection.isOpen, false)
})

test('a synchronous write failure stops queued calls and clears the reply timeout', async t => {
  const { connection, socket } = await connectedSocket(t)
  const writes = []
  socket.write = message => {
    writes.push(nameOf(message))
    throw new Error('write failed')
  }
  await Promise.all(['First', 'Second'].map(method => assert.rejects(connection.call(method), /write failed/)))
  assert.deepEqual(writes, ['First'])
  assert.equal(connection.isOpen, false)
})

test('reports Director refusals and closes the connection when a call times out', async () => {
  const replies = [
    '<c4soap name="GetItems" result="1">Access denied</c4soap>',
    '<c4soap name="GetItems" result="1"><value>Access denied</value></c4soap>',
    '<c4soap name="GetItems" result="1"><error>Bad filter</error></c4soap>',
    '<c4soap name="SendToDevice" result="1"><failure>No such scene</failure></c4soap>',
    '<c4soap name="SendToDevice" result="1"><fail/></c4soap>',
    '<c4soap name="SendToDevice" result="1"><failure/></c4soap>',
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
  await assert.rejects(connection.call('GetItems'), /access denied/)
  await assert.rejects(connection.call('GetItems'), /Bad filter/)
  await assert.rejects(connection.sendToDevice(1, 'ACTIVATE_SCENE'), /No such scene/)
  await assert.rejects(connection.sendToDevice(1, 'ROOM_OFF'), { code: 'CONTROL4_DIRECTOR' })
  await assert.rejects(connection.sendToDevice(1, 'ROOM_OFF'), { code: 'CONTROL4_DIRECTOR' })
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
