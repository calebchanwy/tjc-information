const { execFile } = require('node:child_process')
const { mkdir } = require('node:fs/promises')
const path = require('node:path')
const run = require('node:util').promisify(execFile)

async function build(arch, signal) {
  const dir = path.resolve(__dirname, '../../../../node_modules/.cache/obsbot', `${process.platform}-${arch}`)
  const options = { cwd: __dirname, windowsHide: true, timeout: 120000, signal }
  await mkdir(dir, { recursive: true })
  if (!['arm64', 'x64'].includes(arch)) throw new Error(`Unsupported OBSBOT helper architecture: ${arch}`)
  if (process.platform === 'win32') {
    await run('cmake', ['-S', '.', '-B', dir, '-A', arch === 'arm64' ? 'ARM64' : 'x64'], options)
    await run('cmake', ['--build', dir, '--config', 'Release'], options)
    return path.join(dir, 'Release', 'obsbot-usb.exe')
  }
  const output = path.join(dir, 'obsbot-usb')
  const args = ['-std=c++17', '-O2', 'main.cpp', '-o', output]
  if (process.platform === 'darwin') {
    args.push('mac.cpp', '-arch', arch === 'arm64' ? arch : 'x86_64', '-mmacosx-version-min=12.0',
      '-framework', 'IOKit', '-framework', 'CoreFoundation')
  } else if (process.platform === 'linux' && arch === process.arch) {
    args.push('linux.cpp')
  } else {
    throw new Error(`Unsupported OBSBOT helper target: ${process.platform}-${arch}`)
  }
  await run('c++', args, options)
  return output
}

module.exports = { build }
