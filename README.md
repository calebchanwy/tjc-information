# True Jesus Church Information

[![Build, test and release](https://github.com/calebchanwy/tjc-information/actions/workflows/build-release.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/build-release.yml)

## Overview

True Jesus Church Information is an Electron desktop app for preparing and projecting church
service slides. The control centre maintains separate drafts and a live
projector display, with bilingual titles and Bible references, hymn plans,
Communion, announcements and other service slides.

- For manual slides, click **Update slide** to save edits locally. It also
  sends the changes if the slide is already live. The **Draft saved** badge
  confirms the draft matches local storage, regardless of what is projected.
  Bible reference, Service hymns, and Hymnal save automatically and do not
  show the badge. English/Chinese titles and Service Type are shared and
  update the live slide automatically. Use **Projector output** to switch
  slides.
- Tab cycles through the chosen Bible book language, **Chapter**, and
  **Verse / range**, then back to that book field. Shift+Tab cycles backwards;
  Escape moves focus to the slide picker.
  Press Enter in a book field to choose the first suggestion and move to
  **Chapter**; press Enter again to move to **Verse / range**. A nonblank
  edited verse updates a live Bible reference when you press Enter or leave
  the field, but never switches to it.
- Service hymns and Hymnal edits update the projector immediately while their
  slide is live. Otherwise, edits are saved without changing the projector.
- An empty Bible reference or Service hymns slide shows the Service title
  instead, while **Projector output** still marks the selected card as live.
  The original draft remains editable.
- Use **Reset sermon and hymns** to the right of **Service Type** to clear both
  titles, the service type, the Bible reference, and the Service hymns plan
  after confirmation. Other slide content, appearance, settings, and the live
  projector are unchanged.
- In hymn search, use Up or Down to highlight a result and Enter to add it.
  In the plan, click the circle to highlight a hymn. Click it again to
  clear the highlight, or drag the hymn row to reorder it.
- On the Holy Communion slide, Bread and Cup instructions fit independently
  within their own spaces without shrinking the headings or the other section.
- The **Silence devices** slide pairs a high-contrast bilingual reminder with
  muted phone and notification icons. The Welcome slide uses the same icons
  when its device reminder is enabled.
- On **Welcome / clock**, the default time matches the width of the date and
  divider. A smaller custom clock size is preserved.
- When the editor has enough room, paired text fields sit side by side,
  and the hymn plan sits alongside other slide controls.
- The sidebar starts collapsed with the white TJC dove. Use the arrow at
  the bottom to show the full logo and navigation labels.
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
  or **Show less** at the bottom to collapse it. The projector list is always
  visible, with **Blank screen** as its last card.
- In **Personalisation**, select a slide and then the **Text to style**.
  Change its font, size, colour, alignment, emphasis, line spacing, or letter
  spacing and check the draft preview without affecting the projector.
  Choose **Slide default** to restore a text field's original font, emphasis,
  alignment, or line spacing. English titles on Service title, Service hymns,
  and Bible reference slides default to Source Sans Pro Semibold. **Settings**
  controls the Welcome slide date and clock format, projector monitor and
  aspect ratio, preview proportions, and hymn limits. A fixed projector ratio
  adds black bars as needed; the automatic preview follows the live ratio.
- Some slides can display an HTTPS website instead. The embed setting and URL
  autosave, so **Update slide** and the draft badge are hidden while embedding.
  Published Google Slides links open without the Google Slides player bar. Select the deck from
  **Projector output** to show it. The live preview
  and **Previous slide** and **Next slide** controls appear only while a Google
  Slides deck is on the projector. The preview refreshes faster just after
  navigation and pauses when the Service tab or admin window is hidden.
  External sites require internet access and may block embedding.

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

Tagged releases require signed Windows builds and signed, notarized macOS
builds. Linux packages and ordinary workflow artifacts are unsigned. Windows
SmartScreen may still warn for a newly signed application; follow your
organisation's security policy. Releases include SHA-256 checksums.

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
