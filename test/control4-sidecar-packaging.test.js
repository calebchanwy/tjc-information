const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const verifySidecar = require('../scripts/verify-sidecar.cjs')

function fixture(platform = 'linux', arch = 'x64') {
  const contents = {
    executable: Buffer.from('binary'),
    runtime: Buffer.from('python runtime'),
    entrypoint: Buffer.from('source'),
    requirements: Buffer.from('requirements')
  }
  const hash = data => createHash('sha256').update(data).digest('hex')
  const metadata = {
    platform,
    arch,
    executable: hash(contents.executable),
    runtime: hash(contents.runtime),
    entrypoint: hash(contents.entrypoint),
    requirements: hash(contents.requirements)
  }
  const read = file => {
    if (file.endsWith('metadata.json')) return JSON.stringify(metadata)
    if (file.endsWith('base_library.zip')) return contents.runtime
    if (file.endsWith('control4-sidecar.py')) return contents.entrypoint
    if (file.endsWith('requirements-control4.txt')) return contents.requirements
    if (/control4-sidecar(\.exe)?$/.test(file)) return contents.executable
    throw new Error('Missing file')
  }
  return { metadata, contents, read }
}

test('packaging accepts a matching sidecar for each supported target', () => {
  for (const [platform, arch, code] of [
    ['linux', 'x64', 1], ['darwin', 'x64', 1], ['darwin', 'arm64', 3],
    ['win32', 'x64', 1], ['win32', 'arm64', 3]
  ]) {
    assert.doesNotThrow(() => verifySidecar({ electronPlatformName: platform, arch: code }, fixture(platform, arch).read))
  }
})

test('packaging fails explicitly for missing, mismatched and stale sidecars', () => {
  const context = { electronPlatformName: 'linux', arch: 1 }
  assert.throws(() => verifySidecar(context, () => { throw new Error('Missing file') }), /sidecar unavailable.*Missing file/)
  const wrongTarget = fixture('win32')
  assert.throws(() => verifySidecar(context, wrongTarget.read), /platform or architecture/)
  const stale = fixture()
  stale.contents.entrypoint = Buffer.from('changed')
  assert.throws(() => verifySidecar(context, stale.read), /stale or has been modified/)
  assert.throws(() => verifySidecar({ ...context, arch: 4 }, fixture().read), /Unsupported target/)
})
