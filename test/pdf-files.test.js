const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { createPDFFiles, MAX_PDF_BYTES } = require('../src/pdf-files')

function fixture(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(__dirname, '.pdf-files-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const admin = { role: 'admin' }
  const projector = { role: 'projector' }
  let selection = { canceled: false, filePaths: [] }
  let dialogCalls = 0
  const files = createPDFFiles({
    dialog: {
      async showOpenDialog(window, config) {
        dialogCalls++
        assert.equal(window, admin)
        assert.deepEqual(config.filters, [{ name: 'PDF', extensions: ['pdf'] }])
        assert.deepEqual(config.properties, ['openFile'])
        return selection
      }
    },
    getAdminWindow: () => admin,
    isAdminFrame: event => event === admin,
    isReaderFrame: event => event === admin || event === projector,
    translate: key => `localized:${key}`,
    logger: { error() {} },
    ...options
  })
  function write(name, contents = '%PDF-1.7\nfixture') {
    const filePath = path.join(directory, name)
    fs.writeFileSync(filePath, contents)
    return filePath
  }
  return {
    files, admin, projector, directory, write,
    select: filePath => { selection = { canceled: false, filePaths: [filePath] } },
    cancel: () => { selection = { canceled: true, filePaths: [] } },
    dialogCalls: () => dialogCalls
  }
}

function failed(key) {
  return { ok: false, error: `localized:pdf.${key}` }
}

test('selects canonical PDF paths and reads exact Uint8Array data for trusted readers', async t => {
  const f = fixture(t)
  const filePath = f.write('deck.PDF')
  f.select(filePath)
  assert.deepEqual(await f.files.choosePDF(f.admin), { ok: true, path: filePath, name: 'deck.PDF' })
  for (const sender of [f.admin, f.projector]) {
    const result = await f.files.readPDF(sender, filePath)
    assert.equal(result.ok, true)
    assert.equal(result.data.constructor, Uint8Array)
    assert.deepEqual(Buffer.from(result.data), fs.readFileSync(filePath))
  }
  f.cancel()
  assert.deepEqual(await f.files.choosePDF(f.admin), { ok: true, canceled: true })
})

test('guards selection and reads before opening dialogs or arbitrary filesystem paths', async t => {
  const f = fixture(t)
  const filePath = f.write('private.pdf')
  for (const sender of [f.projector, {}, null]) {
    assert.deepEqual(await f.files.choosePDF(sender), failed('notAuthorized'))
  }
  assert.equal(f.dialogCalls(), 0)
  for (const file of [filePath, '/nonexistent.pdf', null, {}, '../private.pdf']) {
    assert.deepEqual(await f.files.readPDF(f.admin, file), failed('notAuthorized'))
  }
  f.select(filePath)
  await f.files.choosePDF(f.admin)
  assert.deepEqual(await f.files.readPDF({}, filePath), failed('notAuthorized'))
})

test('rejects wrong extensions, invalid headers, directories, missing and oversized files', async t => {
  const f = fixture(t)
  const invalid = [
    [f.write('deck.txt'), 'invalidFile'],
    [f.write('deck.pdf', 'not a PDF'), 'invalidFile'],
    [f.write('short.pdf', '%PDF'), 'invalidFile'],
    [f.write('high-bit.pdf', Buffer.from([0xa5, 0x50, 0x44, 0x46, 0x2d])), 'invalidFile'],
    [path.join(f.directory, 'missing.pdf'), 'missingFile']
  ]
  const directory = path.join(f.directory, 'folder.pdf')
  fs.mkdirSync(directory)
  invalid.push([directory, 'invalidFile'])
  const oversized = f.write('large.pdf')
  fs.truncateSync(oversized, MAX_PDF_BYTES + 1)
  invalid.push([oversized, 'tooLarge'])
  for (const [filePath, key] of invalid) {
    f.select(filePath)
    assert.deepEqual(await f.files.choosePDF(f.admin), failed(key))
    assert.deepEqual(await f.files.readPDF(f.admin, filePath), failed('notAuthorized'))
  }
})

test('validates signature, size, and existence again for each authorized read', async t => {
  const f = fixture(t)
  const filePath = f.write('deck.pdf')
  f.select(filePath)
  await f.files.choosePDF(f.admin)
  fs.writeFileSync(filePath, 'invalid')
  assert.deepEqual(await f.files.readPDF(f.projector, filePath), failed('invalidFile'))
  fs.writeFileSync(filePath, '%PDF-1.7')
  fs.truncateSync(filePath, MAX_PDF_BYTES + 1)
  assert.deepEqual(await f.files.readPDF(f.admin, filePath), failed('tooLarge'))
  fs.unlinkSync(filePath)
  assert.deepEqual(await f.files.readPDF(f.admin, filePath), failed('missingFile'))
})

test('symlink selection authorizes its canonical target, never its alias or replacement target', async t => {
  const f = fixture(t)
  const target = f.write('target.pdf')
  const alias = path.join(f.directory, 'alias.pdf')
  fs.symlinkSync(target, alias)
  f.select(alias)
  assert.deepEqual(await f.files.choosePDF(f.admin), { ok: true, path: target, name: 'target.pdf' })
  assert.deepEqual(await f.files.readPDF(f.admin, alias), failed('notAuthorized'))
  const privateFile = f.write('private.pdf')
  fs.unlinkSync(target)
  fs.symlinkSync(privateFile, target)
  assert.deepEqual(await f.files.readPDF(f.admin, target), failed('notAuthorized'))
  assert.deepEqual(await f.files.readPDF(f.admin, privateFile), failed('notAuthorized'))
})

test('rejects a symlink replacement of an authorized parent directory', async t => {
  const f = fixture(t)
  const selectedDirectory = path.join(f.directory, 'selected')
  const privateDirectory = path.join(f.directory, 'private')
  fs.mkdirSync(selectedDirectory)
  fs.mkdirSync(privateDirectory)
  const filePath = f.write('selected/deck.pdf')
  f.write('private/deck.pdf')
  f.select(filePath)
  await f.files.choosePDF(f.admin)
  fs.renameSync(selectedDirectory, path.join(f.directory, 'old-selected'))
  fs.symlinkSync(privateDirectory, selectedDirectory)
  assert.deepEqual(await f.files.readPDF(f.projector, filePath), failed('notAuthorized'))
})

test('does not read data from an opened handle that no longer matches the authorized path', async t => {
  let readCalls = 0
  let closed = false
  const f = fixture(t, {
    fileSystem: {
      promises: {
        realpath: async filePath => filePath,
        stat: async () => ({ dev: 1, ino: 2 }),
        open: async () => ({
          stat: async () => ({ dev: 1, ino: 1 }),
          read: async () => { readCalls++ },
          close: async () => { closed = true }
        })
      }
    }
  })
  const filePath = path.join(f.directory, 'deck.pdf')
  await f.files.authorizePersistedReference(filePath)
  assert.deepEqual(await f.files.readPDF(f.projector, filePath), failed('notAuthorized'))
  assert.equal(readCalls, 0)
  assert.equal(closed, true)
})

test('authorizes only the explicit trusted persisted reference', async t => {
  const f = fixture(t)
  const persisted = f.write('restored.pdf')
  const other = f.write('other.pdf')
  assert.equal((await f.files.authorizePersistedReference(persisted)).ok, true)
  assert.equal((await f.files.readPDF(f.projector, persisted)).ok, true)
  assert.deepEqual(await f.files.readPDF(f.admin, other), failed('notAuthorized'))
})

test('trusted persisted references report missing, invalid and oversized files when read', async t => {
  const f = fixture(t)
  const missing = path.join(f.directory, 'missing.pdf')
  const invalid = f.write('invalid.pdf', 'not PDF')
  const large = f.write('large.pdf')
  fs.truncateSync(large, MAX_PDF_BYTES + 1)
  for (const [filePath, error] of [[missing, 'missingFile'], [invalid, 'invalidFile'], [large, 'tooLarge']]) {
    assert.equal((await f.files.authorizePersistedReference(filePath)).ok, true)
    assert.deepEqual(await f.files.readPDF(f.projector, filePath), failed(error))
  }
})

test('reports dialog, read and handle-close resource failures explicitly', async t => {
  const f = fixture(t, { dialog: { showOpenDialog: async () => { throw new Error('dialog unavailable') } } })
  assert.deepEqual(await f.files.choosePDF(f.admin), failed('chooseFailed'))
  const filePath = f.write('deck.pdf')
  let failRead = false
  let failClose = false
  let closed = 0
  const failing = fixture(t, {
    fileSystem: {
      promises: {
        realpath: fs.promises.realpath, stat: fs.promises.stat,
        async open(...args) {
          const handle = await fs.promises.open(...args)
          return {
            stat: () => handle.stat(),
            read: (...readArgs) => {
              if (failRead) throw new Error('read failed')
              return handle.read(...readArgs)
            },
            async close() {
              closed++
              await handle.close()
              if (failClose) throw new Error('close failed')
            }
          }
        }
      }
    }
  })
  failing.select(filePath)
  await failing.files.choosePDF(failing.admin)
  failRead = true
  assert.deepEqual(await failing.files.readPDF(failing.admin, filePath), failed('readFailed'))
  assert.equal(closed, 2)
  failRead = false
  failClose = true
  assert.deepEqual(await failing.files.readPDF(failing.admin, filePath), failed('readFailed'))
  assert.equal(closed, 3)
})
