const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { build: { productName } } = require('../package.json')

let resources
if (process.platform === 'darwin') {
  const directory = process.arch === 'arm64' ? 'mac-arm64' : 'mac'
  resources = path.join('dist', directory, `${productName}.app`, 'Contents', 'Resources')
} else if (process.platform === 'win32') {
  resources = path.join('dist', process.arch === 'arm64' ? 'win-arm64-unpacked' : 'win-unpacked', 'resources')
} else if (process.platform === 'linux') {
  resources = path.join('dist', 'linux-unpacked', 'resources')
} else {
  throw new Error(`Unsupported platform: ${process.platform}`)
}

const executable = path.resolve(resources, `control4-sidecar${process.platform === 'win32' ? '.exe' : ''}`)
const result = spawnSync(executable, [], {
  input: `${JSON.stringify({ id: 1, method: '__packaging_smoke_test__', params: {} })}\n`,
  encoding: 'utf8',
  timeout: 30000,
  windowsHide: true
})
if (result.error || result.status !== 0) {
  throw new Error(`Could not run packaged sidecar: ${result.error?.message || result.stderr || `exit ${result.status}`}`)
}
const response = JSON.parse(result.stdout)
if (response.id !== 1 || typeof response.error !== 'string') {
  throw new Error('Packaged sidecar did not respond to the smoke test')
}
console.log(`Packaged sidecar responded successfully: ${executable}`)
