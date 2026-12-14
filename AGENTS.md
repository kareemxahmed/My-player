# Notes for AI coding agents

This file is read at the start of every session. Read it before changing anything.

## What this is

My Player: a Windows desktop video player built with Tauri v2 and libmpv. The
Rust side is in `src-tauri/` (commands in `src-tauri/src/lib.rs`). The frontend is
plain JavaScript and HTML with no framework: `index.html` plus `src/main.js` and
`src/style.css`, bundled by Vite. Playback goes through `tauri-plugin-libmpv`.

## Commands

- `npm install` - install the frontend dependencies.
- `npm run tauri dev` - run it with hot reload.
- `npm run tauri build` - build the release app and the installers. They land in
  `src-tauri/target/release/bundle`, under `msi/` and `nsis/`.

Release builds carry no debug info: `[profile.release]` in `src-tauri/Cargo.toml`
sets `strip = true`, and the release profile has `debug` off anyway. A backtrace
from a release build therefore has no file and line numbers; a panic still prints
its own `file:line`. That is deliberate - use `npm run tauri dev` when you need a
readable stack trace. The build also remaps its paths (see the `Remap the build
paths` step in the workflow), so the binary holds no absolute paths with a user
name in them.

## Never commit

`node_modules/`, `src-tauri/target/`, and any build output or installer. The
`.gitignore` already covers them. Force-adding them has broken this repo before:
a 47 MB portable zip and the generated `src-tauri/gen` schemas once sat in git
and had to be removed. If a build needs to be shared, upload it to a release or
to a workflow artifact, never into the tree.

## The version number lives in five places

Change all five together or the app lies about its own version:

1. `package.json` - `version`
2. `src-tauri/tauri.conf.json` - `version`
3. `src-tauri/Cargo.toml` - the `[package]` version
4. `src-tauri/Cargo.lock` - the `my-player` entry only, not other crates
5. `src/main.js` - `const APP_VERSION`

The update check compares `APP_VERSION` against the latest GitHub release tag, so
a mismatch makes the app offer itself an update, or miss a real one.

## The update check

`checkForUpdate()` in `src/main.js` runs once at startup and asks
`https://api.github.com/repos/kareemxahmed/My-player/releases/latest` for
`tag_name`. It aborts after 4 seconds, returns silently on any failure, and
nothing awaits it. Do not make it block, delay or log loudly on failure.

It only works while the repository is public: the API answers 404 for a private
repo and the check then fails silently forever. Keep the repo public.

The notice's button calls the `open_release_page` command, which opens the
release page in the default browser and refuses any URL that is not
`https://github.com/`. No opener plugin is installed.

## Gotchas that have already caused bugs

- mpv reports the end of a file twice, through the `end-file` event and the
  `eof-reached` property. Both go through `advanceAfterEnd()`, which guards with
  `state.advanced`. Never add a third path that advances the playlist.
- `formatTime()` clamps its input with `Math.max(0, ...)`, so it can never render
  a negative time. A minus display has to add the sign itself, the way the seek
  tooltip does.
- The CSP in `src-tauri/tauri.conf.json` is strict. A new network call needs its
  origin in `connect-src` or it is silently blocked in the built app.
- `libmpv-2.dll` and `libmpv-wrapper.dll` live in `src-tauri/lib` and are bundled
  as resources. Replace them together and never delete them.
- Non-ASCII file paths: mpv reads UTF-8 paths itself. Do not bring back the old
  behaviour of copying the file into `%TEMP%` first - it duplicated gigabytes,
  never cleaned up and played a stale copy after the original changed.
- Settings, the playlist and the resume positions are JSON files in
  `%APPDATA%\my-player`, written through a temp file and a rename. Keep the
  writes atomic and rare: debounce them, do not write on every slider movement.
- There is no `.cargo/config.toml`, on purpose: it used to hardcode a target
  directory with a username in the path. If `windres` fails because the project
  path contains a space, set `CARGO_TARGET_DIR` for that build instead.
- Builds come from GitHub Actions. `.github/workflows/release.yml` builds on
  every push to main and uploads the installers as an artifact; on a `v*` tag it
  also attaches them to that tag's release. A tag push is what makes a
  downloadable release, so bump the version before tagging.

## Licence

GPL-3.0-or-later, because the app links against libmpv (GPLv2-or-later) and ships
its binaries. Keep the licence file and the copyright notice in place.
