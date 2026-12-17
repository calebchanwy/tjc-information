# True Jesus Church Information

[![Build](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml)
[![Test](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml)
[![Lint](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml)
[![Release](https://img.shields.io/github/v/release/calebchanwy/tjc-information?label=release)](https://github.com/calebchanwy/tjc-information/releases/latest)

True Jesus Church Information is a desktop app for managing and projecting
bilingual worship-service slides. Prepare and preview service content in the
admin window, then send slides to a separate projector display.

**[User guides](https://calebchanwy.github.io/tjc-information/)** &mdash;
install the app, set up the projector and run a service.

## Download and install

Open the **[latest release](https://github.com/calebchanwy/tjc-information/releases/latest)**,
expand **Assets**, and choose the installer for your platform and processor.
Skip the **Source code** downloads. You don't need Node.js or npm to run the app.

| Your computer | Download and install |
| --- | --- |
| **Windows 10 or 11 (Intel or AMD)** | Download `-win-x64.exe` and follow the [Windows steps](#install-on-windows) below. |
| **Windows on Arm (ARM64)** | Download `-win-arm64.exe` and follow the same Windows steps. |
| **Mac with Apple Silicon** | Download `-mac-arm64.dmg`. Open it, drag the app into **Applications**, and launch it from there. |
| **Mac with Intel** | Download `-mac-x64.dmg` and follow the same steps. To check which Mac you have, open **Apple menu → About This Mac**. |
| **Linux x64** | On Debian or Ubuntu, open the `-linux-amd64.deb` in your package installer. For other distributions, download `-linux-x86_64.AppImage`, make it executable, and run it. AppImages may require FUSE. |

These downloads are not signed by a verified developer, and macOS builds are
not notarized by Apple. Your browser, Windows SmartScreen or macOS Gatekeeper
may warn you or block the app. Only approve it if you downloaded it from this
repository's release page and your organisation allows it. On macOS, after
trying to open the app, you may be able to approve it under **System Settings →
Privacy & Security → Open Anyway**. See
[Apple's guidance](https://support.apple.com/en-us/102445). Every release page
also lists these steps with direct links to that release's files.

The macOS Apple Silicon app in v1.0.4 has an invalid bundle signature and may
be reported as damaged. Do not bypass a damaged-app warning: use a later
release when available. Starting with builds containing the signature fix,
macOS apps are ad-hoc signed to seal the bundle, but this does not verify the
developer or replace Apple notarization.

### Install on Windows

1. Check **Settings → System → About → System type**. For an ARM-based processor,
   download `TJC-Information-<version>-win-arm64.exe`. For an x64-based processor,
   download `TJC-Information-<version>-win-x64.exe`. If your browser says the
   file isn't commonly downloaded, choose to keep it. In Microsoft Edge, select
   **…** (More actions) → **Keep** → **Show more** → **Keep anyway**.
2. Open the downloaded file. Windows shows **Windows protected your PC** because
   the app is from an unknown publisher. Select **More info**, check that the
   app is the file you downloaded and the publisher is **Unknown publisher**,
   then select **Run anyway**. If **Open File - Security Warning** appears
   instead, select **Run**.
3. In the installer, keep **Only for me** and select **Next**. Keep the
   suggested folder or choose another, then select **Install**.
4. Select **Finish** to open the app. Later, open **True Jesus Church
   Information** from the Start menu or desktop shortcut.

If **Run anyway** isn't offered, Windows is set to block apps from unknown
publishers, for example by Smart App Control or your organisation's policy.
Ask whoever manages the computer; don't turn off Windows security just for this
app. To check a download, run `Get-FileHash` on it in PowerShell and compare the
hash with the matching line in the release's `SHA256SUMS.txt`.

### First launch

Go to **Settings → Projector monitor**, select your display and click **Apply & save**.
The Welcome / clock slide always shows the current local date, updating at
midnight; its clock format can be changed in that slide's content editor.
Under **Service → More slides → Welcome / clock**, add events and enable
**Show next session**. Times use the computer's local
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

On macOS, save drafts and quit with **Command-Q** before choosing **Replace**.
Use the same Mac account. Saved slides, schedules, projector choices and
Control Center preferences live outside the app in
`~/Library/Application Support/tjc-information/profile.json`. The first launch
imports existing data without deleting the old files. Don't remove the
Application Support folder when updating.

### Back up and restore

Use **Settings → Slides and settings → Back up** to save a JSON file somewhere
safe. It includes saved drafts, not unsaved edits. **Restore from file** checks
the backup before asking to replace your data and restart, interrupting projection.
The previous profile is kept alongside the new one as `before-restore.json`.
If the Mac still has a v1.0.0 profile, **Restore from v1.0.0** can recover it.
Back up your current settings first; restoring replaces rather than merges them.

## Features

- Project bilingual service titles, Bible references, hymns, Communion,
  welcome and clock, prayer, announcements, and other service slides.
- Switch slides from **Projector output**. If you select several slides while
  a switch is pending, only the latest selection goes next. **LIVE** changes
  when the app accepts the slide.
- **Save draft** saves manual edits without changing the projector. When the
  slide is live, **Save & update live slide** also updates the projector.
- Use the toolbar above multiline slide text to format a selection, change its
  size or colour, or highlight it. Apply headings, alignment, lists and indents
  to paragraphs. Undo, redo and clear formatting are available in each field.
- **How do I pray?** automatically emphasises text in “…” or 「…」 in both
  the editor and the projected slide.
- Enter applies the current Bible field and selects the next
  field's text for easy replacement, cycling from book to chapter to verse and
  back to the English book. Unchanged references aren't sent again. Use the
  up and down arrow keys to browse Bible book suggestions, then press Enter
  to select one.
- Search, highlight, and reorder hymn plans. The Service hymns slide centers
  the hymn heading and numbers together between the divider and footer.
- Customize text, layouts, slide visibility, clock settings, projector display,
  and aspect ratio. Both columns of a two-column text layout default to black.
  Use **Personalisation** to change either column's colour.
- Choose **Add custom slide** or enable **Embed a website** on a supported slide to
  show an HTTPS website or published Google Slides deck. **Previous slide** and
  **Next slide** keep focus and process rapid clicks in order.
- Show a compact, single-row bilingual device reminder footer with muted-device icons.
- Switch the Control Center between English and Chinese with the language
  toggle in its header. The choice is remembered on this device. Projected
  slides stay bilingual either way.

## Architecture

```mermaid
flowchart LR
    Admin["Admin window<br/>Draft editor and preview"]
    Profile[("Local profile<br/>Slides, preferences and projector settings")]
    Renderer["Shared presentation renderer<br/>Normalisation, layout and fitting"]
    Bridge["Preload bridge<br/>Context-isolated IPC"]
    Main["Electron main process<br/>Live slide and display management"]
    Projector["Projector window<br/>Live display"]
    Website["Optional HTTPS website<br/>Sandboxed iframe"]

    Admin -->|"Preview"| Renderer
    Admin <-->|"Slides and settings"| Bridge
    Bridge <--> Main
    Main <--> Profile
    Main -->|"Live slide via IPC"| Projector
    Projector --> Renderer
    Renderer -.->|"When embedding is enabled"| Website
```

The shared renderer in [`src/presentation.js`](src/presentation.js) is used by
both windows. Drafts are stored locally; live output changes only when sent.
The control centre uses navy and the Pantone 314 C blue accent from the
[TJC identity guidelines](https://identity.tjc.org/). The bundled fonts
include their SIL Open Font Licenses.

Every language has its own phrase file in `src/i18n/` (for example,
[`en.js`](src/i18n/en.js) and [`zh-Hant.js`](src/i18n/zh-Hant.js)). To add a
language, copy one of these files, give it the language's BCP 47 code and own
name, and translate each phrase, keeping `{placeholders}` unchanged. Register
the new file in the language loader in `src/admin.html` and `src/i18n/i18n.js`.
The toggle lists it automatically, and `npm test` reports missing or
mismatched phrases.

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
