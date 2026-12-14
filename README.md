# True Jesus Church Service Program
A desktop application providing information for worship attendees of the True Jesus Church


## Requirements
* [Node.js](https://nodejs.org/) 22.12 or later (development/builds only)
* [npm](https://www.npmjs.com/)

## Download the app

Download installers from [GitHub Releases](https://github.com/calebchanwy/tjc-service/releases):
Windows x64 (`.exe`), macOS Intel (`x64`) or Apple Silicon (`arm64`) (`.dmg`
or `.zip`), and Linux x64 (`.AppImage` or `.deb`). Node.js is not required to
run these downloads. Release candidates are marked **Pre-release**.
Linux AppImages may need executable permission and FUSE support.

Builds are currently unsigned and macOS builds are not notarized. Windows
SmartScreen and macOS Gatekeeper may warn or block launch; follow your device
administrator's policy and only install downloads you trust. SHA-256 checksums
are attached to tagged releases.

## Automated builds and releases

The [build workflow](.github/workflows/build-release.yml) installs locked
dependencies, runs the tests, builds CSS, and packages all four platform/
architecture combinations on pushes, pull requests, and manual runs.
Successful builds provide downloadable artifacts on the workflow run page
for 14 days. Tagged releases remain available on GitHub Releases.

To release, update `package.json` and `package-lock.json` to the intended
version, commit the changes, then push the matching tag:

```sh
npm version 1.1.0-rc.1 --no-git-tag-version
# Commit the version changes before tagging.
git tag v1.1.0-rc.1
git push origin v1.1.0-rc.1
```

Use `vX.Y.Z-rc.N` for release candidates or `vX.Y.Z` for stable releases.
Tag versions must exactly match `package.json`. GitHub publishes a release
only after every platform's tests and packaging succeed. The workflow uses
the repository's GitHub token; no release token or signing secrets are needed.
Rerunning a successful tagged workflow replaces the same release assets.

For local packaging, run `npm run package` (requires platform packaging
tools; CI supplies the supported operating systems). Outputs are in `dist/`.

## Installation

Clone this repository:
```
$ git clone git@github.com:calebchanwy/tjc-service.git
```

Install all required npm packages:
```
$ npm install
```

## Quick Start

Once installed all required dependencies, run the following command to start the application:
```
$ npm start 
```

## License
[MIT](https://github.com/calebchanwy/tjc-service/blob/main/LICENSE)

## Presenting a service

The Admin Center opens at 1000 × 700 and cannot be resized below that size,
keeping the sidebar and presentation workspace usable.

The **Service** tab supports welcome/clock, service title, service hymns, Bible
reference, hymnal, prayer requests, announcements, Holy Communion, prayer
instructions, device reminder, and service times slides.

- **Projector output** and **Edit content** are independent panels. Click a
  **Show slide** icon card to immediately publish that type's latest saved
  draft without switching the editor. The live card is marked **LIVE**.
  The compact workspace keeps projector controls beside the editor on desktop
  and stacks them on smaller screens. The draft preview is below the editing
  fields; projector output starts at the top of the left column, while shared
  title and Service Type fields sit above the editor in the right column
  without a separate panel or heading. The
  preview screen options are in **Settings** to keep everyday controls focused.
- Select a labeled icon card in the editor grid to see its editable fields.
  Service title is only in Projector output: edit its titles in the shared
  fields above, then click **Show Service title**.
  The choices are native radio controls: Tab focuses the selected card,
  arrow keys switch choices, and Space selects a focused choice. Each type keeps a separate
  draft, saved locally along with the shared titles, Service Type, reminder visibility,
  and input settings. Switching slides or tabs does not change the live screen.
- **Publish this draft to projector** publishes the editor's current draft.
  You can keep editing a different slide while another remains live; even
  edits to the live type do not appear until shown or published again.
  **Blank Projector** makes
  the output black without deleting drafts. The projector starts on the welcome clock.
- The welcome clock displays hours, minutes, and seconds (`hh:mm:ss`) and
  updates every second. Today's date updates at midnight;
  disable **Use today's date** to choose a fixed service date. Other content
  changes only when sent, including edits to the welcome wording.
- Bible book suggestions fill both languages when selected. Exact typed names
  also fill the counterpart when enabled in **Settings**; arbitrary titles
  and other bilingual text remain independently editable.
- Service hymns and Hymnal each have a distinct hymn plan inside **Edit content**.
  Add hymns by number/title, remove entries, and drag or use the move buttons to
  reorder. The plan directly updates the slide's draft hymn numbers; no copy
  step is required. Plans are saved separately with their slides and restored
  on launch. Communion has its own plan too. Changes appear live only when
  the slide is shown or published again.
  Click a plan entry's **selection circle** to make that hymn number bold and larger, with other
  visible numbers smaller and lighter. Numbers appear one per line. The group
  starts at the selected hymn, except near the end where the last full group
  remains visible. **Settings** saves separate maximums: service hymns defaults
  to 2, hymnal and Communion to 3, matching tjc-powerpoint. The complete plan
  and each slide's selected hymn are retained across edits and reloads.
  The separate **list-with-arrow** controls move a hymn earlier or later in
  the plan without changing which hymn is highlighted. Icon tooltips and
  accessible labels identify each action.
  The highlighted hymn has a filled circle with a check mark.
  Adding the first hymn to an empty plan automatically highlights it.
  Click the selected circle again to clear the highlight. With no selection,
  the first group is shown and all visible numbers are equally bold and dark.
  This unhighlighted state is saved with the slide draft.
- Enter English and Chinese requests, announcements, or service times one item
  per line. Either language may be used alone. Prayer instructions are prefilled
  and editable; quoted phrases are emphasized automatically. Communion has
  separate hymn, bread, and cup fields.
  In **Personalisation**, collapsible font/color controls independently style
  its hymns, Bread text, and Cup text (family, size, color, bold, italic, and
  underline). Bread/Cup text and formatting are saved with the draft, restored
  on launch, and applied live only when shown or published. These mirror the
  original tjc-powerpoint Communion editor without a separate popup window.
  Select Communion in **Personalisation** to access its appearance controls.
- Prayer requests, Announcements, Communion, Prayer instructions, Silence
  devices, and Service times can **Embed website instead of this slide**.
  Enter and save the URL before enabling embedding if desired. Once enabled,
  the saved HTTPS URL fills both draft preview and projector; disabling it
  restores the normal content without deleting it. Editing the URL never
  changes live output until shown or published. Use a website's embed URL;
  for Google Slides, publish to the web and use either the published link or
  the iframe URL from Embed. Published `/pub` links are converted to `/embed`
  automatically, preserving playback parameters.
  Internet access is required. Sites may refuse framing (CSP/X-Frame-Options),
  and the app cannot reliably detect these cross-origin failures. Embedded
  sites are sandboxed without popups, downloads, or top-level navigation.
- English title, Chinese title, and **Service Type** are shared fields above
  the editor.
  Service Type suggests the 17 presets from
  [tjc-powerpoint](https://github.com/calebchanwy/tjc-powerpoint), with their
  default Chinese wording and NSSC/YTTC/AMTC abbreviations. Type English or
  Chinese to find matching suggestions. Selecting a suggestion uses the full
  bilingual label; Enter or leaving the field completes an exact preset name.
  Partial and custom text is preserved. Completing a service type never sends
  a slide live.
  Developers can find the presets and their pinned upstream source reference
  in [src/data/service-types.json](src/data/service-types.json); loading and
  completion logic is separate in [src/service-types.js](src/service-types.js).
  Suggestions match the other search fields, with arrow-key navigation, Enter
  to choose the highlighted option, and Escape to dismiss.
  **Settings** contains the shared **Show device-reminder footer on slides**
  toggle. Reminder wording is fixed and cannot be edited; previously saved
  custom wording is ignored. These settings are saved once and used by all slides
  that render them, including when a different draft is shown from the output
  panel. The dedicated device-reminder slide always shows its main banner.
  All other editable content remains slide-specific. Existing titles, Service
  Type, and reminder visibility migrate from the last edited draft when no
  shared value has been saved.
- Preview and projector use the same responsive layout: the full screen is
  used at any aspect ratio without stretching text or images. Automatic preview
  shape reads the projector dimensions; manual 16:9, 4:3, 16:10, and 21:9 options in **Settings**
  allow checking other proportions without changing the live projector.
- In **Personalisation**, select a slide type to adjust the size and colour of
  its text independently, including shared text as it appears on that slide.
  Sizes are percentages of each element's usual size; the existing body size
  control also scales slide content. Appearance is saved per slide draft and
  applied to the projector when that draft is shown or published. Formatting
  does not alter embedded websites.
  Long content shrinks to fit. If it still
  exceeds the safe area, sending is blocked with a warning; shorten the draft
  or present the content in separate sends.
- The control centre and slide defaults use the [TJC identity guidelines](https://identity.tjc.org/):
  navy `#23356F`, blue `#007DA4`, Source Sans Pro for general text, and
  Playfair Display for selected headings. The fonts are bundled for offline
  use under their included SIL Open Font Licenses. Existing saved text colours
  and Communion font choices are retained; embedded websites keep their own design.

Build the local styles with `npm run build:css`. Run regression tests with
`npm test`.

## Projector monitor

In **Settings**, select a connected monitor and choose **Apply & save monitor**.
The projector moves without changing its live slide. The display ID is saved
in `device-settings.json` in Electron's per-device user-data directory and
restored on launch. Monitor labels, dimensions, primary status, current output,
and the saved choice help identify the correct display.

If the saved monitor is disconnected at launch, the app uses the second
available display (or the primary when only one exists), shows a warning, and
retains the saved preference. Connected-monitor choices refresh when displays
are added, removed, or reconfigured. Moving between monitors briefly exits and
re-enters fullscreen. A failed move or save is reported explicitly.