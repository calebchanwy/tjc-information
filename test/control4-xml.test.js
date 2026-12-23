const test = require('node:test')
const assert = require('node:assert/strict')
const { escapeXML, parseXML, serializeXML, child, childText, children, descendants } = require('../src/integrations/control4/xml')

test('reads Director replies with attributes, entities, CDATA and nesting', () => {
  const root = parseXML(`<?xml version="1.0"?><!-- reply --><c4soap name="GetItems" result='1'>
    <items><item><id>10</id><name>Main &amp; Hall &#x4E3B;</name><state>&lt;RoomDeviceData/&gt;</state></item>
    <item><id>11</id><name><![CDATA[Side <Room>]]></name><empty/></item></items></c4soap>`)
  assert.equal(root.name, 'c4soap')
  assert.deepEqual(root.attributes, { name: 'GetItems', result: '1' })
  const items = children(child(root, 'items'), 'item')
  assert.deepEqual(items.map(item => childText(item, 'name')), ['Main & Hall 主', 'Side <Room>'])
  assert.equal(childText(items[0], 'state'), '<RoomDeviceData/>')
  assert.equal([...descendants(root, 'id')].length, 2)
  assert.equal(escapeXML(`<a b="c">&'`), '&lt;a b=&quot;c&quot;&gt;&amp;&apos;')
  assert.ok(serializeXML(child(root, 'items')).startsWith('<items><item><id>10</id><name>Main &amp; Hall 主</name><state>&lt;RoomDeviceData/&gt;</state>'))
})

test('rejects malformed XML and entity declarations', () => {
  for (const xml of [
    '', 'text', '<a>', '<a></b>', '<a><b></a></b>', '<a/><b/>', '<a x=1/>', '<a>&unknown;</a>',
    '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>', '<a><![CDATA[x</a>', `${'<a>'.repeat(300)}${'</a>'.repeat(300)}`
  ]) {
    assert.throws(() => parseXML(xml), Error, xml.slice(0, 40))
  }
})
