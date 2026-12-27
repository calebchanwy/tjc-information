const fs = require('node:fs')
const path = require('node:path')

const MAX_PDF_BYTES = 100 * 1024 * 1024
// Large PDFs are read in pieces so each window holds only the pages it needs, not the whole file.
const RANGE_CHUNK_BYTES = 1024 * 1024
const MAX_RANGE_BYTES = 8 * 1024 * 1024
const READ_QUEUE_TIMEOUT_MS = 30_000
const MAX_PENDING_READS = 16

// Hold the slot through handle cleanup; each caller still performs its own inspection.
let readActive = false
const pendingReads = []

async function runRead(task) {
  readActive = true
  try {
    task.resolve(await task.read())
  } catch (error) {
    task.reject(error)
  } finally {
    const next = pendingReads.shift()
    if (next) {
      clearTimeout(next.timer)
      runRead(next)
    } else {
      readActive = false
    }
  }
}

function serializeRead(read, onTimeout) {
  return new Promise((resolve, reject) => {
    const task = { read, resolve, reject }
    if (!readActive) {
      runRead(task)
      return
    }
    if (pendingReads.length >= MAX_PENDING_READS) {
      resolve(onTimeout())
      return
    }
    task.timer = setTimeout(() => {
      pendingReads.splice(pendingReads.indexOf(task), 1)
      try {
        resolve(onTimeout())
      } catch (error) {
        reject(error)
      }
    }, READ_QUEUE_TIMEOUT_MS)
    pendingReads.push(task)
  })
}

function createPDFFiles({
  dialog, getAdminWindow, isAdminFrame, isReaderFrame,
  translate = key => key, fileSystem = fs, logger = console
}) {
  const authorized = new Set()
  // What the file looked like when it was opened; range reads fail if it changes underneath a window.
  const stamps = new Map()
  const stampOf = stat => [stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino, stat.dev].join(':')
  const failure = key => ({ ok: false, error: translate(key) })

  async function inspect(filePath, readData = false, requireCanonical = readData) {
    let handle
    let result
    try {
      if (typeof filePath !== 'string' || !path.isAbsolute(filePath) ||
          path.extname(filePath).toLowerCase() !== '.pdf') return failure('pdf.invalidFile')
      const canonical = await fileSystem.promises.realpath(filePath)
      if (path.extname(canonical).toLowerCase() !== '.pdf') return failure('pdf.invalidFile')
      if (requireCanonical && canonical !== filePath) return failure('pdf.notAuthorized')
      handle = await fileSystem.promises.open(canonical,
        fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
      const stat = await handle.stat()
      const current = await fileSystem.promises.stat(canonical)
      if (stat.dev !== current.dev || stat.ino !== current.ino ||
          await fileSystem.promises.realpath(canonical) !== canonical) {
        result = failure('pdf.notAuthorized')
      } else if (!stat.isFile()) {
        result = failure('pdf.invalidFile')
      } else if (stat.size > MAX_PDF_BYTES) {
        result = failure('pdf.tooLarge')
      } else {
        const header = Buffer.alloc(5)
        const { bytesRead } = await handle.read(header, 0, header.length, 0)
        if (bytesRead !== 5 || !header.equals(Buffer.from('%PDF-'))) {
          result = failure('pdf.invalidFile')
        } else if (!readData) {
          result = { ok: true, path: canonical, name: path.basename(canonical) }
        } else {
          const data = new Uint8Array(stat.size)
          let offset = 0
          while (offset < data.length) {
            const { bytesRead: count } = await handle.read(data, offset, data.length - offset, offset)
            if (!count) break
            offset += count
          }
          const finalStat = await handle.stat()
          if (finalStat.size > MAX_PDF_BYTES) result = failure('pdf.tooLarge')
          else if (offset !== data.length || finalStat.size !== stat.size ||
              finalStat.mtimeMs !== stat.mtimeMs || finalStat.ctimeMs !== stat.ctimeMs ||
              !Buffer.from(data.subarray(0, 5)).equals(Buffer.from('%PDF-'))) {
            result = failure('pdf.invalidFile')
          } else result = { ok: true, data }
        }
      }
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) result = failure('pdf.missingFile')
      else if (['ELOOP', 'EISDIR'].includes(error.code)) result = failure('pdf.invalidFile')
      else {
        logger.error('Unable to access linked PDF', error)
        result = failure('pdf.readFailed')
      }
    } finally {
      if (handle) {
        try {
          await handle.close()
        } catch (error) {
          logger.error('Unable to close linked PDF', error)
          result = failure('pdf.readFailed')
        }
      }
    }
    return result
  }

  async function readVerified(filePath, work) {
    let handle
    let result
    try {
      if (typeof filePath !== 'string' || !path.isAbsolute(filePath) ||
          path.extname(filePath).toLowerCase() !== '.pdf') return failure('pdf.invalidFile')
      const canonical = await fileSystem.promises.realpath(filePath)
      if (path.extname(canonical).toLowerCase() !== '.pdf') return failure('pdf.invalidFile')
      if (canonical !== filePath) return failure('pdf.notAuthorized')
      handle = await fileSystem.promises.open(canonical,
        fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
      const stat = await handle.stat()
      const current = await fileSystem.promises.stat(canonical)
      if (stat.dev !== current.dev || stat.ino !== current.ino ||
          await fileSystem.promises.realpath(canonical) !== canonical) {
        result = failure('pdf.notAuthorized')
      } else if (!stat.isFile()) {
        result = failure('pdf.invalidFile')
      } else if (stat.size > MAX_PDF_BYTES) {
        result = failure('pdf.tooLarge')
      } else {
        result = await work(handle, stat)
      }
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) result = failure('pdf.missingFile')
      else if (['ELOOP', 'EISDIR'].includes(error.code)) result = failure('pdf.invalidFile')
      else {
        logger.error('Unable to access linked PDF', error)
        result = failure('pdf.readFailed')
      }
    } finally {
      if (handle) {
        try {
          await handle.close()
        } catch (error) {
          logger.error('Unable to close linked PDF', error)
          result = failure('pdf.readFailed')
        }
      }
    }
    return result
  }

  async function readBytes(handle, begin, end) {
    const data = new Uint8Array(end - begin)
    let offset = 0
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, begin + offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    return offset === data.length ? data : null
  }

  // Only startup/confirmed backup restoration may supply persisted references.
  async function authorizePersistedReference(filePath) {
    if (!filePath) return failure('pdf.missingFile')
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath) ||
        path.extname(filePath).toLowerCase() !== '.pdf') return failure('pdf.invalidFile')
    let canonical
    try {
      canonical = await fileSystem.promises.realpath(filePath)
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) {
        // Retain trusted missing links so reads can report that the file moved.
        canonical = path.resolve(filePath)
      } else {
        logger.error('Unable to restore linked PDF reference', error)
        return failure('pdf.readFailed')
      }
    }
    if (path.extname(canonical).toLowerCase() !== '.pdf') return failure('pdf.invalidFile')
    authorized.add(canonical)
    return { ok: true, path: canonical, name: path.basename(canonical) }
  }

  async function choosePDF(event) {
    if (!isAdminFrame(event)) return failure('pdf.notAuthorized')
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog(getAdminWindow(), {
        filters: [{ name: 'PDF', extensions: ['pdf'] }], properties: ['openFile']
      })
      if (canceled) return { ok: true, canceled: true }
      if (!isAdminFrame(event)) return failure('pdf.notAuthorized')
      const result = await inspect(filePaths?.[0])
      if (result.ok) authorized.add(result.path)
      return result
    } catch (error) {
      logger.error('Unable to choose linked PDF', error)
      return failure('pdf.chooseFailed')
    }
  }

  async function readPDF(event, filePath) {
    if (!isReaderFrame(event) || typeof filePath !== 'string' || !authorized.has(filePath)) {
      return failure('pdf.notAuthorized')
    }
    return serializeRead(() => inspect(filePath, true), () => failure('pdf.readFailed'))
  }

  // Opens a large PDF for piecewise reading: returns its size and the first chunk after checking the header.
  async function openPDF(event, filePath) {
    if (!isReaderFrame(event) || typeof filePath !== 'string' || !authorized.has(filePath)) {
      return failure('pdf.notAuthorized')
    }
    return readVerified(filePath, async (handle, stat) => {
      const initial = await readBytes(handle, 0, Math.min(stat.size, RANGE_CHUNK_BYTES))
      if (!initial || !Buffer.from(initial.subarray(0, 5)).equals(Buffer.from('%PDF-'))) return failure('pdf.invalidFile')
      stamps.set(filePath, stampOf(stat))
      return { ok: true, size: stat.size, initialData: initial }
    })
  }

  async function readPDFRange(event, filePath, begin, end) {
    if (!isReaderFrame(event) || typeof filePath !== 'string' || !authorized.has(filePath)) {
      return failure('pdf.notAuthorized')
    }
    if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || begin < 0 || end <= begin ||
        end - begin > MAX_RANGE_BYTES) return failure('pdf.invalidFile')
    return readVerified(filePath, async (handle, stat) => {
      if (stamps.get(filePath) !== stampOf(stat) || end > stat.size) return failure('pdf.invalidFile')
      const data = await readBytes(handle, begin, end)
      const after = await handle.stat()
      if (!data || stampOf(after) !== stamps.get(filePath)) return failure('pdf.invalidFile')
      return { ok: true, data }
    })
  }

  async function validatePDF(event, filePath) {
    if (!isAdminFrame(event) || typeof filePath !== 'string' || !authorized.has(filePath)) {
      return failure('pdf.notAuthorized')
    }
    return inspect(filePath, false, true)
  }

  return { choosePDF, readPDF, openPDF, readPDFRange, validatePDF, authorizePersistedReference }
}

module.exports = { createPDFFiles, MAX_PDF_BYTES, RANGE_CHUNK_BYTES, MAX_RANGE_BYTES }
