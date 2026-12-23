const test = require('node:test')
const assert = require('node:assert/strict')
const { parseXML, escapeXML } = require('../src/integrations/control4/xml')
const { readProject, readSources, readRoomStatus, readVersion, readButtonProgram } = require('../src/integrations/control4/project')

const roomState = hidden => escapeXML(`<RoomDeviceData><RoomHidden>${hidden}</RoomHidden><OrderedWatchList/></RoomDeviceData>`)
const buttons = escapeXML(`<screens><screen roomid="0"><id>1</id><name>Scenes</name><buttons>
  <button><id>102</id><name>Friday Night</name></button><button><id>112</id><name>All Off</name></button></buttons></screen>
  <screen roomid="17"><id>2</id><name>Chapel Projector</name><buttons><button><id>17202</id><name>Input Up</name></button></buttons></screen></screens>`)

const items = parseXML(`<c4soap name="GetItems" result="1"><systemitems><item><id>1</id><name>Church</name><type>1</type><subitems>
  <item><id>17</id><name>Chapel</name><type>8</type><state>${roomState('False')}</state><subitems>
    <item><id>298</id><name>Chapel PC</name><type>7</type></item>
    <item><id>284</id><name>Chapel Microphones</name><type>7</type></item></subitems></item>
  <item><id>20</id><name>AV Rack</name><type>8</type><state>${roomState('True')}</state></item>
  <item><id>22</id><name>1F Room 2</name><type>8</type></item>
  <item><id>100114</id><name>Media Scenes</name><type>9</type><devicedata><control>control4_agent_audioscenes</control></devicedata></item>
  <item><id>100111</id><name>Custom Buttons</name><type>9</type><state>${buttons}</state><devicedata><control>control4_agent_custombuttons</control></devicedata></item>
  <item><name>Off</name></item></subitems></item></systemitems></c4soap>`)

test('reads visible rooms and custom buttons from the project', () => {
  const project = readProject(items)
  assert.deepEqual(project.rooms, [{ id: 17, name: 'Chapel' }, { id: 22, name: '1F Room 2' }])
  assert.equal(project.buttonsAgentId, 100111)
  assert.deepEqual(project.buttons, [
    { id: 102, name: 'Friday Night', screen: 'Scenes', roomId: null, room: null },
    { id: 112, name: 'All Off', screen: 'Scenes', roomId: null, room: null },
    { id: 17202, name: 'Input Up', screen: 'Chapel Projector', roomId: 17, room: 'Chapel' }
  ])
  const sources = parseXML(`<c4soap name="SendToDevice" result="1"><sources>
    <source><id>298</id><type>HDMI</type></source><source><id>4294966298</id><type>SPECIAL_AUDIO</type></source>
    <source><id>284</id><type>STEREO</type></source><source><id>298</id><type>HDMI</type></source></sources></c4soap>`)
  assert.deepEqual(readSources(sources, project.names), [{ id: 298, name: 'Chapel PC' }, { id: 284, name: 'Chapel Microphones' }])
  assert.deepEqual(readProject(parseXML('<c4soap name="GetItems" result="1"/>')), {
    rooms: [], remotes: [], buttons: [], buttonsAgentId: null, macros: [], macrosAgentId: null, names: new Map()
  })
})

test('unreadable room state is not treated as a visible room with no state', () => {
  const project = parseXML('<items><item><id>5</id><type>8</type><state>&lt;room&gt;</state></item></items>')
  assert.throws(() => readProject(project), /Unreadable Control4 state for project item 5: Unclosed element/)
})

test('only configured AV remotes are offered, not generic keys for passive or hidden inputs', () => {
  const driver = (id, proxy, config) => `<item><id>${id}</id><type>6</type><devicedata><config>${config}</config></devicedata>
    <subitems><item><id>${id + 1}</id><type>7</type><name>${proxy}</name><devicedata><control>${proxy}</control>
      <commands><command><name>PLAY</name></command></commands></devicedata></item></subitems></item>`
  const ir = '<irsection><ircodes><ircode><id>30</id><name>Input</name><pattern>pulse</pattern></ircode></ircodes></irsection>'
  const receiver = `<commands><command><name>ENHANCER OFF</name></command>
    <command><name>SCENE TV</name><params><param/></params></command><command><name>RESET</name></command></commands>`
  const project = readProject(parseXML(`<items>
    <item><id>17</id><type>8</type><subitems>
      ${driver(30, 'tv', ir)}${driver(32, 'dvd', '<irsection><ircodes/></irsection>')}
      ${driver(34, 'receiver', receiver)}${driver(36, 'controller', ir)}
    </subitems></item>
    <item><id>20</id><type>8</type><state>${roomState('True')}</state><subitems>${driver(40, 'tv', ir)}</subitems></item>
  </items>`))
  assert.deepEqual(project.remotes.map(remote => [remote.id, remote.keys.map(key => key.name)]), [
    [30, ['Input']], [34, ['ENHANCER OFF']], [35, ['PLAY']]
  ])
})

test('reads room status and the Director version', () => {
  const variable = (name, value) => `<variable deviceid="22" name="${name}">${value}</variable>`
  const status = parseXML(`<c4soap name="GetVariablesByDevice" result="1"><variables>${[
    variable('POWER_STATE', 1), variable('CURRENT_VIDEO_DEVICE', 298), variable('CURRENT_AUDIO_DEVICE', 0),
    variable('CURRENT_VOLUME', 35), variable('IS_MUTED', 1), variable('HAS_DISCRETE_VOLUME', 1), variable('HAS_DISCRETE_MUTE', 0)
  ].join('')}</variables></c4soap>`)
  assert.deepEqual(readRoomStatus(status), { on: true, videoId: 298, audioId: null, volumeDeviceId: null, volume: 35, muted: true, discreteVolume: true, discreteMute: false, linked: false })
  const linked = readRoomStatus(parseXML(`<variables>${variable('CURRENT_VOLUME', -1)}${variable('MUTE_IS_LINKED', 1)}</variables>`))
  assert.equal(linked.volume, null)
  assert.equal(linked.linked, true)
  assert.equal(readRoomStatus(parseXML(`<variables>${variable('CURRENT_VOLUME', 0)}</variables>`)).volume, 0)
  const version = parseXML('<c4soap name="GetVersionInfo" result="1"><versions><version name="Navigator" version="1"/><version name="Director" version="2.9.0.528365-res"/></versions></c4soap>')
  assert.equal(readVersion(version), '2.9.0.528365-res')
})

const command = (id, device, name, params = '') => `<codeitem><id>${id}</id><device>${device}</device><type>1</type><display>x</display>
  <cmdcond><devicecommand><command>${name}</command><params>${params}</params></devicecommand></cmdcond><creator>0</creator></codeitem>`
const program = body => parseXML(`<c4soap name="GetCodeItems" result="1"><codeitems><codeitem><id>0</id><device>0</device><type>1</type>
  <subitems>${body}</subitems></codeitem></codeitems></c4soap>`)

test('reads a custom button program as device commands and delays', () => {
  const select = '<param><name>deviceid</name><value type="INT"><static>298</static></value></param>'
  const delay = '<param><name>time</name><value type="INT"><static>5000</static></value></param>'
  assert.deepEqual(readButtonProgram(program(`${command(18, 17, 'SELECT_VIDEO_DEVICE', select)}${command(8, 100000, 'DELAY', delay)}${command(1, 22, 'ROOM_OFF')}`)), [
    { deviceId: 17, command: 'SELECT_VIDEO_DEVICE', data: `<devicecommand><command>SELECT_VIDEO_DEVICE</command><params>${select}</params></devicecommand>` },
    { delay: 5000 },
    { deviceId: 22, command: 'ROOM_OFF', data: '<devicecommand><command>ROOM_OFF</command><params></params></devicecommand>' }
  ])
  assert.deepEqual(readButtonProgram(parseXML('<c4soap name="GetCodeItems" result="1"><codeitems>\n</codeitems></c4soap>')), [])
})

test('refuses button programs with conditionals, loops or unusual delays', () => {
  const conditional = command(2, 17, 'ROOM_OFF').replace('<type>1</type>', '<type>2</type>')
  const nested = command(3, 17, 'ROOM_OFF').replace('<creator>', `<subitems>${command(4, 17, 'ROOM_OFF')}</subitems><creator>`)
  const longDelay = command(5, 100000, 'DELAY', '<param><name>time</name><value type="INT"><static>600000</static></value></param>')
  for (const body of [conditional, nested, longDelay, command(6, 0, 'ROOM_OFF')]) {
    assert.throws(() => readButtonProgram(program(body)), /cannot run/)
  }
})

test('rejects an incomplete button step before returning any commands but allows a zero delay', () => {
  const first = command(1, 17, 'ROOM_OFF')
  const delay = time => command(2, 100000, 'DELAY', `<param><name>time</name><value><static>${time}</static></value></param>`)
  assert.deepEqual(readButtonProgram(program(delay('0'))), [{ delay: 0 }])
  for (const step of [
    delay(' '), delay('1.5'), delay('-1'), delay('5').replaceAll('static', 'variable'),
    delay('5').replace('<static>', '<variable>3</variable><static>'),
    command(2, 17, ''), first.replace('<command>ROOM_OFF</command>', ''),
    first.replace('</cmdcond>', '<devicecommand/></cmdcond>'), '<unknown/>', 'unreadable step'
  ]) {
    assert.throws(() => readButtonProgram(program(first + step)), /cannot run/)
  }
})
