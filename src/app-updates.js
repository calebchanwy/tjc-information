const repository = 'calebchanwy/tjc-information'
const releasesUrl = `https://github.com/${repository}/releases`
const latestReleaseApi = `https://api.github.com/repos/${repository}/releases/latest`
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-rc\.\d+)?$/

function isNewer(stable, installed) {
  for (let i = 1; i <= 3; i++) {
    const difference = BigInt(stable[i]) - BigInt(installed[i])
    if (difference !== 0n) return difference > 0n
  }
  return Boolean(installed[4])
}

function installerSuffix({ platform, arch, appImage }) {
  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) return `mac-${arch}.dmg`
  if (platform === 'win32' && (arch === 'x64' || arch === 'arm64')) return `win-${arch}.exe`
  if (platform === 'linux' && arch === 'x64') return appImage ? 'linux-x86_64.AppImage' : 'linux-amd64.deb'
  throw new Error('No update installer is available for this platform and processor.')
}

async function checkForUpdate(installedVersion, device, fetchRelease = fetch) {
  const installed = versionPattern.exec(installedVersion)
  if (!installed) throw new Error('The installed app version could not be read.')
  const { edition = 'standard' } = device
  if (edition !== 'standard' && edition !== 'extended') throw new Error('Unknown application edition.')
  const suffix = installerSuffix(device)
  const response = await fetchRelease(latestReleaseApi, {
    headers: { Accept: 'application/vnd.github+json' },
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  })
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}.`)

  const release = await response.json()
  const version = typeof release?.tag_name === 'string' && release.tag_name.startsWith('v')
    ? release.tag_name.slice(1) : ''
  const stable = versionPattern.exec(version)
  if (!stable || stable[4] || release.draft !== false || release.prerelease !== false || !Array.isArray(release.assets)) {
    throw new Error('GitHub did not return valid stable release information.')
  }
  if (!isNewer(stable, installed)) return null

  // The original v1.0.0 installer predates both the rename and Extended.
  const prefix = edition === 'extended' ? 'TJC-Information-Extended'
    : version === '1.0.0' ? 'TJC-Service' : 'TJC-Information'
  const filename = `${prefix}-${version}-${suffix}`
  if (!release.assets.some(asset => asset?.name === filename && asset.state === 'uploaded')) {
    throw new Error(`Version ${version} has no matching installer for this device.`)
  }
  return { version, downloadUrl: `${releasesUrl}/download/v${version}/${filename}` }
}

module.exports = { checkForUpdate }
