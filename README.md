# True Jesus Church Information

[![Build](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml)
[![Test](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml)
[![Lint](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml)
[![Release](https://img.shields.io/github/v/release/calebchanwy/tjc-information?label=release)](https://github.com/calebchanwy/tjc-information/releases/latest)

A desktop app for preparing and projecting bilingual worship-service slides.

**[User guides](https://calebchanwy.github.io/tjc-information/)** — concise,
illustrated tasks grouped into setup, slide preparation, live operation and maintenance.

## Download

Open the [latest release](https://github.com/calebchanwy/tjc-information/releases/latest)
and find the row for your computer. **From v1.6.1, choose Extended to keep
using the phone or tablet remote.** Updating Standard does not switch editions.

| Edition | Installer name starts with | Includes |
| --- | --- | --- |
| **Standard** | `TJC-Information-X.Y.Z-` | Presentations, PDFs, web embeds and desktop projector controls. |
| **Extended** | `TJC-Information-Extended-X.Y.Z-` | Everything in Standard plus the phone/tablet remote and optional integrations for Control4 and OBSBOT USB cameras. |

For OBSBOT camera control, install **Extended v1.6.2 or later** and enable
**Settings → Integrations → OBSBOT**.

`X.Y.Z` is the release version. The editions share one installation and user
profile. To switch, back up, quit the app and install the other edition using
the same account. This replaces the app but keeps your slides and settings.
Standard preserves integration preferences without loading the integrations.

| Computer | File |
| --- | --- |
| Windows 10 or 11 (Intel or AMD) | `-win-x64.exe` |
| Windows on Arm | `-win-arm64.exe` |
| Mac with Apple silicon | `-mac-arm64.dmg` |
| Mac with Intel | `-mac-x64.dmg` |
| Debian or Ubuntu Linux | `-linux-amd64.deb` |
| Other 64-bit Linux | `-linux-x86_64.AppImage` |

Downloads are not signed by a verified publisher, and macOS apps are not
notarized by Apple. Only run downloads from this repository's release page.
Windows or macOS may show a security warning; see the [installation guide](https://calebchanwy.github.io/tjc-information/setup.html).
Never bypass a macOS “app is damaged” warning.

## Guides by task

- [Start here](https://calebchanwy.github.io/tjc-information/) — the complete task directory.
- [Install and connect](https://calebchanwy.github.io/tjc-information/setup.html) — downloads and projector setup.
- [Displaying slides](https://calebchanwy.github.io/tjc-information/displaying.html) — drafts, live updates and output order.
- [Editing and appearance](https://calebchanwy.github.io/tjc-information/customise.html) — formatting and custom slides.
- [Bible references](https://calebchanwy.github.io/tjc-information/bible.html) — book, chapter and verse controls.
- [Sermons and hymns](https://calebchanwy.github.io/tjc-information/service.html) — titles, hymn plans and Communion.
- [Welcome and notices](https://calebchanwy.github.io/tjc-information/slides.html) — clock, schedules and announcements.
- [PDF documents](https://calebchanwy.github.io/tjc-information/pdf.html) — file selection, reload and automatic page updates.
- [Websites and videos](https://calebchanwy.github.io/tjc-information/google-slides.html) — embedding and Google Slides.
- [Phone or tablet remote](https://calebchanwy.github.io/tjc-information/remote.html) (Extended) — QR pairing, live preview and navigation.
- [Control4 room control](https://calebchanwy.github.io/tjc-information/control4.html) (Extended) — Watch, Listen, room volumes, device remotes and scenes.
- [OBSBOT cameras](https://calebchanwy.github.io/tjc-information/obsbot.html) (Extended) — connect over USB, frame the shot and recall presets.
- [Automations](https://calebchanwy.github.io/tjc-information/settings.html#automations) (Extended) — link live output, camera positions and Control4 scenes.
- [Settings and backups](https://calebchanwy.github.io/tjc-information/settings.html) — languages, preferences, updates and restore.

The GitHub Pages workflow publishes the static guides from `docs/` on pushes to
`main`. Screenshots and a short silent demonstration accompany the steps.

## Features

- Prepare English and Chinese service slides, including hymns, Bible references,
  announcements, welcome and clock, and prayer.
- Show the selected hymn’s English and Chinese titles below the hymn numbers, or
  turn them off in **Settings**. Chinese titles follow the UK hymnal numbering
  and are used with permission from the True Jesus Church.
- Hymnal and Communion hymn numbers are larger, with extra spacing on Communion.
- Format text with headings, lists, alignment, colour, and highlighting.
- Plan services and schedule upcoming sessions.
- Add custom slides and embed supported websites or published Google Slides.
- Use a separate projector display while editing and previewing slides.
  Reorder editing choices independently of projector output.
- Preview YouTube with a muted player and synchronized Play/Pause controls.
  The projector remains authoritative; independent ads and buffering may differ.
- Display local PDFs offline with page previews and Previous/Next controls.
  PDFs remain linked to their original files and are not included in backups.
- **Extended:** control live slides, projector previews, PDF pages, Google Slides,
  YouTube playback and blank screen from a browser on a trusted private network.
  Enable **Settings → Local network remote** for the session, scan a locally
  generated QR code and enter the pairing code. HTTP is not encrypted.
- **Extended:** optional Control4 integration for the Control Center, tested with
  Control4 OS 2.9. Choose **Watch** or **Listen** in a room, adjust volume
  and mute across rooms, turn a room off, or use configured device remotes,
  touch-screen buttons and macros. In **Settings → Integrations**, enable
  Control4 and choose **Configure**. Enter the controller address and select
  **Connect** (default port 5020). No account is needed. The local connection
  is unencrypted and has no password; use only a trusted private network.
  Enabling adds the sidebar tab without connecting. Disabling disconnects the
  controller and hides the tab without forgetting its address.
- **Extended:** enable OBSBOT under **Settings → Integrations**. Choose
  **Configure → Find cameras**, select a USB webcam and click **Connect**.
  Pan, tilt, zoom, focus and brightness depend on the controls reported by
  the device. Save up to three named views per camera. Tiny 2 Lite and Tiny 2
  can also expose onboard presets, tracking, HDR and sleep/wake. No OBSBOT
  Center, account or network connection is required. Use your video app for
  the picture; the Control Center does not capture video or audio.
- **Extended v1.6.3 or later:** connect equipment, then use **Settings →
  Integrations → Automations**. For example, show Hymnal to recall one OBSBOT
  view and Service hymns to recall another, or use a Control4 button to show a
  slide. Desktop and paired remote output changes count. Only device commands
  made in the app count, and automatic actions never start another rule. A
  rule reconnects its disconnected camera or last controller if that
  integration is enabled, but never switches devices.

## Updates and backups

Follow the [update and backup guide](https://calebchanwy.github.io/tjc-information/settings.html#updates)
after worship. **Settings → App updates** shows the installed version and
edition. Both launch and manual checks look for that edition only. Installation
is manual; restore replaces saved data and restarts the app.

## Development

Requires [Node.js](https://nodejs.org/) 22.13 or later and npm.

```sh
git clone https://github.com/calebchanwy/tjc-information.git
cd tjc-information
npm ci
npm run lint
npm test
npm run build:css
npm start
```

| Edition | Run from source | Build local installers | Output |
| --- | --- | --- | --- |
| Standard | `npm run start:standard` | `npm run package:standard` | `dist/standard/` |
| Extended | `npm run start:extended` | `npm run package:extended` | `dist/extended/` |

`npm start` runs Extended for development; `npm run package` builds Standard.
The packaged edition is embedded at build time, not selected by a launch flag.
Both builds verify the contents of `app.asar` before signing. Use
`npm run package:standard -- --dir` or `npm run package:extended -- --dir`
to check an unpacked app without building installers.
Standard excludes `src/remote/`, the `qrcode` dependency and `src/integrations/`.
In Extended the remote is a session control, not a saved integration switch.

### Building OBSBOT support

Extended builds the [USB helper](src/integrations/obsbot/native/) on the target
operating system. Development builds compile it on the first **Find cameras**.
Use Xcode Command Line Tools on macOS, a C++17 compiler and Linux V4L2/UVC
headers on Linux, or CMake and Visual Studio C++ tools with the Windows SDK
and target architecture installed on Windows. Packaged users do not need
build tools. Extended bundles the executable outside `app.asar`; Standard
includes neither the helper nor the integration.

The helper uses IOKit, V4L2 or DirectShow for standard webcam controls.
Model-specific USB commands are restricted to `3564:fef9` and `3564:fef8`.
See the [Tiny 2 Lite protocol measurements](https://github.com/Domatix/obsbot-control/blob/main/docs/PROTOCOL.md)
and [Tiny 2 USB protocol notes](https://github.com/lxman/obsbot-mcp/blob/master/PROTOCOL.md).
The automated camera tests use simulated devices. Check direction, preset
recall and concurrent access with the actual video app and camera before use.

### Adding a first-party integration

Use [Control4](src/integrations/control4/) as the example. Keep optional code
and assets in `src/integrations/<id>/`, not in the core tabs or preload.

1. Pick a stable lowercase ID and a unique tab name. In `manifest.json` supply
   `tab`, a `description` phrase key and an SVG `icon` path. Put `tabs.<Tab>`
   and namespaced phrases for `en`, `zh-Hant` and `zh-Hans` in `i18n.json`.
2. Export `manifest` and `createIntegration({ getSettings, saveSettings })`
   from `ipc.js`. Return `actions`, a `connected` getter and `disconnect()`.
   Validate each action's input and load the backend only when needed. Opening
   a panel or reading status must not initiate a connection. On disconnect,
   cancel pending connections and timers. Never resume a command on a new
   device session.
3. The registry owns `getState`, `setEnabled`, `disconnect`, the admin-frame
   check and a separate command queue per integration. Save only non-secret
   preferences with `saveSettings({ ... })`; the device profile and its JSON
   backups include them. `enabled` is reserved and `endpoint`, if used, is
   `{ host, port }`. Validate any module-specific fields before using them.
4. Supply `styles.css`, a hidden `.tab-panel` in `panel.html` with a matching
   `data-tab-panel`, and `panel.js`. Register `window.adminTabModules[tab].init`
   to accept `{ api, tab, onBusy, createPanelRefresh }` and return `enable()` and `disable()`.
   Restore local preferences on enable; clear UI state and timers on disable.
   For background reads, use [createPanelRefresh](src/integrations/panel-refresh.mjs)
   with `{ tab, ready, read, render, onError }`. Call the returned scheduler
   when readiness changes or a command starts or finishes. Only the visible
   panel polls, and a newer request supersedes a pending read. Return `true`
   from `onError` to retry; otherwise polling waits for the next request.
5. Add a lazy loader to [the registry](src/integrations/registry.js). There
   is no filesystem plugin discovery or third-party installation. Test the
   actions with simulated equipment and check both builds. Electron Builder
   includes production dependencies by default; keep any integration-only
   dependencies out of Standard as well.

To opt in to [automations](src/integrations/automations/rules.js), map each
discrete command in `manifest.automationActions` to a label phrase. Provide
`automationConfirm` for actions requiring a warning at setup. While connected,
expose one stable `automationDevice` per session with `id`, `name` and
`choices` (`{ method, value, name }`, where `value` is a positive integer).
Only a successful operator command can trigger rules. The registry checks
saved choices against the connected device and runs actions on the normal
queue without emitting triggers. Projector actions use the same draft and
preflight checks as manual output. Don't opt in polls, connections, sliders
or commands that overwrite stored settings. To let a rule reopen a
disconnected device, return `reconnect(deviceId)` from `createIntegration`.
Reconnect only that saved device and resolve to the session the panel shows,
or to nothing if it is absent. The panel then receives
`connected(session)`.

Core translations live in `src/i18n/`. `npm test` checks core, remote and
integration phrases and interpolation placeholders across all three languages.

### Performance verification

Run the focused operation-count and lifecycle regressions:

```sh
node --test test/performance-regressions.test.js test/pdf-presenter.test.js test/pdf-controls.test.js test/pdf-files.test.js test/remote-control-server.test.js test/remote-preview.test.js test/youtube-controls.test.js test/youtube-projector.test.js test/youtube-state-ipc.test.js
```

For real CPU, layout and allocation profiles, start Electron with debuggers:

```sh
npm exec electron -- --inspect=9229 --remote-debugging-port=9222 .
```

Attach to the main process on port 9229 and the renderer on port 9222. Compare
the same workload before/after: edits with the draft preview hidden, PDF
selection/reload and rapid document changes, and 60 seconds of remote preview
on static, clock and video slides. Record render/load counts, preview response
bytes, peak memory and wall time; regression operation counts are not latency
or total-memory measurements.

Hidden previews refresh on reveal; PDF inspection shares its preview document;
full PDF reads run one at a time. Unchanged remote JPEGs return no image body,
but captures still refresh so clocks and videos stay current. PDF reads already
returned to renderers can remain allocated, and serialization can increase
waiting time. Close-time settings flush remains synchronous to preserve durable
saves; profile large snapshots on slow storage before changing that handshake.

The v1.5.2 audit targets these concrete costs, in expected impact order. No
production latency baseline or SLA was supplied; these are mechanisms and
regression checks, not measured p95 or memory improvements.

| Hot path | Change and trade-off | Verification |
| --- | --- | --- |
| `PDFPresenter.load` | Reuse the reader's typed array instead of copying a complete PDF. PDF.js may transfer/detach the owned array. | Presenter tests assert input identity, including subarrays; profile large PDF selection and peak renderer memory. |
| Remote `poll` | State polling does not wait for preview download. Separate single-flight requests avoid duplicate previews, but state and image may briefly differ. | Remote preview tests stall image downloads, verify continued state requests and reject late images after commands. |
| PDF `serializeRead` | Limit waiting reads to 16; overflow fails explicitly rather than retaining unlimited tasks and timers. | PDF file tests hold a read, fill the queue, reject overflow, then verify recovery. |
| `PDFPresenter.stateFor` | Evict failed document loads so an unchanged file can retry; retain successfully loaded documents on page errors. | Presenter tests fail the first read and render again successfully with the same revision. |
| YouTube preview recovery polling | Fresh projector pushes use a two-second fallback instead of 500 ms: 0.5 rather than 2 scheduled checks/second while healthy. Missing updates restore faster polling. | YouTube tests assert both timer delays; profile 60 seconds of playback, pause/resume and buffering. |

For each workload, record main/renderer CPU profiles, allocation profiles and
peak memory before/after under identical inputs. For YouTube also record
command-to-state delay and absolute projector/preview time drift; test actual
embeds because simulated players cannot establish network or ad behavior.
No database is used, so query plans and N+1 database checks do not apply.

## Releases

Maintain both editions on `main`, not on separate release branches. Merge
tested feature work into `main`, update the package version there and push a
matching tag on the same commit. For example:

```sh
npm version 1.6.0 --no-git-tag-version
git add package.json package-lock.json
git commit -m "Release v1.6.0" -m "Version both editions together for the tagged installer builds."
git tag v1.6.0
git push origin main v1.6.0
```

The release workflow runs lint and tests, builds both editions for each
platform from that tag, and smoke-tests each Windows x64 installer. It checks
for both sets of downloads before publishing one release with checksums.
macOS builds are ad-hoc signed but not notarized.

Licensed under [MIT](LICENSE).
