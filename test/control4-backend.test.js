const test = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const { parseXML, escapeXML } = require('../src/integrations/control4/xml')
const { createControl4, validateAddress } = require('../src/integrations/control4/backend')

const buttons = escapeXML(`<screens><screen roomid="0"><id>1</id><name>Scenes</name><buttons>
  <button><id>102</id><name>Friday Night</name></button></buttons></screen></screens>`)
const replies = {
  GetVersionInfo: '<c4soap name="GetVersionInfo" result="1"><versions><version name="Director" version="2.9.0.528365-res"/></versions></c4soap>',
  GetItems: `<c4soap name="GetItems" result="1"><systemitems><item><id>1</id><name>Church</name><type>1</type><subitems>
    <item><id>22</id><name>1F Room 2</name><type>8</type><subitems>
      <item><id>40</id><name>Apple TV</name><type>7</type></item><item><id>95</id><name>Wireless Mic</name><type>7</type></item></subitems></item>
    <item><id>100111</id><name>Custom Buttons</name><type>9</type><state>${buttons}</state>
      <devicedata><control>control4_agent_custombuttons</control></devicedata></item></subitems></item></systemitems></c4soap>`,
  GET_WATCH_DEVICES: '<c4soap name="SendToDevice" result="1"><sources><source><id>40</id><type>HDMI</type></source></sources></c4soap>',
  GET_LISTEN_DEVICES: '<c4soap name="SendToDevice" result="1"><sources><source><id>95</id><type>STEREO</type></source></sources></c4soap>',
  GetVariablesByDevice: `<c4soap name="GetVariablesByDevice" result="1"><variables>
    <variable name="POWER_STATE">1</variable><variable name="CURRENT_AUDIO_DEVICE">95</variable>
    <variable name="CURRENT_VOLUME">60</variable><variable name="IS_MUTED">0</variable></variables></c4soap>`,
  GetCodeItems: `<c4soap name="GetCodeItems" result="1"><codeitems><codeitem><id>0</id><device>0</device><type>1</type><subitems>
    <codeitem><id>1</id><device>22</device><type>1</type><cmdcond><devicecommand><command>ROOM_OFF</command><params/></devicecommand></cmdcond></codeitem>
    <codeitem><id>2</id><device>100000</device><type>1</type><cmdcond><devicecommand><command>DELAY</command><params>
      <param><name>time</name><value type="INT"><static>1500</static></value></param></params></devicecommand></cmdcond></codeitem>
    <codeitem><id>3</id><device>22</device><type>1</type><cmdcond><devicecommand><command>MUTE_ON</command><params/></devicecommand></cmdcond></codeitem>
  </subitems></codeitem></codeitems></c4soap>`,
  SendToDevice: '<c4soap name="SendToDevice" result="1"/>'
}

function fakeDirector(responses = replies) {
  const log = []
  const connections = []
  function createConnection(address) {
    const connection = {
      address, isOpen: false,
      async open() { connection.isOpen = true },
      async call(method, params = []) {
        log.push([method, ...params.map(param => param.value)])
        return parseXML(responses[method])
      },
      async sendToDevice(deviceId, command, params = []) {
        log.push(['SendToDevice', deviceId, command, ...params.flat()])
        return parseXML(responses[command] ?? responses.SendToDevice)
      },
      close() { connection.isOpen = false }
    }
    connections.push(connection)
    return connection
  }
  return { createConnection, log, connections }
}

test('validates controller addresses', () => {
  assert.deepEqual(validateAddress({ host: '192.168.1.20' }), { host: '192.168.1.20', port: 5020 })
  assert.deepEqual(validateAddress({ host: 'director.local', port: 5021 }), { host: 'director.local', port: 5021 })
  assert.throws(() => validateAddress(null), /controller IP address/)
  for (const host of ['', 'bad host', '-x.local', 7]) assert.throws(() => validateAddress({ host }), /address/)
  assert.throws(() => validateAddress({ host: '192.168.1.20', port: 0 }), /port/)
})

test('connects, reads the project and controls room sources, waiting when a source turns the room on', async () => {
  const director = fakeDirector()
  const waits = []
  const control = createControl4({ createConnection: director.createConnection, wait: async ms => waits.push(ms) })
  const session = await control.connect({ host: '192.168.1.20', port: 5020 })
  assert.deepEqual(session, {
    host: '192.168.1.20', port: 5020, version: '2.9.0.528365-res',
    rooms: [{ id: 22, name: '1F Room 2' }],
    buttons: [{ id: 102, name: 'Friday Night', screen: 'Scenes', roomId: null, room: null }],
    macros: []
  })
  const room = await control.getRoom(22)
  assert.deepEqual(room.video, [{ id: 40, name: 'Apple TV' }])
  assert.deepEqual(room.audio, [{ id: 95, name: 'Wireless Mic' }])
  assert.deepEqual(await control.getRoomSources(22), { video: room.video, audio: room.audio })
  assert.equal(room.status.audioId, 95)
  await control.getRoom(22)
  assert.equal(director.log.filter(entry => entry[2] === 'GET_WATCH_DEVICES').length, 1)
  await assert.rejects(control.getRoom(99), /not in this Control4 project/)
  assert.throws(() => control.getRoomSources(99), /not in this Control4 project/)
  await assert.rejects(control.selectSource({ roomId: 22, kind: 'constructor', sourceId: 95 }), /source type/)
  await assert.rejects(control.selectSource({ roomId: 22, kind: 'video', sourceId: 95 }), /not available/)
  const status = await control.selectSource({ roomId: 22, kind: 'audio', sourceId: 95 })
  assert.equal(status.volume, 60)
  assert.ok(director.log.some(entry => entry.join() === 'SendToDevice,22,SELECT_AUDIO_DEVICE,deviceid,INT,95'))
  assert.deepEqual(waits, [])
  const onReply = replies.GetVariablesByDevice
  replies.GetVariablesByDevice = onReply.replace('<variable name="POWER_STATE">1</variable>', '')
  try {
    await control.selectSource({ roomId: 22, kind: 'video', sourceId: 40 })
  } finally {
    replies.GetVariablesByDevice = onReply
  }
  assert.deepEqual(waits, [2000])
})

test('pressing a custom button replays its programming in order', async () => {
  const director = fakeDirector()
  const waits = []
  const control = createControl4({ createConnection: director.createConnection, wait: async ms => waits.push(ms) })
  await control.connect({ host: '192.168.1.20' })
  await assert.rejects(control.pressButton(999), /not in this Control4 project/)
  director.log.length = 0
  assert.deepEqual(await control.pressButton(102), { steps: 3 })
  assert.deepEqual(director.log.map(entry => entry.slice(0, 2)), [['GetCodeItems', 100111], ['SendToDevice', 22], ['SendToDevice', 22]])
  assert.match(director.log[1][2], /<command>ROOM_OFF<\/command>/)
  assert.match(director.log[2][2], /<command>MUTE_ON<\/command>/)
  assert.deepEqual(waits, [1500])
})

test('a delayed button program cannot resume on a replacement controller', async () => {
  const director = fakeDirector()
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const control = createControl4({
    createConnection: director.createConnection,
    wait: () => { started.resolve(); return resume.promise }
  })
  await control.connect({ host: 'first.local' })
  const program = control.pressButton(102)
  await started.promise
  await control.connect({ host: 'second.local' })
  director.log.length = 0
  resume.resolve()
  await assert.rejects(program, /cancelled/)
  assert.deepEqual(director.log, [])
  assert.equal(control.connected, true)
})

for (const reason of ['disconnect', 'socket close']) {
  test(`${reason} interrupts a settling timer without reading the room again`, async t => {
    const socket = new net.Socket()
    t.mock.method(net, 'connect', () => socket)
    const calls = []
    socket.write = message => {
      const method = parseXML(message.slice(0, -1)).attributes.name
      calls.push(method)
      socket.emit('data', `${replies[method]}\0`)
    }
    const control = createControl4()
    t.after(() => control.disconnect())
    const opening = control.connect({ host: 'director.local' })
    socket.emit('connect')
    await opening
    const step = control.stepVolume({ roomId: 22, direction: 'up' })
    await new Promise(setImmediate)
    if (reason === 'disconnect') control.disconnect()
    else socket.emit('close')
    const cancelled = assert.rejects(step, /cancelled|closed the connection/)
    const nextTurn = new Promise(resolve => setImmediate(resolve, false))
    assert.equal(await Promise.race([cancelled.then(() => true), nextTurn]), true)
    assert.deepEqual(calls, ['GetVersionInfo', 'GetItems', 'SendToDevice'])
  })
}

test('only named project macros run on the configured agent, and empty button programs are not reported as run', async () => {
  const state = escapeXML('<data><macros><macro><id>7</id><name>Input up</name></macro><macro><id>9</id></macro></macros></data>')
  const director = fakeDirector({
    ...replies,
    GetItems: replies.GetItems.replace('<subitems>', `<subitems>
      <item><id>312</id><type>9</type><devicedata><control>control4_agent_macros</control></devicedata><state>${state}</state></item>`),
    GetCodeItems: '<codeitems/>'
  })
  const control = createControl4({ createConnection: director.createConnection })
  const { macros } = await control.connect({ host: 'director.local' })
  assert.deepEqual(macros, [{ id: 7, name: 'Input up' }])
  await assert.rejects(control.pressButton(102), /no programmed actions/)
  await assert.rejects(control.runMacro(9), /not in this Control4 project/)
  await control.runMacro(7)
  assert.deepEqual(director.log.filter(([method]) => method === 'SendToDevice'), [['SendToDevice', 312, 'EXECUTE_MACRO', 'id', 'INTEGER', 7]])
})

test('the volume overview reads only visible rooms without loading or changing sources', async () => {
  const director = fakeDirector({
    ...replies,
    GetItems: replies.GetItems.replace('<subitems>', `<subitems>
      <item><id>17</id><type>8</type><name>Chapel</name></item>
      <item><id>20</id><type>8</type><name>AV Rack</name><state><room><RoomHidden>True</RoomHidden></room></state></item>`)
  })
  const control = createControl4({ createConnection: director.createConnection })
  await assert.rejects(control.getRoomStatuses(), /not connected/)
  await control.connect({ host: 'director.local' })
  director.log.length = 0
  const states = await control.getRoomStatuses()
  assert.deepEqual(states.map(({ id, status }) => [id, status.volume]), [[17, 60], [22, 60]])
  assert.deepEqual(director.log, [['GetVariablesByDevice', 17], ['GetVariablesByDevice', 22]])
})

test('a failed volume snapshot stops before requesting the remaining rooms', async () => {
  const director = fakeDirector({
    ...replies,
    GetItems: '<items><item><id>17</id><type>8</type></item><item><id>22</id><type>8</type></item></items>',
    GetVariablesByDevice: '<variables>'
  })
  const control = createControl4({ createConnection: director.createConnection })
  await control.connect({ host: 'director.local' })
  director.log.length = 0
  await assert.rejects(control.getRoomStatuses(), /Unclosed element/)
  assert.deepEqual(director.log, [['GetVariablesByDevice', 17]])
})

test('a configured IR key is scoped to its room and toggle mute follows the current volume endpoint', async () => {
  const data = {
    ...replies,
    GetItems: `<items><item><id>17</id><type>8</type></item><item><id>22</id><type>8</type><subitems>
      <item><id>52</id><type>6</type><devicedata><config><irsection><ircodes>
        <ircode><id>139</id><name>Mute Toggle</name><pattern>pulse</pattern></ircode>
      </ircodes></irsection></config></devicedata><subitems>
        <item><id>53</id><type>7</type><name>TV</name><devicedata><control>tv</control></devicedata></item>
      </subitems></item></subitems></item></items>`,
    GetVariablesByDevice: '<variables><variable name="CURRENT_VOLUME_DEVICE_ID">53</variable></variables>'
  }
  const director = fakeDirector(data)
  const control = createControl4({ createConnection: director.createConnection })
  await control.connect({ host: 'director.local' })
  assert.deepEqual((await control.getRoom(17)).remotes, [])
  const { remotes, status } = await control.getRoom(22)
  assert.deepEqual(remotes, [{ id: 52, name: 'TV', source: false, keys: [{ id: 139, name: 'Mute Toggle' }] }])
  assert.deepEqual(status.muteKey, { remoteId: 52, keyId: 139 })
  director.log.length = 0
  await assert.rejects(control.pressKey({ roomId: 17, ...status.muteKey }), /not available/)
  await assert.rejects(control.pressKey({ roomId: 22, remoteId: 52, keyId: 99 }), /not available/)
  assert.deepEqual(director.log, [])
  await control.pressKey({ roomId: 22, ...status.muteKey })
  assert.deepEqual(director.log[0], ['SendToDevice', 52, 'EMIT_CODE', 'ID', 'INTEGER', 139])
  data.GetVariablesByDevice = data.GetVariablesByDevice.replace('53', '99')
  assert.equal((await control.getRoom(22)).status.muteKey, undefined)
})

test('a shared player accepts only its advertised keys while active on the requested room path', async () => {
  const data = {
    ...replies,
    GetItems: replies.GetItems.replace('<name>Apple TV</name>', `<name>Player</name><devicedata><control>dvd</control><commands>
      <command><name>PLAY</name></command><command><name>NUMBER_1</name></command><command><name>START_CH_UP</name></command>
      <command><name>ON</name></command><command><name>OFF</name></command><command><name>INPUT_TOGGLE</name></command>
      <command><name>ROOM_OFF</name></command></commands></devicedata>`)
  }
  const director = fakeDirector(data)
  const control = createControl4({ createConnection: director.createConnection })
  await control.connect({ host: 'director.local' })
  const { remotes } = await control.getRoom(22)
  assert.deepEqual(remotes[0].keys.map(key => key.name), ['PLAY', 'NUMBER_1', 'ON', 'OFF', 'INPUT_TOGGLE'])
  const request = { roomId: 22, remoteId: remotes[0].id, keyId: remotes[0].keys[0].id }
  director.log.length = 0
  await assert.rejects(control.pressKey(request), /no longer active/)
  data.GetVariablesByDevice = '<variables><variable name="POWER_STATE">1</variable><variable name="CURRENT_VIDEO_DEVICE">40</variable></variables>'
  await control.pressKey(request)
  const power = { ...request, keyId: remotes[0].keys.find(key => key.name === 'OFF').id }
  await control.pressKey(power)
  data.GetVariablesByDevice = data.GetVariablesByDevice.replace('>1<', '>0<')
  await assert.rejects(control.pressKey(power), /no longer active/)
  assert.deepEqual(director.log.filter(([method]) => method === 'SendToDevice'), [['SendToDevice', 40, 'PLAY'], ['SendToDevice', 40, 'OFF']])
})

test('disconnecting closes the session and reconnecting replaces it', async () => {
  const director = fakeDirector()
  const control = createControl4({ createConnection: director.createConnection })
  await control.connect({ host: '192.168.1.20' })
  await control.connect({ host: '192.168.1.21' })
  assert.deepEqual(director.connections.map(connection => connection.isOpen), [false, true])
  control.disconnect()
  assert.equal(director.connections[1].isOpen, false)
  await assert.rejects(control.getRoom(22), /not connected/)
  await assert.rejects(control.pressButton(102), /not connected/)
})

test('shutdown cancels discovery immediately and status tracks the live socket without reconnecting', async () => {
  const director = fakeDirector()
  const control = createControl4({ createConnection: director.createConnection })
  assert.equal(control.connected, false)
  assert.equal(director.connections.length, 0)
  const pending = control.connect({ host: 'director.local' })
  assert.equal(control.connected, false)
  control.disconnect()
  assert.equal(director.connections[0].isOpen, false)
  await assert.rejects(pending, /cancelled/)
  assert.deepEqual(director.log, [])
  await control.connect({ host: 'director.local' })
  assert.equal(control.connected, true)
  director.connections[1].close()
  assert.equal(control.connected, false)
  assert.equal(director.connections.length, 2)
})

test('a failed connection is closed and leaves no session', async () => {
  const director = fakeDirector()
  const control = createControl4({
    createConnection: address => {
      const connection = director.createConnection(address)
      connection.call = async () => { throw new Error('The Control4 controller did not answer GetItems in time.') }
      return connection
    }
  })
  await assert.rejects(control.connect({ host: '192.168.1.20' }), /did not answer/)
  assert.equal(director.connections[0].isOpen, false)
  await assert.rejects(control.getRoom(22), /not connected/)
})

test('room power and volume commands validate input and wait for the status to settle', async () => {
  const director = fakeDirector()
  const waits = []
  const control = createControl4({ createConnection: director.createConnection, wait: async ms => waits.push(ms) })
  await control.connect({ host: '192.168.1.20' })
  director.log.length = 0
  await control.roomOff(22)
  await control.setMuted({ roomId: 22, muted: true })
  await control.setMuted({ roomId: 22, muted: false })
  const status = await control.setVolume({ roomId: 22, level: 35 })
  await control.stepVolume({ roomId: 22, direction: 'down' })
  assert.equal(status.volume, 60)
  assert.deepEqual(director.log.filter(entry => entry[0] === 'SendToDevice').map(entry => entry.slice(1).join()), [
    '22,ROOM_OFF', '22,MUTE_ON', '22,MUTE_OFF', '22,SET_VOLUME_LEVEL,LEVEL,INT,35', '22,PULSE_VOL_DOWN'
  ])
  assert.deepEqual(waits, [300, 300, 1500])
  assert.throws(() => control.setVolume({ roomId: 22, level: 101 }), /0 to 100/)
  assert.throws(() => control.setMuted({ roomId: 22, muted: 'yes' }), /mute/)
  assert.throws(() => control.stepVolume({ roomId: 22, direction: 'sideways' }), /up or down/)
  assert.throws(() => control.stepVolume({ roomId: 22, direction: 'constructor' }), /up or down/)
  await assert.rejects(control.roomOff(99), /not in this Control4 project/)
})
