const assert = require('node:assert/strict')
const test = require('node:test')
const { checkForUpdate } = require('../src/app-updates')

const repo = 'calebchanwy/tjc-information'
const win = { platform: 'win32', arch: 'x64' }

function release(version, names = []) {
  return {
    tag_name: `v${version}`, draft: false, prerelease: false,
    assets: names.map(name => ({ name, state: 'uploaded', browser_download_url: 'https://untrusted.example/file' }))
  }
}

function respond(data) {
  return async (url, options) => {
    assert.equal(url, `https://api.github.com/repos/${repo}/releases/latest`)
    assert.equal(options.redirect, 'error')
    return { ok: true, json: async () => data }
  }
}

test('chooses the browser download for the platform, architecture, and Linux package format', async () => {
  const targets = [
    [win, 'win-x64.exe'],
    [{ platform: 'win32', arch: 'arm64' }, 'win-arm64.exe'],
    [{ platform: 'darwin', arch: 'x64' }, 'mac-x64.dmg'],
    [{ platform: 'darwin', arch: 'arm64' }, 'mac-arm64.dmg'],
    [{ platform: 'linux', arch: 'x64' }, 'linux-amd64.deb'],
    [{ platform: 'linux', arch: 'x64', appImage: true }, 'linux-x86_64.AppImage']
  ]
  const names = targets.map(([, suffix]) => `TJC-Information-1.10.0-${suffix}`)
  const fetchRelease = respond(release('1.10.0', names))
  for (const [index, [device]] of targets.entries()) {
    assert.deepEqual(await checkForUpdate('1.9.9', device, fetchRelease), {
      version: '1.10.0',
      downloadUrl: `https://github.com/${repo}/releases/download/v1.10.0/${names[index]}`
    })
  }
})

test('does not downgrade and offers a stable release over its matching release candidate', async () => {
  const fetchRelease = respond(release('1.0.0', ['TJC-Service-1.0.0-win-x64.exe']))
  for (const installed of ['1.0.0', '1.0.1', '1.0.1-rc.2']) {
    assert.equal(await checkForUpdate(installed, win, fetchRelease), null)
  }
  assert.deepEqual(await checkForUpdate('1.0.0-rc.1', win, fetchRelease), {
    version: '1.0.0',
    downloadUrl: `https://github.com/${repo}/releases/download/v1.0.0/TJC-Service-1.0.0-win-x64.exe`
  })
})

test('reports API errors, invalid releases, and missing installers instead of saying the app is up to date', async () => {
  await assert.rejects(checkForUpdate('1.0.0', win, async () => ({ ok: false, status: 403 })), /HTTP 403/)
  await assert.rejects(checkForUpdate('1.0.0', win, respond({ ...release('1.1.0'), prerelease: true })), /valid stable/)
  await assert.rejects(checkForUpdate('1.0.0', win, respond(release('1.1.0', ['TJC-Information-1.1.0-mac-arm64.dmg']))), /no matching installer/)
})
