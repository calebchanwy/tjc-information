# True Jesus Church Information

[![Build, test and release](https://github.com/calebchanwy/tjc-information/actions/workflows/build-release.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/build-release.yml)

## Features

- Project bilingual service titles, Bible references, hymns, Communion,
  welcome and clock, prayer, announcements, and other service slides.
- Preview drafts separately from live output. Save manual edits with
  **Update slide**; Enter applies one Bible field. Slide edits reach the
  projector only when that slide is live.
- Search, highlight, and reorder hymn plans. Customize text, layouts, slide
  visibility, clock settings, projector display, and aspect ratio.
- Create custom slides or embed HTTPS websites and Google Slides.
- Show bilingual device reminders with matching muted-device icons.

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

## Setup

Development requires [Node.js](https://nodejs.org/) 22.12 or later and npm.

```sh
git clone https://github.com/calebchanwy/tjc-service.git
cd tjc-service
npm ci
npm run build:css
npm start
```

On macOS, `npm start` caches a branded copy of the Electron bundle under
`node_modules/.cache` so the Dock shows **True Jesus Church Information**.
It still runs the source checkout and uses the existing development data.

Connect a projector and choose its display in **Settings**. For CSS
development, use `npm run watch:css`.

## Deployment

Download a build from [GitHub Releases](https://github.com/calebchanwy/tjc-service/releases):
Windows x64 (`.exe`), macOS Intel or Apple Silicon (`.dmg` or `.zip`), or
Linux x64 (`.AppImage` or `.deb`). Node.js is not needed to run the app.
Linux AppImages may require executable permission and FUSE. Updates are
downloaded manually from GitHub Releases; the app has no auto-update feed.
Check the installed version in **Settings**.

All releases are unsigned and do not require code-signing credentials.
Windows SmartScreen may warn, and macOS Gatekeeper may block the app until it
is approved in Privacy & Security. Only bypass these warnings if you trust
the download source. Releases include SHA-256 checksums.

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
communication, display preferences and service-type presets. The
[build workflow](.github/workflows/build-release.yml) also runs tests and
packages each supported platform on pushes, pull requests and manual runs.
Workflow artifacts are retained for 14 days.

## Release

Update the version, commit the version changes, and push a matching tag:

```sh
npm version 1.1.0-rc.1 --no-git-tag-version
# Commit package.json and package-lock.json before tagging.
git tag v1.1.0-rc.1
git push origin v1.1.0-rc.1
```

Use `vX.Y.Z-rc.N` for a release candidate or `vX.Y.Z` for a stable release.
The tag must match `package.json`. Once every build succeeds, GitHub Actions
publishes the installers and checksums; release candidates are marked
**Pre-release**. Rerunning the workflow replaces existing release assets.

Licensed under [MIT](LICENSE).
