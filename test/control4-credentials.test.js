const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createControl4Credentials } = require('../src/control4-credentials')

function setup(t, overrides = {}, platform = 'darwin') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'control4-credentials-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const safeStorage = {
    isAsyncEncryptionAvailable: async () => true,
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async value => Buffer.from(value).reverse(),
    decryptStringAsync: async value => ({ result: Buffer.from(value).reverse().toString(), shouldReEncrypt: false }),
    encryptString: value => Buffer.from(value).reverse(),
    decryptString: value => Buffer.from(value).reverse().toString(),
    ...overrides
  }
  return { directory, store: createControl4Credentials({ directory, safeStorage, platform }) }
}

test('credentials are encrypted separately from settings and can be forgotten', async t => {
  const { directory, store } = setup(t)
  assert.equal(await store.load(), null)
  await store.save({ username: 'user@example.com', password: 'secret' })
  const bytes = fs.readFileSync(path.join(directory, 'control4-credentials'))
  assert.equal(bytes.includes('secret'), false)
  assert.equal(bytes.includes('user@example.com'), false)
  assert.deepEqual(await store.load(), { username: 'user@example.com', password: 'secret' })
  assert.equal(fs.statSync(path.join(directory, 'control4-credentials')).mode & 0o777, 0o600)
  store.forget()
  assert.equal(await store.load(), null)
})

test('unavailable and Linux basic-text storage never save credentials', async t => {
  for (const [platform, overrides] of [
    ['darwin', { isAsyncEncryptionAvailable: async () => false }],
    ['linux', { isEncryptionAvailable: () => false }],
    ['linux', { getSelectedStorageBackend: () => 'basic_text' }],
    ['linux', { getSelectedStorageBackend: () => 'unknown' }]
  ]) {
    const { directory, store } = setup(t, overrides, platform)
    await assert.rejects(store.save({ username: 'name', password: 'secret' }), /unavailable/)
    assert.deepEqual(fs.readdirSync(directory), [])
  }
})

test('Linux retains the protected backend for save and restore', async t => {
  const { store } = setup(t, {}, 'linux')
  await store.save({ username: 'name', password: 'secret' })
  assert.deepEqual(await store.load(), { username: 'name', password: 'secret' })
})

test('unreadable saved credentials can still be forgotten', async t => {
  const { directory, store } = setup(t, { decryptStringAsync: async () => { throw new Error('private data') } })
  fs.writeFileSync(path.join(directory, 'control4-credentials'), 'invalid')
  await assert.rejects(store.load(), error => /Could not read/.test(error.message) && !error.message.includes('private data'))
  store.forget()
  assert.equal(await store.load(), null)
})

test('credentials are re-encrypted when the operating system rotates its key', async t => {
  let reencrypt = false
  let writes = 0
  const { store } = setup(t, {
    decryptStringAsync: async value => ({ result: Buffer.from(value).reverse().toString(), shouldReEncrypt: reencrypt }),
    encryptStringAsync: async value => { writes++; return Buffer.from(value).reverse() }
  })
  await store.save({ username: 'name', password: 'secret' })
  reencrypt = true
  assert.deepEqual(await store.load(), { username: 'name', password: 'secret' })
  assert.equal(writes, 2)
})
