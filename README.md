# True Jesus Church Information

[![Build](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml)
[![Test](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml)
[![Lint](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml)
[![Release](https://img.shields.io/github/v/release/calebchanwy/tjc-information?label=release)](https://github.com/calebchanwy/tjc-information/releases/latest)

True Jesus Church Information is a desktop app for managing and projecting
bilingual worship-service slides. Prepare and preview service content in the
admin window, then send slides to a separate projector display.

## Download and install

Open the **[latest release](https://github.com/calebchanwy/tjc-information/releases/latest)**,
expand **Assets**, and choose the installer for your platform and processor.
Skip the **Source code** downloads. You don't need Node.js or npm to run the app.

| Your computer | Download and install |
| --- | --- |
| **Windows x64** | Download `-win-x64.exe`, double-click it, and follow the installer. Open **True Jesus Church Information** from Start. |
| **Mac with Apple Silicon** | Download `-mac-arm64.dmg`. Open it, drag the app into **Applications**, and launch it from there. |
| **Mac with Intel** | Download `-mac-x64.dmg` and follow the same steps. To check which Mac you have, open **Apple menu → About This Mac**. |
| **Linux x64** | On Debian or Ubuntu, open the `-linux-amd64.deb` in your package installer. For other distributions, download `-linux-x86_64.AppImage`, make it executable, and run it. AppImages may require FUSE. |

These downloads are not signed by a verified developer, and macOS builds are
not notarized by Apple. Windows SmartScreen or macOS Gatekeeper may warn or
block the app. Only approve it if you trust the download source and your
organisation allows it. On macOS, after trying to open the app, you may be
able to approve it under **System Settings → Privacy & Security → Open Anyway**.
See [Apple's guidance](https://support.apple.com/en-us/102445).

The macOS Apple Silicon app in v1.0.4 has an invalid bundle signature and may
be reported as damaged. Do not bypass a damaged-app warning: use a later
release when available. Starting with builds containing the signature fix,
macOS apps are ad-hoc signed to seal the bundle, but this does not verify the
developer or replace Apple notarization.

After launch, go to **Settings → Projector monitor** to select your display.
The Welcome / clock slide always shows the current local date, updating at
midnight; its clock format can be changed in that slide's content editor.
Add weekly services under **Service → Edit content → Welcome / clock** to show the
next upcoming service on the Welcome slide. Times use the computer's local
time zone. Once a service starts, the slide advances to the next start time.
The schedule can be disabled without deleting its entries.
Schedule changes save automatically when each event is complete; an incomplete
edit leaves the last saved event in place until the edit is completed.
One-time special events replace all weekly services on the same calendar day.

## Updating

The desktop app checks GitHub Releases on launch and offers to open the
installer when a newer stable version is available. You can also check from
**Settings → App updates → Check for updates**. **Download from GitHub** opens
the installer for your device in your browser. When ready, close the app and run
the installer, replace the app in **Applications** on macOS, or replace your
old AppImage on Linux. Nothing installs or restarts automatically.

## Features

- Project bilingual service titles, Bible references, hymns, Communion,
  welcome and clock, prayer, announcements, and other service slides.
- Switch slides from **Projector output**. If you select several slides while
  a switch is pending, only the latest selection goes next. **LIVE** changes
  when the app accepts the slide.
- Preview drafts separately from live output. Save manual edits with
  **Update slide**; Enter applies the current Bible field and selects the next
  field's text for easy replacement, cycling from book to chapter to verse and
  back to the English book. Use the up and down arrow keys to browse Bible
  book suggestions, then press Enter to select one.
  Unchanged built-in slides without a saved draft show **Using defaults**.
  Slide edits reach the projector only when that slide is live.
- Search, highlight, and reorder hymn plans. The Service hymns slide centers
  the hymn heading and numbers together between the divider and footer.
- Customize text, layouts, slide visibility, clock settings, projector display,
  and aspect ratio. Both columns of a two-column text layout default to black.
  Use **Personalisation** to change either column's colour.
- Create custom slides or enable **Embed a website** on a supported slide to
  show an HTTPS website or published Google Slides deck.
- Show a compact, single-row bilingual device reminder footer with muted-device icons.

## Architecture

```mermaid
flowchart LR
    Admin["Admin window<br/>Draft editor and preview"]
    Drafts[("Local storage<br/>Drafts and settings")]
    Renderer["Shared presentation renderer<br/>Normalisation, layout and fitting"]
    Bridge["Preload bridge<br/>Context-isolated IPC"]
    Main["Electron main process<br/>Live slide and display management"]
    Devices[("Device settings<br/>Saved projector monitor")]
    Projector["Projector window<br/>Live display"]
    Website["Optional HTTPS website<br/>Sandboxed iframe"]

    Admin <--> Drafts
    Admin -->|"Preview"| Renderer
    Admin -->|"Show / update slide / monitor selection"| Bridge
    Bridge <--> Main
    Main <--> Devices
    Main -->|"Live slide via IPC"| Projector
    Projector --> Renderer
    Renderer -.->|"When embedding is enabled"| Website
```

The shared renderer in [`src/presentation.js`](src/presentation.js) is used by
both windows. Drafts are stored locally; live output changes only when sent.
The control centre uses navy and the Pantone 314 C blue accent from the
[TJC identity guidelines](https://identity.tjc.org/). The bundled fonts
include their SIL Open Font Licenses.

## Developer setup

Development requires [Node.js](https://nodejs.org/) 22.12 or later and npm.

```sh
git clone https://github.com/calebchanwy/tjc-information.git
cd tjc-information
npm ci
npm run lint
npm test
npm run build:css
npm start
```

On macOS, `npm start` caches a branded copy of the Electron bundle under
`node_modules/.cache` so the Dock shows **True Jesus Church Information**.
It still runs the source checkout and uses the existing development data.

For CSS development, use `npm run watch:css`.

## Local packaging

To package locally, run `npm run package`; files are written to `dist/`.
Platform-specific packaging tools may be required. The macOS build and Dock
use a rounded-square dove icon; Windows and Linux use their existing artwork.

The project pins an electron-builder 27 prerelease to use its patched
packaging dependencies. The `node-gyp` override keeps its archive dependency
on patched `tar` 8 until upstream makes that update.

## Testing

```sh
npm test
```

The Node.js test suite covers slide rendering and normalisation, projector
communication, display preferences and service-type presets. Separate
[lint](.github/workflows/lint.yml), [test](.github/workflows/test.yml), and
[build](.github/workflows/build.yml) workflows run on pushes, pull requests
and manual runs. Build artifacts are retained for 14 days.

## Release

Update the version, commit the version changes, and push a matching tag:

```sh
npm version 1.1.0-rc.1 --no-git-tag-version
# Commit package.json and package-lock.json before tagging.
git tag v1.1.0-rc.1
git push origin v1.1.0-rc.1
```

Use `vX.Y.Z-rc.N` for a release candidate or `vX.Y.Z` for a stable release.
The tag must match `package.json`. The [release workflow](.github/workflows/release.yml)
reruns lint, tests and platform builds for the tag, then publishes installers
and checksums if they all pass. macOS builds are ad-hoc signed and their
bundle signatures are verified, but are not Developer ID signed or notarized.
Release candidates are marked **Pre-release**.
Rerunning the workflow replaces existing release assets.

Licensed under [MIT](LICENSE).
