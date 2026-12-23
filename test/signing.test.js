const test = require('node:test')
const assert = require('node:assert/strict')
const { prepare } = require('../scripts/prepare-signing-config.cjs')
const { build } = require('../package.json')

const mac = {
  CSC_LINK: 'certificate', CSC_KEY_PASSWORD: 'certificate-password',
  APPLE_ID: 'person@example.com', APPLE_APP_SPECIFIC_PASSWORD: 'apple-password',
  APPLE_TEAM_ID: 'TEAM'
}
const win = {
  AZURE_TENANT_ID: 'tenant', AZURE_CLIENT_ID: 'client', AZURE_CLIENT_SECRET: 'secret',
  AZURE_SIGNING_ENDPOINT: 'https://example.test', AZURE_SIGNING_ACCOUNT: 'account',
  AZURE_SIGNING_PROFILE: 'profile', AZURE_SIGNING_PUBLISHER: 'CN=Publisher, O=Publisher, C=US'
}

test('release signing fails explicitly when required credentials are absent', () => {
  for (const [platform, env] of [['mac', mac], ['win', win]]) {
    for (const name of Object.keys(env)) {
      assert.throws(() => prepare(platform, { ...env, [name]: '' }, build), new RegExp(name))
    }
  }
  assert.throws(() => prepare('linux', {}, build), /Unsupported signing platform/)
})

test('macOS release requires signing and notarization without writing credentials to config', () => {
  const config = prepare('mac', mac, build)
  assert.equal(config.forceCodeSigning, true)
  assert.equal(config.mac.sign.hardenedRuntime, true)
  assert.equal(config.mac.notarize, true)
  assert.equal(config.mac.sign.type, 'distribution')
  assert.equal(config.mac.sign.identity, undefined)
  assert.deepEqual(config.mac.target, ['dmg', 'zip'])
  assert.doesNotMatch(JSON.stringify(config), /certificate-password|apple-password/)
  assert.equal(build.forceCodeSigning, undefined)
})

test('Windows release configures Azure signing and keeps credentials out of config', () => {
  const config = prepare('win', win, build)
  assert.equal(config.forceCodeSigning, true)
  assert.deepEqual(config.win.sign, {
    type: 'azure',
    publisherName: 'CN=Publisher, O=Publisher, C=US', endpoint: 'https://example.test',
    codeSigningAccountName: 'account', certificateProfileName: 'profile'
  })
  assert.deepEqual(config.win.target, ['nsis'])
  assert.doesNotMatch(JSON.stringify(config), /secret/)
  assert.equal(build.win.sign, undefined)
})

test('release signing configurations satisfy the installed electron-builder schema', async () => {
  const { validateConfiguration } = await import('app-builder-lib/internal')
  for (const [platform, env] of [['mac', mac], ['win', win]]) {
    for (const config of [build, require('../scripts/extended.cjs')]) {
      await validateConfiguration(prepare(platform, env, config), { isEnabled: false })
    }
  }
})
