# True Jesus Church Information

[![Build](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml)
[![Test](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml)
[![Lint](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml)
[![Release](https://img.shields.io/github/v/release/calebchanwy/tjc-information?label=release)](https://github.com/calebchanwy/tjc-information/releases/latest)

A desktop app for preparing and projecting bilingual worship-service slides.

**[User guides](https://calebchanwy.github.io/tjc-information/)** — concise,
illustrated tasks grouped into setup, slide preparation, live operation and maintenance.

## Download

Get the [latest release](https://github.com/calebchanwy/tjc-information/releases/latest)
and choose the installer for your computer:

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
- [Phone or tablet remote](https://calebchanwy.github.io/tjc-information/remote.html) — QR pairing, live preview and navigation.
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
- Optional pairing-code-protected local-network remote for live slide selection,
  live projector previews, PDF pages, Google Slides navigation and blank screen.
  Enable in Settings; scan a locally generated QR code and enter the pairing code.
- Optional Control4 sign-in and lighting scenes through the unofficial
  `pyControl4` integration. Enable it in Settings and independently verify the
  controller's certificate before signing in. OS 2.9 support is experimental
  and has not been verified against a controller. Playable room-source discovery on
  Control4 OS 2 is not yet supported. Account credentials can be saved using
  the operating system's protected storage and removed from the Control4 tab;
  they are not included in settings backups.

## Updates and backups

Follow the [update and backup guide](https://calebchanwy.github.io/tjc-information/settings.html#updates)
after worship. Updates are manual; restore replaces saved data and restarts the app.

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

Install the pinned dependencies in `requirements-control4.txt` using Python
3.11 or later before running `npm run package`; the package builds and bundles
the Control4 helper for the current operating system and architecture. Set
`SIDECAR_PYTHON` to that interpreter when it is not the default `python`.
Development runs also use this variable to launch the source helper; without it,
run `npm run build:sidecar` before using Control4. The integration uses an
unofficial library and requires the Control4 account used by the mobile app.

Run `npm run package` to create local installers in `dist/`. Translations are
in `src/i18n/`; `npm test` checks that language files stay in sync.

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

Update the package version, commit and push the change, then push a matching
version tag. For example:

```sh
npm version 1.2.2 --no-git-tag-version
git add package.json package-lock.json
git commit -m "Release v1.2.2"
git tag v1.2.2
git push origin main v1.2.2
```

The release workflow runs lint, tests, and platform builds before publishing
installers and checksums. macOS builds are ad-hoc signed but not notarized.

Licensed under [MIT](LICENSE).
