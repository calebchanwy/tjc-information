const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')

function digest(file, read) {
  return createHash('sha256').update(read(file)).digest('hex')
}

function verifySidecar(context, read = readFileSync) {
  const arch = { 1: 'x64', 3: 'arm64' }[context.arch]
  const platform = context.electronPlatformName
  const output = path.join(root, 'build', 'control4-sidecar')
  try {
    if (!arch || !['darwin', 'linux', 'win32'].includes(platform)) throw new Error('Unsupported target')
    const metadata = JSON.parse(read(path.join(output, 'metadata.json'), 'utf8'))
    const executable = path.join(output, 'dist', 'control4-sidecar', `control4-sidecar${platform === 'win32' ? '.exe' : ''}`)
    const runtime = path.join(output, 'dist', 'control4-sidecar', 'control4-runtime', 'base_library.zip')
    if (metadata.platform !== platform || metadata.arch !== arch) throw new Error('Sidecar platform or architecture does not match the application')
    if (metadata.executable !== digest(executable, read) ||
        metadata.runtime !== digest(runtime, read) ||
        metadata.entrypoint !== digest(path.join(root, 'src', 'control4-sidecar.py'), read) ||
        metadata.requirements !== digest(path.join(root, 'requirements-control4.txt'), read)) {
      throw new Error('Sidecar is stale or has been modified')
    }
  } catch (error) {
    throw new Error(`Control4 sidecar unavailable for ${platform}-${arch || context.arch}: ${error.message}. Build it on the target OS and architecture with npm run build:sidecar.`)
  }
}

module.exports = verifySidecar
