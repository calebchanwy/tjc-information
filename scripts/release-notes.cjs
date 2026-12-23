'use strict'

const fs = require('node:fs')

const defaultRepository = 'calebchanwy/tjc-information'
const startMarker = '<!-- install-instructions:start -->'
const endMarker = '<!-- install-instructions:end -->'
const legacyNote = /^macOS builds are ad-hoc signed but not notarized, so Gatekeeper may block them\. See the \[installation instructions\]\([^)\n]*\)\.[ \t]*(?:\r?\n)*/m

const downloads = [
  { key: 'windows', label: 'Windows 10 or 11 (Intel or AMD, x64)', suffix: '-win-x64.exe' },
  { key: 'windowsArm', label: 'Windows on Arm (ARM64)', suffix: '-win-arm64.exe' },
  { key: 'macArm', label: 'Mac with Apple silicon (M1 or later)', suffix: '-mac-arm64.dmg' },
  { key: 'macIntel', label: 'Mac with an Intel processor', suffix: '-mac-x64.dmg' },
  { key: 'deb', label: 'Debian or Ubuntu Linux', suffix: '-linux-amd64.deb' },
  { key: 'appImage', label: 'Other 64-bit Linux', suffix: '-linux-x86_64.AppImage' }
]

const knownIssues = {
  'v1.0.4': 'The Apple silicon Mac app in this release has an invalid signature, so macOS may report it as damaged. Don\'t bypass that warning; install a later release instead.'
}

function findAssets(assetNames, prefix) {
  return Object.fromEntries(downloads.map(({ key, suffix }) => [key, assetNames.find(name => name === prefix + suffix)]))
}

function renderInstallInstructions(tag, assetNames, repository = defaultRepository) {
  const version = tag.replace(/^v/, '')
  const baseVersion = version.split('-')[0]
  const hasObsbot = baseVersion.localeCompare('1.6.2', 'en', { numeric: true }) >= 0
  const integrations = hasObsbot ? 'Control4 or OBSBOT USB cameras' : 'Control4'
  const standard = findAssets(assetNames, `${version === '1.0.0' ? 'TJC-Service' : 'TJC-Information'}-${version}`)
  const extended = findAssets(assetNames, `TJC-Information-Extended-${version}`)
  const both = Object.values(extended).some(Boolean)
  const filesFor = key => [standard[key], extended[key]].filter(Boolean)
  const releasesUrl = `https://github.com/${repository}/releases`
  const link = name => name ? `[${name}](${releasesUrl}/download/${tag}/${encodeURIComponent(name)})` : '—'
  const rows = downloads.filter(({ key }) => filesFor(key).length).map(({ key, label }) =>
    both ? `| ${label} | ${link(standard[key])} | ${link(extended[key])} |` : `| ${label} | ${link(standard[key])} |`)
  const lines = [
    startMarker,
    '## Install',
    '',
    'Download the file for your computer below or from **Assets**. Skip the **Source code** archives; you don\'t need Node.js or npm.',
    '',
    ...(both ? [
      baseVersion === '1.6.0'
        ? 'Choose **Standard** for presentations and the phone remote. **Extended** includes those features plus optional integrations such as Control4. Enable them in **Settings → Integrations**.'
        : `Choose **Standard** for presentations, PDFs and web embeds. Choose **Extended** to keep the phone or tablet remote (**Settings → Local network remote**) or use ${integrations} (**Settings → Integrations**).`,
      '',
      'Install one edition at a time. Switching replaces the app and keeps your settings. Updates stay on your installed edition.',
      '',
      '| Your computer | Standard | Extended |',
      '| --- | --- | --- |'
    ] : ['| Your computer | File to download |', '| --- | --- |']),
    ...rows,
    '',
    `These builds aren't signed by a verified publisher, so your browser, Windows or macOS may warn you before opening them. Only continue if you downloaded the file from this release page on \`github.com/${repository}\`.`
  ]
  if (knownIssues[tag]) lines.push('', `> [!WARNING]\n> ${knownIssues[tag]}`)
  const x64 = filesFor('windows')
  const arm = filesFor('windowsArm')
  if (x64.length || arm.length) {
    const files = [...x64, ...arm]
    const choose = both
      ? 'Check **Settings → System → About → System type**. Choose the x64 or ARM64 row for that processor and the column for your edition.'
      : x64.length && arm.length
        ? `Check **Settings → System → About → System type**. For an ARM-based processor, download **${arm[0]}**. For an x64-based processor, download **${x64[0]}**.`
        : `Download **${files[0]}**.`
    lines.push(
      '',
      '### Windows 10 or 11',
      '',
      `1. ${choose} If your browser says the file isn't commonly downloaded, choose to keep it. In Microsoft Edge, select **…** (More actions) → **Keep** → **Show more** → **Keep anyway**.`,
      `2. Open the downloaded file. When **Windows protected your PC** appears, select **More info**. Check that the app is ${files.map(file => `\`${file}\``).join(' or ')} and the publisher is **Unknown publisher**, then select **Run anyway**. If **Open File - Security Warning** appears instead, select **Run**.`,
      '3. In the installer, keep **Only for me** and select **Next**. Keep the suggested folder or choose another, then select **Install**.',
      '4. Select **Finish** to open the app. Later, open **True Jesus Church Information** from the Start menu or desktop shortcut.',
      '',
      'If **Run anyway** isn\'t offered, Windows is set to block apps from unknown publishers, for example by Smart App Control or your organisation\'s policy. Ask whoever manages the computer; don\'t turn off Windows security just for this app.',
      '',
      'To update, close the app and run the newer installer the same way. Your saved slides and settings are kept.',
      '',
      'To check the download, run the command for your installer in PowerShell and compare the hash with its line in **SHA256SUMS.txt**.',
      '',
      ...files.map(file => `- \`Get-FileHash "$HOME\\Downloads\\${file}"\``)
    )
  }
  if (filesFor('macArm').length || filesFor('macIntel').length) {
    lines.push(
      '',
      '### macOS',
      '',
      '1. Open the `.dmg` and drag **True Jesus Church Information** into **Applications**.',
      '2. Open the app from **Applications**. If macOS says it can\'t verify the app, select **Done**, then open **System Settings → Privacy & Security** and select **Open Anyway** next to the message about the app. Confirm with **Open Anyway** and your password. See [Apple\'s guidance](https://support.apple.com/en-us/102445).',
      '',
      'To check which Mac you have, open **Apple menu → About This Mac**. To update, save your drafts, quit with **Command-Q**, drag the new app into **Applications** and choose **Replace**. Keep the app’s data in **Library → Application Support**.'
    )
  }
  if (filesFor('deb').length || filesFor('appImage').length) {
    lines.push('', '### Linux', '')
    for (const [label, assets] of [['Standard', standard], ['Extended', extended]]) {
      if (!assets.deb && !assets.appImage) continue
      if (both) lines.push(`**${label}**`, '')
      if (assets.deb) lines.push(`- **Debian or Ubuntu:** open the \`.deb\` in your software installer, or run \`sudo apt install ./${assets.deb}\`.`)
      if (assets.appImage) lines.push(`- **Other distributions:** run \`chmod +x ${assets.appImage}\`, then open it. AppImages may need FUSE, such as the \`libfuse2\` package.`)
      if (both) lines.push('')
    }
  }
  lines.push(
    '',
    `After installing, choose the projector display under **Settings → Projector monitor**. See the [README](https://github.com/${repository}#download-and-install) for more help.`,
    endMarker
  )
  return lines.join('\n')
}

function withInstallInstructions(body, tag, assetNames, repository = defaultRepository) {
  const section = renderInstallInstructions(tag, assetNames, repository)
  const text = body || ''
  const start = text.indexOf(startMarker)
  const end = text.indexOf(endMarker, start)
  if (start !== -1 && end !== -1) return text.slice(0, start) + section + text.slice(end + endMarker.length)
  const rest = text.replace(legacyNote, '').trim()
  return rest ? `${section}\n\n${rest}` : section
}

async function syncReleases({ repository, token, dryRun = false, log = console.log }) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28'
  }
  const releases = []
  for (let page = 1; ; page++) {
    const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`, { headers })
    if (!response.ok) throw new Error(`Listing releases failed: ${response.status} ${await response.text()}`)
    const batch = await response.json()
    releases.push(...batch)
    if (batch.length < 100) break
  }
  let updated = 0
  for (const release of releases) {
    const body = withInstallInstructions(release.body, release.tag_name, release.assets.map(asset => asset.name), repository)
    if (body === (release.body || '')) {
      log(`${release.tag_name}: up to date`)
      continue
    }
    updated++
    if (dryRun) {
      log(`${release.tag_name}: would update`)
      continue
    }
    const response = await fetch(release.url, { method: 'PATCH', headers, body: JSON.stringify({ body }) })
    if (!response.ok) throw new Error(`Updating ${release.tag_name} failed: ${response.status} ${await response.text()}`)
    log(`${release.tag_name}: updated`)
  }
  log(`${updated} of ${releases.length} releases ${dryRun ? 'need' : 'received'} new installation instructions.`)
}

async function main([command, ...args]) {
  const repository = process.env.GH_REPO || process.env.GITHUB_REPOSITORY || defaultRepository
  if (command === 'render' && args.length === 2) {
    process.stdout.write(`${renderInstallInstructions(args[0], fs.readdirSync(args[1]), repository)}\n`)
  } else if (command === 'sync') {
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
    if (!token) throw new Error('Set GH_TOKEN or GITHUB_TOKEN to update releases.')
    await syncReleases({ repository, token, dryRun: args.includes('--dry-run') })
  } else {
    throw new Error('Usage: release-notes.cjs render <tag> <asset-directory> | sync [--dry-run]')
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}

module.exports = { renderInstallInstructions, withInstallInstructions }
