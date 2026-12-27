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

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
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

test('PDF read queue admits only 16 waiting requests and recovers after overflow', { timeout: 5000 }, async t => {
  const gate = deferred()
  const started = deferred()
  let opens = 0
  const fileSystem = { promises: {
    realpath: fs.promises.realpath, stat: fs.promises.stat,
    async open(...args) {
      const handle = await fs.promises.open(...args)
      if (++opens === 1) { started.resolve(); await gate.promise }
      return handle
    }
  } }
  const f = fixture(t, { fileSystem })
  const file = f.write('queued.pdf')
  await f.files.authorizePersistedReference(file)
  const first = f.files.readPDF(f.admin, file)
  await started.promise
  const queued = Array.from({ length: 16 }, () => f.files.readPDF(f.admin, file))
  try {
    assert.deepEqual(await f.files.readPDF(f.admin, file), failed('readFailed'))
    assert.equal(opens, 1)
  } finally {
    gate.resolve()
    assert.ok((await Promise.all([first, ...queued])).every(result => result.ok))
  }
  assert.equal((await f.files.readPDF(f.admin, file)).ok, true)
  assert.equal(opens, 18)
})

test('serializes overlapping full reads across instances without sharing their data', { timeout: 5000 }, async t => {
  const gates = Array.from({ length: 3 }, deferred)
  const started = Array.from({ length: 3 }, deferred)
  let count = 0
  let active = 0
  let peak = 0
  const fileSystem = {
    promises: {
      realpath: fs.promises.realpath, stat: fs.promises.stat,
      async open(...args) {
        const handle = await fs.promises.open(...args)
        let fullRead = false
        return {
          stat: () => handle.stat(),
          async read(buffer, offset, length, position) {
            if (length > 5 && !fullRead) {
              const index = count++
              fullRead = true
              peak = Math.max(peak, ++active)
              started[index].resolve()
              await gates[index].promise
            }
            return handle.read(buffer, offset, length, position)
          },
          async close() {
            try {
              await handle.close()
            } finally {
              if (fullRead) active--
            }
          }
        }
      }
    }
  }
  const first = fixture(t, { fileSystem })
  const second = fixture(t, { fileSystem })
  const filePath = first.write('deck.pdf')
  await first.files.authorizePersistedReference(filePath)
  await second.files.authorizePersistedReference(filePath)
  const reads = [
    first.files.readPDF(first.admin, filePath),
    first.files.readPDF(first.projector, filePath),
    second.files.readPDF(second.admin, filePath)
  ]
  await started[0].promise
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(count, 1)
  assert.equal((await first.files.validatePDF(first.admin, filePath)).ok, true)
  assert.deepEqual(await first.files.readPDF({}, filePath), failed('notAuthorized'))
  for (let i = 0; i < gates.length; i++) {
    assert.equal(count, i + 1)
    gates[i].resolve()
    if (i < gates.length - 1) await started[i + 1].promise
  }
  const results = await Promise.all(reads)
  assert.equal(peak, 1)
  assert.equal(active, 0)
  for (const result of results) {
    assert.equal(result.ok, true)
    assert.deepEqual(Buffer.from(result.data), fs.readFileSync(filePath))
  }
  assert.notStrictEqual(results[0].data, results[1].data)
  assert.notStrictEqual(results[1].data, results[2].data)
  results[0].data[0] = 0
  assert.equal(results[1].data[0], '%'.charCodeAt(0))
})

test('failed reads and cleanup release the next queued read', { timeout: 5000 }, async t => {
  for (const mode of ['read', 'close', 'rejection']) {
    const gate = deferred()
    const started = deferred()
    let opens = 0
    let closes = 0
    const fileSystem = {
      promises: {
        realpath: fs.promises.realpath, stat: fs.promises.stat,
        async open(...args) {
          const handle = await fs.promises.open(...args)
          const first = ++opens === 1
          return {
            stat: () => handle.stat(),
            async read(buffer, offset, length, position) {
              if (first && length > 5) {
                started.resolve()
                await gate.promise
                if (mode !== 'close') throw new Error('read failure')
              }
              return handle.read(buffer, offset, length, position)
            },
            async close() {
              await handle.close()
              closes++
              if (first && mode === 'close') throw new Error('close failure')
            }
          }
        }
      }
    }
    const f = fixture(t, {
      fileSystem,
      logger: { error() { if (mode === 'rejection') throw new Error('logger failure') } }
    })
    const filePath = f.write(`${mode}.pdf`)
    await f.files.authorizePersistedReference(filePath)
    const first = f.files.readPDF(f.admin, filePath)
    await started.promise
    const second = f.files.readPDF(f.projector, filePath)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(opens, 1)
    gate.resolve()
    if (mode === 'rejection') await assert.rejects(first, /logger failure/)
    else assert.deepEqual(await first, failed('readFailed'))
    assert.equal((await second).ok, true)
    assert.equal(opens, 2)
    assert.equal(closes, 2)
  }
})

test('a queued read inspects the file after the preceding read completes', { timeout: 5000 }, async t => {
  const gate = deferred()
  const started = deferred()
  let blocked = false
  const f = fixture(t, {
    fileSystem: {
      promises: {
        realpath: fs.promises.realpath, stat: fs.promises.stat,
        async open(...args) {
          const handle = await fs.promises.open(...args)
          return {
            stat: () => handle.stat(),
            async read(buffer, offset, length, position) {
              if (!blocked && length > 5) {
                blocked = true
                started.resolve()
                await gate.promise
              }
              return handle.read(buffer, offset, length, position)
            },
            close: () => handle.close()
          }
        }
      }
    }
  })
  const firstPath = f.write('first.pdf')
  const secondPath = f.write('second.pdf')
  await f.files.authorizePersistedReference(firstPath)
  await f.files.authorizePersistedReference(secondPath)
  const first = f.files.readPDF(f.admin, firstPath)
  await started.promise
  const second = f.files.readPDF(f.projector, secondPath)
  fs.writeFileSync(secondPath, 'invalid PDF')
  gate.resolve()
  assert.equal((await first).ok, true)
  assert.deepEqual(await second, failed('invalidFile'))
})

test('a timed-out queued read fails without opening later or blocking future reads', { timeout: 5000 }, async t => {
  const gate = deferred()
  const started = deferred()
  let opens = 0
  const f = fixture(t, {
    fileSystem: {
      promises: {
        realpath: fs.promises.realpath, stat: fs.promises.stat,
        async open(...args) {
          const handle = await fs.promises.open(...args)
          const first = ++opens === 1
          return {
            stat: () => handle.stat(),
            async read(buffer, offset, length, position) {
              if (first && length > 5) {
                started.resolve()
                await gate.promise
              }
              return handle.read(buffer, offset, length, position)
            },
            close: () => handle.close()
          }
        }
      }
    }
  })
  const filePath = f.write('deck.pdf')
  await f.files.authorizePersistedReference(filePath)
  const first = f.files.readPDF(f.admin, filePath)
  await started.promise
  const setTimeoutOriginal = global.setTimeout
  let timedOut
  try {
    global.setTimeout = (callback, delay, ...args) =>
      setTimeoutOriginal(callback, delay === 30_000 ? 5 : delay, ...args)
    timedOut = f.files.readPDF(f.projector, filePath)
  } finally {
    global.setTimeout = setTimeoutOriginal
  }
  assert.deepEqual(await timedOut, failed('readFailed'))
  assert.equal(opens, 1)
  const next = f.files.readPDF(f.admin, filePath)
  gate.resolve()
  assert.equal((await first).ok, true)
  assert.equal((await next).ok, true)
  assert.equal(opens, 2)
})

test('full reads still reject changed files and changed document headers', async t => {
  for (const mode of ['timestamp', 'size', 'header']) {
    let stats = 0
    const f = fixture(t, {
      fileSystem: {
        promises: {
          realpath: fs.promises.realpath, stat: fs.promises.stat,
          async open(...args) {
            const handle = await fs.promises.open(...args)
            return {
              async stat() {
                const stat = await handle.stat()
                if (++stats === 2 && mode !== 'header') {
                  return {
                    size: mode === 'size' ? MAX_PDF_BYTES + 1 : stat.size,
                    mtimeMs: stat.mtimeMs + 1,
                    ctimeMs: stat.ctimeMs
                  }
                }
                return stat
              },
              async read(buffer, offset, length, position) {
                const result = await handle.read(buffer, offset, length, position)
                if (mode === 'header' && length > 5) buffer[0] = 0
                return result
              },
              close: () => handle.close()
            }
          }
        }
      }
    })
    const filePath = f.write(`${mode}.pdf`)
    await f.files.authorizePersistedReference(filePath)
    assert.deepEqual(await f.files.readPDF(f.admin, filePath),
      failed(mode === 'size' ? 'tooLarge' : 'invalidFile'))
  }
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

test('large PDFs open with a header check and are then read in verified ranges', async t => {
  const f = fixture(t)
  const body = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(3 * 1024 * 1024, 7)])
  const filePath = f.write('big.pdf', body)
  f.select(filePath)
  await f.files.choosePDF(f.admin)
  const opened = await f.files.openPDF(f.projector, filePath)
  assert.equal(opened.ok, true)
  assert.equal(opened.size, body.length)
  assert.equal(opened.initialData.length, 1024 * 1024)
  assert.deepEqual(Buffer.from(opened.initialData.subarray(0, 5)), Buffer.from('%PDF-'))
  const range = await f.files.readPDFRange(f.admin, filePath, 2 * 1024 * 1024, 3 * 1024 * 1024)
  assert.equal(range.ok, true)
  assert.ok(Buffer.from(range.data).equals(body.subarray(2 * 1024 * 1024, 3 * 1024 * 1024)))
  // The final range may stop at the end of the file; anything past it is refused.
  assert.equal((await f.files.readPDFRange(f.admin, filePath, body.length - 10, body.length)).ok, true)
  for (const [begin, end] of [[-1, 5], [5, 5], [0, body.length + 1], [0, 8 * 1024 * 1024 + 1], [1.5, 9], ['0', 9]]) {
    assert.deepEqual(await f.files.readPDFRange(f.admin, filePath, begin, end), failed('invalidFile'), `${begin}-${end}`)
  }
})

test('range reads require an authorised path, a trusted reader and an unchanged file', async t => {
  const f = fixture(t)
  const filePath = f.write('moving.pdf', Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(4096, 1)]))
  assert.deepEqual(await f.files.openPDF(f.admin, filePath), failed('notAuthorized'))
  assert.deepEqual(await f.files.readPDFRange(f.admin, filePath, 0, 10), failed('notAuthorized'))
  f.select(filePath)
  await f.files.choosePDF(f.admin)
  assert.deepEqual(await f.files.openPDF({ role: 'other' }, filePath), failed('notAuthorized'))
  assert.deepEqual(await f.files.readPDFRange({ role: 'other' }, filePath, 0, 10), failed('notAuthorized'))
  // Reading before opening, or after the file changed, never returns bytes.
  assert.deepEqual(await f.files.readPDFRange(f.admin, filePath, 0, 10), failed('invalidFile'))
  assert.equal((await f.files.openPDF(f.admin, filePath)).ok, true)
  assert.equal((await f.files.readPDFRange(f.admin, filePath, 0, 10)).ok, true)
  fs.appendFileSync(filePath, 'extra')
  assert.deepEqual(await f.files.readPDFRange(f.admin, filePath, 0, 10), failed('invalidFile'))
  // A file whose header is not %PDF- is refused when opening.
  const fake = f.write('fake.pdf', 'not a pdf at all')
  f.select(fake)
  assert.deepEqual(await f.files.choosePDF(f.admin), failed('invalidFile'))
})
