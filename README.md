# True Jesus Church Information

[![Build](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/build.yml)
[![Test](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/test.yml)
[![Lint](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml/badge.svg)](https://github.com/calebchanwy/tjc-information/actions/workflows/lint.yml)
[![Release](https://img.shields.io/github/v/release/calebchanwy/tjc-information?label=release)](https://github.com/calebchanwy/tjc-information/releases/latest)

A desktop app for preparing and projecting bilingual worship-service slides.

**[User guides](https://calebchanwy.github.io/tjc-information/)** — installation,
projector setup, and instructions for running a service.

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

## First launch

Open **Settings → Languages** to choose the Control Center language and the
primary/secondary projector languages independently. Use English plus Traditional
or Simplified Chinese, in either order. Built-in text follows the chosen script;
your own wording is not translated.

Connect the projector and set it as an extended display in your computer's
display settings. In the app, select it under **Settings → Projector monitor**
and click **Apply & save**. Prepare slides in the editor and select
**Projector output** to show them.

**Save draft** stores your edits. **Save & update live slide** also
sends changes to the projector when that slide is live.
Some shared fields and preferences update live automatically; use **Blank screen**
to prepare privately.

## Guides by task

- [Start here](https://calebchanwy.github.io/tjc-information/) — first launch and service checklist.
- [Install and connect](https://calebchanwy.github.io/tjc-information/setup.html) — downloads and projector setup.
- [Displaying slides](https://calebchanwy.github.io/tjc-information/displaying.html) — drafts, live updates and output order.
- [Editing and appearance](https://calebchanwy.github.io/tjc-information/customise.html) — formatting and custom slides.
- [Bible references](https://calebchanwy.github.io/tjc-information/bible.html) — book, chapter and verse controls.
- [Sermons and hymns](https://calebchanwy.github.io/tjc-information/service.html) — titles, hymn plans and Communion.
- [Welcome and notices](https://calebchanwy.github.io/tjc-information/slides.html) — clock, schedules and announcements.
- [Websites and videos](https://calebchanwy.github.io/tjc-information/google-slides.html) — embedding and Google Slides.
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
- Display local PDFs offline with page previews and Previous/Next controls.
  PDFs remain linked to their original files and are not included in backups.

## Updates and backups

The app checks for updates on launch and links to the installer; it does not
install or restart automatically. Close the app before updating. Run the new
installer on Windows, replace the app in **Applications** on macOS using the
same user account, or replace the AppImage on Linux. Saved slides and settings
are stored separately from the app.

Use **Settings → Slides and settings → Back up** to save your data. Restoring a
backup replaces the current data and restarts the app.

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

Run `npm run package` to create local installers in `dist/`. Translations are
in `src/i18n/`; `npm test` checks that language files stay in sync.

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
