const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

function createControl4Credentials({ directory, safeStorage, platform = process.platform }) {
  const file = path.join(directory, 'control4-credentials')

  async function requireSecureStorage() {
    // Linux's async provider can fall back independently of getSelectedStorageBackend().
    const available = platform === 'linux'
      ? safeStorage.isEncryptionAvailable() && !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())
      : await safeStorage.isAsyncEncryptionAvailable()
    if (!available) {
      throw new Error('Secure credential storage is unavailable. Unlock your system keychain or sign in without saving.')
    }
  }

  async function load() {
    let encrypted
    try {
      encrypted = fs.readFileSync(file)
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    await requireSecureStorage()
    let data
    let decrypted
    try {
      decrypted = platform === 'linux'
        ? { result: safeStorage.decryptString(encrypted), shouldReEncrypt: false }
        : await safeStorage.decryptStringAsync(encrypted)
      data = JSON.parse(decrypted.result)
    } catch {
      throw new Error('Could not read saved Control4 credentials. Unlock your system keychain or forget the saved account.')
    }
    if (!data || typeof data.username !== 'string' || !data.username ||
        typeof data.password !== 'string' || !data.password) {
      throw new Error('Saved Control4 credentials are invalid. Forget the saved account and sign in again.')
    }
    const credentials = { username: data.username, password: data.password }
    if (decrypted.shouldReEncrypt) await save(credentials)
    return credentials
  }

  async function save(credentials) {
    await requireSecureStorage()
    const plaintext = JSON.stringify(credentials)
    const encrypted = platform === 'linux'
      ? safeStorage.encryptString(plaintext)
      : await safeStorage.encryptStringAsync(plaintext)
    fs.mkdirSync(directory, { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      fs.writeFileSync(temporary, encrypted, { mode: 0o600, flag: 'wx', flush: true })
      fs.renameSync(temporary, file)
    } finally {
      fs.rmSync(temporary, { force: true })
    }
  }

  return {
    load,
    save,
    forget: () => fs.rmSync(file, { force: true })
  }
}

module.exports = { createControl4Credentials }
