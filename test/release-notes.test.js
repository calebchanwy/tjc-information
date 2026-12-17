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

test('release notes update an existing installation section in place and are idempotent', () => {
  const first = withInstallInstructions(`Intro\n\n${changelog}`, 'v1.2.0', assets)
  const edited = first.replace('Download the file for your computer', 'Outdated text')
  const updated = withInstallInstructions(edited, 'v1.2.0', assets)

  assert.equal(updated, first)
  assert.equal(withInstallInstructions(updated, 'v1.2.0', assets), updated)
  assert.ok(updated.endsWith(`<!-- install-instructions:end -->\n\nIntro\n\n${changelog}`))
  assert.match(withInstallInstructions('', 'v1.0.4', assets), /invalid signature/)
})
