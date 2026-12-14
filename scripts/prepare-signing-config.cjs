const fs = require('node:fs')
const path = require('node:path')

function prepare(platform, env, build) {
  const required = platform === 'mac'
    ? ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID']
    : platform === 'win'
      ? ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'AZURE_SIGNING_ENDPOINT',
          'AZURE_SIGNING_ACCOUNT', 'AZURE_SIGNING_PROFILE', 'AZURE_SIGNING_PUBLISHER']
      : null
  if (!required) throw new Error(`Unsupported signing platform: ${platform}`)
  const missing = required.filter(name => !env[name]?.trim())
  if (missing.length) throw new Error(`Missing signing configuration: ${missing.join(', ')}`)

  const config = { ...build, forceCodeSigning: true }
  if (platform === 'mac') {
    config.mac = {
      ...build.mac,
      sign: { ...build.mac.sign, type: 'distribution', hardenedRuntime: true },
      notarize: true
    }
  } else {
    config.win = {
      ...build.win,
      sign: {
        type: 'azure',
        publisherName: env.AZURE_SIGNING_PUBLISHER,
        endpoint: env.AZURE_SIGNING_ENDPOINT,
        codeSigningAccountName: env.AZURE_SIGNING_ACCOUNT,
        certificateProfileName: env.AZURE_SIGNING_PROFILE
      }
    }
  }
  return config
}

if (require.main === module) {
  try {
    if (!process.env.RUNNER_TEMP) throw new Error('RUNNER_TEMP must be set')
    const config = prepare(process.argv[2], process.env, require('../package.json').build)
    const destination = path.join(process.env.RUNNER_TEMP, 'tjc-signing-config.json')
    fs.writeFileSync(destination, JSON.stringify(config, null, 2), { mode: 0o600 })
    console.log(`Signing configuration written to ${destination}`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { prepare }
