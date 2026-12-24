const fs = require('node:fs')
const path = require('node:path')

module.exports = async function verifyPackage({ appOutDir, packager }) {
  const { extractFile, listPackage } = await import('@electron/asar')
  const resources = packager.getResourcesDir(appOutDir)
  const archive = path.join(resources, 'app.asar')
  const { edition } = JSON.parse(extractFile(archive, 'package.json'))
  if (!['standard', 'extended'].includes(edition) || edition !== packager.config.extraMetadata.edition) {
    throw new Error(`Unexpected edition in ${archive}: ${edition}`)
  }
  const files = new Set(listPackage(archive).map(file => file.replaceAll('\\', '/').replace(/^\//, '')))
  if (!files.has('src/control4-presets.js')) throw new Error('Package is missing the shared Control4 preset validator')
  const helper = process.platform === 'win32' ? 'obsbot-usb.exe' : 'obsbot-usb'
  const helpers = fs.readdirSync(resources).filter(name => /^obsbot-usb(?:\.exe)?$/.test(name))
  if (edition === 'extended') {
    if (helpers.length !== 1 || helpers[0] !== helper) throw new Error(`Extended must include ${helper}`)
    fs.accessSync(path.join(resources, helper), fs.constants.X_OK)
  } else if (helpers.length) {
    throw new Error(`Standard must not include ${helpers[0]}`)
  }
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
        if (file.startsWith('src/integrations/obsbot/native/')) {
          if (files.has(file)) throw new Error(`Unexpected native source in package: ${file}`)
          continue
        }
        if (!files.has(file)) throw new Error(`Extended is missing ${file}`)
      }
    }
  }
  console.log(`Verified ${edition} edition, integrations and remote control files in ${archive}`)
}
