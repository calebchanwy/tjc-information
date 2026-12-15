const { execFileSync, spawn } = require('node:child_process')
const { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } = require('node:fs')
const path = require('node:path')
const { build: { productName } } = require('../package.json')

const root = path.resolve(__dirname, '..')

function macExecutable(electron) {
  const source = path.resolve(electron, '../../..')
  const { version } = require('electron/package.json')
  const cache = path.join(root, 'node_modules', '.cache', 'dev-electron', `${version}-${process.arch}`)
  const app = path.join(cache, `${productName}.app`)
  const executable = path.join(app, 'Contents', 'MacOS', path.basename(electron))
  if (existsSync(executable)) return executable

  mkdirSync(cache, { recursive: true })
  const staging = mkdtempSync(path.join(cache, 'staging-'))
  const bundle = path.join(staging, path.basename(app))
  try {
    execFileSync('/usr/bin/ditto', [source, bundle], { stdio: 'inherit' })
    const plist = path.join(bundle, 'Contents', 'Info.plist')
    for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', productName, plist], { stdio: 'inherit' })
    }
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', bundle], { stdio: 'inherit' })
    try {
      renameSync(bundle, app)
    } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code) || !existsSync(executable)) throw error
    }
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  return executable
}

try {
  const electron = require('electron')
  const executable = process.platform === 'darwin' ? macExecutable(electron) : electron
  const child = spawn(executable, [root, ...process.argv.slice(2)], { stdio: 'inherit' })
  const signals = ['SIGINT', 'SIGTERM']
  const forward = signal => child.kill(signal)
  for (const signal of signals) process.on(signal, forward)
  child.on('error', error => {
    console.error('Unable to launch Electron:', error.message)
    process.exitCode = 1
  })
  child.on('close', (code, signal) => {
    for (const name of signals) process.off(name, forward)
    if (signal) process.kill(process.pid, signal)
    else process.exitCode = code ?? 1
  })
} catch (error) {
  console.error('Unable to start the development app:', error.message)
  process.exitCode = 1
}
