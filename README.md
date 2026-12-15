# TJC Service

[![Build, test and release](https://github.com/calebchanwy/tjc-information/actions/workflows/build-release.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/build-release.yml)

## Overview

TJC Service is an Electron desktop app for preparing and projecting church
service slides. The control centre maintains separate drafts and a live
projector display, with bilingual titles and Bible references, hymn plans,
Communion, announcements and other service slides.

- Edits update the draft preview; select **Show slide** or **Publish this
  draft to projector** to change the live display.
- In a hymn plan, click the circle to highlight a hymn. Click it again to
  clear the highlight, or drag the hymn row to reorder it.
- Use **Settings → Slide visibility** to hide or restore Prayer requests,
  Announcements, and Service times without losing their drafts. Use the **+**
  card at the end of the slide list to create a custom title and content
  slide; use the red **×** on its card to delete it (you'll be asked to
  confirm). Custom slides, Prayer requests,
  Announcements, and Service times offer a visual **Content layout** picker:
  one column (left-aligned or centred), two equal columns, or two columns with
  a wider left or right side. Custom slides show **Additional content** only
  in two-column layouts; it is kept if you switch back. The editor's slide
  list starts with two rows. Choose **See more slides** to reveal the rest
  or **Show less** at the bottom to collapse it. The projector list collapses via its **Slides** heading,
  and **Blank screen** is its last card.
- In **Personalisation**, select a slide and then the **Text to style**.
  Change its font, size, or colour and check the draft preview without
  affecting the projector. Choose **Slide default** to restore the original
  font for a text field. **Settings**
  controls the Welcome slide date and clock format, projector monitor and
  aspect ratio, preview proportions, and hymn limits. A fixed projector ratio
  adds black bars as needed; the automatic preview follows the live ratio.
- Some slides can display an HTTPS website instead. Published Google Slides
  links open without the Google Slides player bar. In the editor, **Google
  Slides controls** replace the draft preview for those links. Showing a deck
  from **Projector output** opens its live projector preview and controls
  below **Choose a slide to edit**. Use **Previous slide** and **Next slide**
  there to navigate the live deck. External sites require
  internet access and may block embedding.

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
    Admin -->|"Publish / monitor selection"| Bridge
    Bridge <--> Main
    Main <--> Devices
    Main -->|"Live slide via IPC"| Projector
    Projector --> Renderer
    Renderer -.->|"When embedding is enabled"| Website
```

The shared renderer in [`src/presentation.js`](src/presentation.js) is used by
both windows. Drafts are stored locally; live output changes only when sent.
The [TJC identity guidelines](https://identity.tjc.org/) inform the design;
the bundled fonts include their SIL Open Font Licenses.

## Setup

Development requires [Node.js](https://nodejs.org/) 22.12 or later and npm.

```sh
git clone https://github.com/calebchanwy/tjc-service.git
cd tjc-service
npm ci
npm run build:css
npm start
```

Connect a projector and choose its display in **Settings**. For CSS
development, use `npm run watch:css`.

## Deployment

Download a build from [GitHub Releases](https://github.com/calebchanwy/tjc-service/releases):
Windows x64 (`.exe`), macOS Intel or Apple Silicon (`.dmg` or `.zip`), or
Linux x64 (`.AppImage` or `.deb`). Node.js is not needed to run the app.
Linux AppImages may require executable permission and FUSE. Updates are
downloaded manually from GitHub Releases; the app has no auto-update feed.

Tagged releases require signed Windows builds and signed, notarized macOS
builds. Linux packages and ordinary workflow artifacts are unsigned. Windows
SmartScreen may still warn for a newly signed application; follow your
organisation's security policy. Releases include SHA-256 checksums.

To package locally, run `npm run package`; files are written to `dist/`.
Platform-specific packaging tools may be required.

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

### Release signing setup

Signing requires paid accounts and credentials owned by the organisation;
configure these in GitHub **Settings → Secrets and variables → Actions**.
Never commit private keys or paste them into issues or chat. Tag builds fail
if any required value is missing or signature verification fails.

**macOS:** Enrol in the [Apple Developer Program](https://developer.apple.com/programs/),
create a Developer ID Application certificate, and export it with its private
key as a password-protected `.p12`. Add these repository secrets:

| Secret | Value |
| --- | --- |
| `MAC_CSC_LINK` | Base64-encoded `.p12` contents |
| `MAC_CSC_KEY_PASSWORD` | Password for the `.p12` |
| `APPLE_ID` | Apple Account email |
| `APPLE_APP_SPECIFIC_PASSWORD` | [App-specific password](https://support.apple.com/en-us/102654) for that account |
| `APPLE_TEAM_ID` | Apple Developer team ID |

For example, `base64 -i certificate.p12 | tr -d '\n'` generates the secret
value on macOS. Handle the output privately. The workflow enables Hardened
Runtime, notarizes with Apple, and verifies the app signature and stapled
ticket. See [electron-builder notarization](https://www.electron.build/v26/docs/notarization/).

**Windows:** Set up [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart),
formerly Trusted Signing: create a signing account, complete identity
validation, create a certificate profile, and grant the Entra application
the **Certificate Profile Signer** role. Public Trust eligibility and Azure
charges apply. Add these repository secrets:

| Secret | Value |
| --- | --- |
| `AZURE_TENANT_ID` | Microsoft Entra tenant ID |
| `AZURE_CLIENT_ID` | Application (client) ID |
| `AZURE_CLIENT_SECRET` | Client secret **value** |

Add these repository **variables**:

| Variable | Value |
| --- | --- |
| `AZURE_SIGNING_ENDPOINT` | Endpoint for the signing account's region |
| `AZURE_SIGNING_ACCOUNT` | Artifact Signing account name |
| `AZURE_SIGNING_PROFILE` | Certificate profile name |
| `AZURE_SIGNING_PUBLISHER` | Full certificate subject (distinguished name), e.g. `CN=Publisher, O=Publisher, C=US`; a bare common name is no longer accepted |

The Windows runner signs the application and installer and verifies both
signatures and timestamps. Pull requests, branch builds, and manually
dispatched builds remain unsigned and do not receive signing secrets.
Protect release tags and restrict who can update workflows and secrets.
Signing requires the credentials above; it cannot be completed by the
repository configuration alone.

Licensed under [MIT](LICENSE).
