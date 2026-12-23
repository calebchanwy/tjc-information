const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { build } = require('../package.json')
const extended = require('../scripts/extended.cjs')
const { prepare } = require('../scripts/prepare-signing-config.cjs')

test('packaged applications use the bird icon for each platform', () => {
  for (const [platform, expected] of [
    ['mac', 'assets/tjcbird-mac.png'],
    ['win', 'assets/tjcbird.ico'],
    ['linux', 'assets/tjcbird.png']
  ]) {
    assert.equal(build[platform].icon, expected)
    assert.ok(fs.statSync(path.join(__dirname, '..', expected)).isFile())
  }
})

test('signed release configurations retain their platform icons', () => {
  const mac = {
    CSC_LINK: 'certificate', CSC_KEY_PASSWORD: 'password', APPLE_ID: 'person@example.com',
    APPLE_APP_SPECIFIC_PASSWORD: 'password', APPLE_TEAM_ID: 'team'
  }
  const win = {
    AZURE_TENANT_ID: 'tenant', AZURE_CLIENT_ID: 'client', AZURE_CLIENT_SECRET: 'secret',
    AZURE_SIGNING_ENDPOINT: 'https://example.test', AZURE_SIGNING_ACCOUNT: 'account',
    AZURE_SIGNING_PROFILE: 'profile', AZURE_SIGNING_PUBLISHER: 'publisher'
  }
  assert.equal(prepare('mac', mac, build).mac.icon, build.mac.icon)
  assert.equal(prepare('win', win, build).win.icon, build.win.icon)
})

test('both editions replace the same installed app but write distinct installers and build directories', () => {
  assert.equal(build.artifactName, 'TJC-Information-${version}-${os}-${arch}.${ext}')
  assert.equal(extended.artifactName, 'TJC-Information-Extended-${version}-${os}-${arch}.${ext}')
  assert.notEqual(extended.directories.output, build.directories.output)
  assert.equal(extended.appId, build.appId)
  assert.equal(extended.productName, build.productName)
})
