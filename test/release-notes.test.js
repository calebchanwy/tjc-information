const test = require('node:test')
const assert = require('node:assert/strict')
const { withInstallInstructions } = require('../scripts/release-notes.cjs')

const assets = ['SHA256SUMS.txt', 'TJC-Information-1.2.0-win-x64.exe', 'TJC-Information-1.2.0-mac-arm64.dmg', 'TJC-Information-1.2.0-linux-amd64.deb']
const changelog = '**Full Changelog**: https://github.com/calebchanwy/tjc-information/compare/v1.1.1...v1.2.0'

test('release notes replace the legacy macOS note with installation instructions for the release files', () => {
  const legacy = `macOS builds are ad-hoc signed but not notarized, so Gatekeeper may block them. See the [installation instructions](https://github.com/calebchanwy/tjc-information#download-and-install).\n\n${changelog}`
  const body = withInstallInstructions(legacy, 'v1.2.0', assets)

  assert.ok(body.startsWith('<!-- install-instructions:start -->\n## Install'))
  assert.ok(body.endsWith(`<!-- install-instructions:end -->\n\n${changelog}`))
  assert.doesNotMatch(body, /Gatekeeper may block them/)
  assert.match(body, /\[TJC-Information-1\.2\.0-win-x64\.exe\]\(https:\/\/github\.com\/calebchanwy\/tjc-information\/releases\/download\/v1\.2\.0\/TJC-Information-1\.2\.0-win-x64\.exe\)/)
  assert.match(body, /\*\*More info\*\*.*`TJC-Information-1\.2\.0-win-x64\.exe`.*\*\*Run anyway\*\*/)
  assert.match(body, /sudo apt install \.\/TJC-Information-1\.2\.0-linux-amd64\.deb/)
  assert.doesNotMatch(body, /Mac with an Intel processor|AppImage/)
  assert.doesNotMatch(body, /win-arm64|ARM-based processor/)
})

test('Windows on Arm has a separate installer link, selection guidance and checksum command', () => {
  const arm = 'TJC-Information-1.2.1-win-arm64.exe'
  const x64 = 'TJC-Information-1.2.1-win-x64.exe'
  const body = withInstallInstructions('', 'v1.2.1', [arm, x64])
  assert.ok(body.includes(`Windows on Arm (ARM64) | [${arm}](https://github.com/calebchanwy/tjc-information/releases/download/v1.2.1/${arm})`))
  assert.ok(body.includes(`ARM-based processor, download **${arm}**`))
  assert.ok(body.includes(`x64-based processor, download **${x64}**`))
  for (const file of [arm, x64]) assert.ok(body.includes(`Get-FileHash "$HOME\\Downloads\\${file}"`))
})

test('download columns, checksums and Linux instructions distinguish editions regardless of asset order', () => {
  const suffixes = ['win-x64.exe', 'win-arm64.exe', 'linux-amd64.deb', 'linux-x86_64.AppImage', 'mac-arm64.dmg', 'mac-x64.dmg']
  const standard = suffixes.map(suffix => `TJC-Information-1.6.0-rc.1-${suffix}`)
  const extended = suffixes.map(suffix => `TJC-Information-Extended-1.6.0-rc.1-${suffix}`)
  const files = [...extended, ...standard, 'TJC-Information-1.5.4-win-x64.exe']
  const body = withInstallInstructions(changelog, 'v1.6.0-rc.1', files)
  assert.match(body, /\| Your computer \| Standard \| Extended \|/)
  for (const [index, name] of standard.entries()) {
    const row = body.split('\n').find(line => line.includes(`[${name}]`))
    assert.ok(row.includes(`/${name}) | [${extended[index]}]`))
  }
  assert.doesNotMatch(body, /1\.5\.4-win-x64/)
  for (const names of [standard, extended]) {
    assert.ok(body.includes(`Get-FileHash "$HOME\\Downloads\\${names[0]}"`))
    assert.ok(body.includes(`Get-FileHash "$HOME\\Downloads\\${names[1]}"`))
    assert.ok(body.includes(`sudo apt install ./${names[2]}`))
    assert.ok(body.includes(`chmod +x ${names[3]}`))
  }
  assert.equal(withInstallInstructions(body, 'v1.6.0-rc.1', files.reverse()), body)
})

test('partial dual releases do not substitute another edition and old releases keep a single column', () => {
  const mac = 'TJC-Information-Extended-1.2.0-mac-x64.dmg'
  const partial = withInstallInstructions('', 'v1.2.0', [mac, ...assets])
  assert.ok(partial.includes(`Mac with an Intel processor | — | [${mac}]`))
  const old = withInstallInstructions('', 'v1.0.0', ['TJC-Service-1.0.0-win-x64.exe'])
  assert.match(old, /File to download/)
  assert.match(old, /\[TJC-Service-1\.0\.0-win-x64\.exe\]/)
  assert.doesNotMatch(old, /Extended/)
})

function notes(version) {
  return withInstallInstructions('', `v${version}`, [
    `TJC-Information-${version}-win-x64.exe`, `TJC-Information-Extended-${version}-win-x64.exe`
  ])
}

test('the phone remote moves to Extended without changing historical v1.6.0 instructions', () => {
  for (const version of ['1.6.0-rc.1', '1.6.0']) {
    assert.match(notes(version), /Choose \*\*Standard\*\* for presentations and the phone remote/)
  }
  for (const version of ['1.6.1-rc.1', '1.6.1', '1.7.0']) {
    assert.match(notes(version), /Choose \*\*Extended\*\* to keep the phone or tablet remote/)
    assert.match(notes(version), /Settings → Local network remote/)
    assert.doesNotMatch(notes(version), /presentations and the phone remote/)
  }
})

test('only Extended downloads from v1.6.2 onward advertise OBSBOT camera control', () => {
  for (const version of ['1.6.0', '1.6.1-rc.1', '1.6.1']) {
    assert.doesNotMatch(notes(version), /OBSBOT/)
  }
  for (const version of ['1.6.2-rc.1', '1.6.2', '1.6.10', '1.10.0', '2.0.0']) {
    assert.match(notes(version), /Choose \*\*Extended\*\*.*Control4 or OBSBOT USB cameras/)
  }
  assert.doesNotMatch(withInstallInstructions('', 'v1.6.2', ['TJC-Information-1.6.2-win-x64.exe']), /OBSBOT/)
})

test('release notes update an existing installation section in place and are idempotent', () => {
  const first = withInstallInstructions(`Intro\n\n${changelog}`, 'v1.2.0', assets)
  const edited = first.replace('Download the file for your computer', 'Outdated text')
  const updated = withInstallInstructions(edited, 'v1.2.0', assets)

  assert.equal(updated, first)
  assert.equal(withInstallInstructions(updated, 'v1.2.0', assets), updated)
  assert.ok(updated.endsWith(`<!-- install-instructions:end -->\n\nIntro\n\n${changelog}`))
  assert.match(withInstallInstructions('', 'v1.0.4', assets), /invalid signature/)
})
