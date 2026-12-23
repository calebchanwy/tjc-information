const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { initRemoteControl } = require('../src/remote/settings.mjs')

test('Extended Settings connects live controls but waits for explicit enablement before pairing', async t => {
  const elements = new Map()
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      hidden: false, disabled: true, listeners: {}, children: [], classList: { add() {}, remove() {} },
      addEventListener(event, callback) { this.listeners[event] = callback },
      replaceChildren() { this.children = [] }, appendChild(node) { this.children.push(node) }
    })
    return elements.get(id)
  }
  const toggles = []
  let fail = false
  let onRequest
  const replies = []
  get('integration-settings').insertAdjacentHTML = (position, html) => {
    assert.equal(position, 'afterend')
    assert.match(html, /id="remote-settings"/)
  }
  const state = { slides: [], busy: false }
  await initRemoteControl({ getState: () => state }, {
    fetch: async file => new Response(fs.readFileSync(path.join(__dirname, '../src', file))),
    document: {
      getElementById: get, addEventListener() {},
      createElement: () => ({ children: [], appendChild(node) { this.children.push(node) } })
    },
    I18n: {
      addPhrases() {}, apply() {},
      setText: (node, key) => { node.text = key }, setPlainText: (node, text) => { node.text = text },
      t: (key, params) => params?.url || key
    },
    electronAPI: {
      onRemoteRequest: listener => { onRequest = listener },
      replyRemoteRequest: async (id, result) => replies.push([id, result]),
      getRemoteControlStatus: async () => ({ ok: true, enabled: false }),
      setRemoteControlEnabled: async enabled => {
        toggles.push(enabled)
        return fail ? { ok: false, error: 'Port unavailable' }
          : {
            ok: true, enabled, code: enabled ? '123456' : '', urls: enabled ? ['http://192.168.1.1:1234'] : [],
            qrCodes: enabled ? [{ url: 'http://192.168.1.1:1234', image: 'data:image/png;base64,qr' }] : []
          }
      }
    }
  })
  assert.deepEqual(toggles, [])
  assert.equal(get('remote-connection').hidden, true)
  await get('remote-enable').listeners.click()
  assert.deepEqual(toggles, [true])
  assert.equal(get('remote-code').textContent, '123456')
  const address = get('remote-addresses').children[0]
  assert.equal(address.children[0].textContent, 'http://192.168.1.1:1234')
  assert.equal(address.children[1].src, 'data:image/png;base64,qr')
  assert.equal(address.children[1].alt, 'http://192.168.1.1:1234')
  assert.equal(address.children[1].width, 240)
  assert.equal(get('remote-enable').hidden, true)
  await onRequest({ id: 42, action: 'state' })
  assert.deepEqual(replies, [[42, { ok: true, data: state }]])
  await get('remote-disable').listeners.click()
  assert.deepEqual(toggles, [true, false])
  assert.equal(get('remote-connection').hidden, true)
  assert.equal(get('remote-code').textContent, '')
  assert.equal(get('remote-addresses').children.length, 0)
  t.mock.method(console, 'error', () => {})
  fail = true
  await get('remote-enable').listeners.click()
  assert.equal(get('remote-status').text, 'Port unavailable')
  assert.equal(get('remote-connection').hidden, true)
  assert.equal(get('remote-enable').disabled, false)
})
