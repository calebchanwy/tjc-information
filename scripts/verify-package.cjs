const fs = require('node:fs')
const path = require('node:path')

module.exports = async function verifyPackage({ appOutDir, packager }) {
  const { extractFile, listPackage } = await import('@electron/asar')
  const archive = path.join(packager.getResourcesDir(appOutDir), 'app.asar')
  const { edition } = JSON.parse(extractFile(archive, 'package.json'))
  if (!['standard', 'extended'].includes(edition) || edition !== packager.config.extraMetadata.edition) {
    throw new Error(`Unexpected edition in ${archive}: ${edition}`)
  }
  const files = new Set(listPackage(archive).map(file => file.replaceAll('\\', '/').replace(/^\//, '')))
  const extendedRoots = ['src/integrations/', 'src/remote/']
  if (edition === 'standard') {
    const unexpected = [...files].find(file =>
      extendedRoots.some(prefix => file.startsWith(prefix)) || file.includes('node_modules/qrcode/'))
    if (unexpected) throw new Error(`Standard must not include ${unexpected}`)
  } else {
    if (!files.has('node_modules/qrcode/package.json')) throw new Error('Extended is missing the QR code library')
    for (const prefix of extendedRoots) {
      const root = path.join(__dirname, '..', prefix)
      for (const item of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (!item.isFile() || item.name.startsWith('.')) continue
        const file = prefix + path.relative(root, path.join(item.parentPath, item.name)).replaceAll('\\', '/')
        if (!files.has(file)) throw new Error(`Extended is missing ${file}`)
      }
    }
  }
  console.log(`Verified ${edition} edition, integrations and remote control files in ${archive}`)
}
