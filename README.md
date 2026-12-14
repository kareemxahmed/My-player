# My Player

A desktop video player for Windows, built with [Tauri 2](https://tauri.app) and
[mpv](https://mpv.io). The window is frameless with a custom titlebar, and all
playback is done by libmpv through `tauri-plugin-libmpv`.

## Features

- Open single or multiple files, a whole folder, or drag and drop onto the window
- Playlist with previous / next and automatic advance at the end of a file
- Seek bar with drag seeking and a hover time tooltip, plus -10s / +10s buttons
- Volume slider, mute, and playback speed from 0.5x to 2x
- Subtitle and audio track pickers, read from mpv's track list
- Fullscreen, and keyboard shortcuts: `Space` play/pause, arrows seek and volume,
  `F` fullscreen, `M` mute, `N` next, `P` previous, `Esc` leave fullscreen
- Idle auto-hide of the controls while a video plays
- Remembers the position of each file and resumes where you stopped
- Remembers volume, speed and the last playlist between runs
- Built-in updater: it reads the newest GitHub release, checks a minisign
  signature over the manifest, verifies the sha256 of the zip, then swaps the
  installed files and relaunches

## Requirements

- Windows 10 or 11
- [WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/) -
  already installed on current Windows versions; the installer from Tauri will
  fetch it if it is missing
- Node.js 18 or newer, and the Rust toolchain with the MSVC target, for building

## Building

```bash
npm install
npm run tauri dev     # development, with hot reload of the frontend
npm run tauri build   # release build and installers under src-tauri/target/release
```

## The mpv libraries

`libmpv-2.dll` and `libmpv-wrapper.dll` live in `src-tauri/lib`. Tauri ships the
whole folder as a bundle resource (see `resources` in `src-tauri/tauri.conf.json`),
so the player works without a separate mpv install. Replace both files together if
you update mpv.

If your project path contains a space, MinGW's `windres` can fail while building.
Point the build output at a path without spaces instead, for example:

```bat
set CARGO_TARGET_DIR=%TEMP%\my-player-target
npm run tauri build
```

## Settings and where they live

Settings, the last playlist and per-file resume positions are stored as JSON in
`%APPDATA%\my-player`. They are written through a temporary file and renamed, so
an interrupted write cannot leave a half-written file behind.

## License

GPL-3.0-or-later. See `LICENSE`.

This project links against libmpv, which is licensed under GPLv2-or-later, and
ships the libmpv binaries in `src-tauri/lib`. Distributing the app therefore means
distributing those binaries as well, which is why the project is GPL-licensed.
