import "./style.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  init,
  command,
  getProperty,
  setProperty,
  observeProperties,
  listenEvents,
} from "tauri-plugin-libmpv-api";

const $ = (id) => document.getElementById(id);
const appWindow = getCurrentWindow();

const el = {
  empty: $("empty-state"),
  openEmpty: $("open-empty"),
  openFolder: $("open-folder"),
  prevTrack: $("prev-track"),
  nextTrack: $("next-track"),
  fileName: $("file-name"),
  min: $("win-min"),
  max: $("win-max"),
  close: $("win-close"),
  seekBar: $("seek-bar"),
  seekFill: $("seek-fill"),
  seekHandle: $("seek-handle"),
  seekTooltip: $("seek-tooltip"),
  currentTime: $("current-time"),
  duration: $("duration"),
  back10: $("back10"),
  forward10: $("forward10"),
  mute: $("mute"),
  volumeIcon: $("volume-icon"),
  volumeSlider: $("volume-slider"),
  volumeFill: $("volume-fill"),
  playPause: $("play-pause"),
  playIcon: $("play-icon"),
  subtitles: $("subtitles"),
  audioTrack: $("audio-track"),
  speed: $("speed"),
  fullscreen: $("fullscreen"),
  menu: $("menu"),
  updateBanner: $("update-banner"),
  updateText: $("update-text"),
  updateDownload: $("update-download"),
  updateDismiss: $("update-dismiss"),
  settings: $("settings"),
  settingsModal: $("settings-modal"),
  settingsClose: $("settings-close"),
  openDefaultApps: $("open-default-apps"),
  repairAssociations: $("repair-associations"),
  supportedFormats: $("supported-formats"),
};

const OBSERVED_PROPERTIES = [
  ["pause", "flag"],
  ["eof-reached", "flag"],
  ["time-pos", "double", "none"],
  ["duration", "double", "none"],
  ["filename", "string", "none"],
  ["volume", "double"],
  ["mute", "flag"],
  ["speed", "double"],
  ["track-list", "node"],
  ["sid", "int64", "none"],
  ["aid", "int64", "none"],
];

let openMenuKind = null;

const state = {
  loaded: false,
  paused: true,
  time: 0,
  duration: 0,
  volume: 100,
  mute: false,
  speed: 1,
  tracks: [],
  sid: null,
  showRemaining: false,
  aid: null,
  dragging: false,
  pendingSeek: null,
  seekBusy: false,
  currentPath: null,
  playlist: [],
  playlistIndex: -1,
  advanced: false,
  pendingResume: null,
  lastResumeSave: 0,
  fullscreen: false,
};

const PAUSE_ICON = '<path d="M9 5v14M15 5v14" />';
const PLAY_ICON = '<path d="M8 5v14l11-7z" />';
const VOLUME_ICON =
  '<path d="M4 9v6h4l5 4V5L8 9H4zM17 9a4 4 0 010 6" />';
const MUTE_ICON =
  '<path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M17 9l4 4M21 9l-4 4" />';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatTime(value) {
  const seconds = Math.max(0, Math.floor(value || 0));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatCurrentTime(position) {
  const pos = Number.isFinite(position) ? position : state.time;
  if (state.showRemaining && Number.isFinite(state.duration) && state.duration > 0) {
    const remaining = Math.max(0, state.duration - pos);
    return `-${formatTime(remaining)}`;
  }
  return formatTime(pos);
}

/* Idle auto-hide */
let hideTimer = null;
function showUI() {
  document.body.classList.remove("idle");
  clearTimeout(hideTimer);
  if (state.loaded && !state.paused && !openMenuKind && !state.dragging) {
    hideTimer = setTimeout(() => {
      if (state.loaded && !state.paused && !openMenuKind && !state.dragging) {
        document.body.classList.add("idle");
      }
    }, 2000);
  }
}
window.addEventListener("mousemove", showUI);
document.addEventListener("pointerdown", (event) => {
  if (isControlArea(event.target)) showUI();
});

/* Clicking the video area (not the controls) hides the control bar while playing. */
function isControlArea(target) {
  if (!target) return false;
  return Boolean(
    target.closest &&
      (target.closest("#controls") ||
        target.closest("#titlebar") ||
        target.closest("#empty-state") ||
        target.closest("#menu") ||
        target.closest(".menu-anchor"))
  );
}
document.addEventListener("click", (event) => {
  if (isControlArea(event.target)) return;
  if (!state.loaded || state.paused) {
    showUI();
    return;
  }
  document.body.classList.add("idle");
  clearTimeout(hideTimer);
});

/* Seek pipeline: never issue a new seek while one is running.
   Only the latest requested position is applied afterwards. */
let restartResolve = null;

function paintSeek(position) {
  const ratio = state.duration > 0 ? Math.max(0, Math.min(1, position / state.duration)) : 0;
  const percent = `${(ratio * 100).toFixed(3)}%`;
  el.seekFill.style.width = percent;
  el.seekHandle.style.left = percent;
  el.currentTime.textContent = formatCurrentTime(position);
  el.duration.textContent = formatTime(state.duration);
}

function requestSeek(target) {
  if (!state.loaded) return;
  const bounded = Math.max(0, Math.min(target, state.duration || Number.MAX_SAFE_INTEGER));
  state.pendingSeek = bounded;
  paintSeek(bounded);
  runSeek();
}

async function runSeek() {
  if (state.seekBusy || state.pendingSeek == null) return;
  const target = state.pendingSeek;
  state.pendingSeek = null;
  state.seekBusy = true;
  try {
    const restart = new Promise((resolve) => {
      restartResolve = resolve;
    });
    await command("seek", [String(target), "absolute"]);
    await Promise.race([restart, sleep(600)]);
  } catch (error) {
    console.error("seek failed:", error);
  } finally {
    restartResolve = null;
    state.seekBusy = false;
    if (state.pendingSeek != null) {
      runSeek();
    }
  }
}

const seekTooltipTime = document.createElement("span");
const seekTooltipRemaining = document.createElement("span");
seekTooltipRemaining.className = "seek-tooltip-remaining";
el.seekTooltip.replaceChildren(seekTooltipTime, seekTooltipRemaining);

/* One place paints the seek readout. While scrubbing it also shows how much is
   left from the position being scrubbed to, the way YouTube does; on hover it
   stays the plain position. Only the two text nodes are written, never the bar. */
function paintSeekTooltip(event, showRemaining) {
  if (!state.duration) return;
  const rect = el.seekBar.getBoundingClientRect();
  if (rect.width <= 0) return;
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const time = ratio * state.duration;
  seekTooltipTime.textContent = formatTime(time);
  seekTooltipRemaining.textContent = showRemaining
    ? `-${formatTime(Math.max(0, state.duration - time))}`
    : "";
  el.seekTooltip.style.left = `${(ratio * 100).toFixed(2)}%`;
  el.seekTooltip.classList.remove("hidden");
}

function seekFromPointer(event) {
  const rect = el.seekBar.getBoundingClientRect();
  if (rect.width <= 0 || !state.duration) return;
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  requestSeek(ratio * state.duration);
}

el.seekBar.addEventListener("pointerdown", (event) => {
  if (!state.loaded) return;
  el.seekBar.setPointerCapture(event.pointerId);
  state.dragging = true;
  showUI();
  seekFromPointer(event);
  paintSeekTooltip(event, true);
});
el.seekBar.addEventListener("pointermove", (event) => {
  if (!state.dragging) return;
  seekFromPointer(event);
  paintSeekTooltip(event, true);
});
const endDrag = (event) => {
  if (!state.dragging) return;
  state.dragging = false;
  if (el.seekBar.hasPointerCapture(event.pointerId)) {
    el.seekBar.releasePointerCapture(event.pointerId);
  }
  seekFromPointer(event);
  showUI();
  paintSeekTooltip(event, false);
};
el.seekBar.addEventListener("pointerup", endDrag);
el.seekBar.addEventListener("pointercancel", endDrag);

/* Seek tooltip on hover */
el.seekBar.addEventListener("pointermove", (event) => {
  if (state.dragging) return;
  paintSeekTooltip(event, false);
});
el.seekBar.addEventListener("pointerleave", () => {
  el.seekTooltip.classList.add("hidden");
});

/* Volume */
function paintVolume() {
  el.volumeFill.style.width = `${Math.max(0, Math.min(100, state.volume))}%`;
}

function setVolume(value) {
  const volume = Math.max(0, Math.min(100, Math.round(value)));
  state.volume = volume;
  paintVolume();
  setProperty("volume", volume).catch(console.error);
  scheduleSaveSettings();
}

function toggleMute() {
  setProperty("mute", !state.mute).catch(console.error);
}

el.volumeSlider.addEventListener("pointerdown", (event) => {
  el.volumeSlider.setPointerCapture(event.pointerId);
  const rect = el.volumeSlider.getBoundingClientRect();
  setVolume(((event.clientX - rect.left) / rect.width) * 100);
});
el.volumeSlider.addEventListener("pointermove", (event) => {
  if (!el.volumeSlider.hasPointerCapture(event.pointerId)) return;
  const rect = el.volumeSlider.getBoundingClientRect();
  setVolume(((event.clientX - rect.left) / rect.width) * 100);
});
el.volumeSlider.addEventListener("pointerup", (event) => {
  if (!el.volumeSlider.hasPointerCapture(event.pointerId)) return;
  saveSettings();
});

/* Playback */
async function togglePlay() {
  if (!state.loaded) return;
  await setProperty("pause", !state.paused);
  showUI();
}

function paintPlayPause() {
  el.playIcon.innerHTML = state.paused ? PLAY_ICON : PAUSE_ICON;
  el.playIcon.classList.toggle("play", state.paused);
}

el.playPause.addEventListener("click", togglePlay);
el.currentTime.addEventListener("click", () => {
  if (!Number.isFinite(state.duration) || state.duration <= 0) return;
  state.showRemaining = !state.showRemaining;
  el.currentTime.textContent = formatCurrentTime(state.pendingSeek ?? state.time);
});
el.back10.addEventListener("click", () => command("seek", [-5, "relative"]).catch(console.error));
el.forward10.addEventListener("click", () => command("seek", [5, "relative"]).catch(console.error));
el.mute.addEventListener("click", toggleMute);

/* Menus */
["subtitles", "audioTrack", "speed"].forEach((id) => el[id].classList.add("menu-anchor"));

function hideMenu() {
  openMenuKind = null;
  el.menu.classList.add("hidden");
  showUI();
}

function buildItems(kind) {
  if (kind === "speed") {
    return [0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => ({
      label: `${value}x`,
      selected: Math.abs(state.speed - value) < 0.01,
      action: () => { setProperty("speed", value).catch(console.error); state.speed = value; saveSettings(); },
    }));
  }
  const isSubtitle = kind === "subtitles";
  const property = isSubtitle ? "sid" : "aid";
  const selectedId = isSubtitle ? state.sid : state.aid;
  const items = [
    {
      label: "Off",
      selected: selectedId == null || selectedId === "no",
      action: () => setProperty(property, "no").catch(console.error),
    },
  ];
  for (const track of state.tracks) {
    if (track.type !== (isSubtitle ? "sub" : "audio")) continue;
    items.push({
      label: track.title || track.lang || `Track ${track.id}`,
      selected: Boolean(track.selected),
      action: () => setProperty(property, track.id).catch(console.error),
    });
  }
  return items;
}

function showMenu(kind, anchor) {
  if (openMenuKind === kind) {
    hideMenu();
    return;
  }
  openMenuKind = kind;
  el.menu.replaceChildren();
  for (const item of buildItems(kind)) {
    const button = document.createElement("button");
    button.className = "menu-item";
    const label = document.createElement("span");
    label.textContent = item.label;
    button.appendChild(label);
    if (item.selected) {
      const check = document.createElement("span");
      check.className = "check";
      check.textContent = "✓";
      button.appendChild(check);
    }
    button.addEventListener("click", () => {
      item.action();
      hideMenu();
    });
    el.menu.appendChild(button);
  }
  el.menu.classList.remove("hidden");
  const rect = anchor.getBoundingClientRect();
  const width = el.menu.offsetWidth;
  const height = el.menu.offsetHeight;
  el.menu.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width))}px`;
  el.menu.style.top = `${Math.max(8, rect.top - height - 8)}px`;
  showUI();
}

el.subtitles.addEventListener("click", () => showMenu("subtitles", el.subtitles));
el.audioTrack.addEventListener("click", () => showMenu("audio", el.audioTrack));
el.speed.addEventListener("click", () => showMenu("speed", el.speed));
document.addEventListener("pointerdown", (event) => {
  if (openMenuKind && !el.menu.contains(event.target) && !event.target.closest(".menu-anchor")) {
    hideMenu();
  }
});

/* Window controls and fullscreen */
const stop = (event) => event.stopPropagation();
el.min.addEventListener("click", (event) => { stop(event); appWindow.minimize().catch(console.error); });
el.max.addEventListener("click", (event) => { stop(event); appWindow.toggleMaximize().catch(console.error); });
el.close.addEventListener("click", (event) => { stop(event); saveCurrentResume(); invoke("close_app").catch(console.error); });

async function setFullscreen(enabled) {
  await appWindow.setFullscreen(enabled);
  state.fullscreen = enabled;
  showUI();
}
el.fullscreen.addEventListener("click", () => setFullscreen(!state.fullscreen).catch(console.error));
el.settings.addEventListener("click", () => openSettings().catch(console.error));
el.settingsClose.addEventListener("click", closeSettings);
el.settingsModal.addEventListener("click", (event) => {
  if (event.target === el.settingsModal) closeSettings();
});
el.openDefaultApps.addEventListener("click", () => invoke("open_default_apps_settings").catch(console.error));
el.repairAssociations.addEventListener("click", async () => {
  try {
    await invoke("register_file_associations");
    el.repairAssociations.textContent = "Associations repaired";
    setTimeout(() => { el.repairAssociations.textContent = "Repair file associations"; }, 1600);
  } catch (error) {
    console.error(error);
  }
});

/* Keyboard shortcuts */
window.addEventListener("keydown", (event) => {
  if (["INPUT", "TEXTAREA"].includes(event.target.tagName)) return;
  switch (event.key) {
    case " ":
      event.preventDefault();
      togglePlay().catch(console.error);
      break;
    case "ArrowLeft":
    case "ArrowRight":
      event.preventDefault();
      command("seek", [event.key === "ArrowLeft" ? -5 : 5, "relative"]).catch(console.error);
      break;
    case "ArrowUp":
      event.preventDefault();
      setVolume(state.volume + 5);
      showUI();
      break;
    case "ArrowDown":
      event.preventDefault();
      setVolume(state.volume - 5);
      showUI();
      break;
    case "f":
    case "F":
      setFullscreen(!state.fullscreen).catch(console.error);
      break;
    case "Escape":
      if (state.fullscreen) setFullscreen(false).catch(console.error);
      break;
    case "m":
    case "M":
      toggleMute();
      showUI();
      break;
    case "n":
    case "N":
      playNext();
      break;
    case "p":
    case "P":
      playPrev();
      break;
    default:
      break;
  }
});

/* Resume positions */
async function getResumePosition(path) {
  try {
    const value = await invoke("get_resume_position", { path });
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  } catch (error) {
    console.error("get_resume_position failed:", error);
    return 0;
  }
}
function saveResumePosition(path, position, duration) {
  if (!path) return;
  invoke("set_resume_position", { path, position, duration }).catch((error) => {
    console.error("set_resume_position failed:", error);
  });
}
function saveCurrentResume() {
  if (state.currentPath && state.loaded) {
    saveResumePosition(state.currentPath, state.time, state.duration);
  }
}

let settingsSaveTimer = null;

function saveSettings() {
  if (settingsSaveTimer != null) {
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = null;
  }
  invoke("set_settings", { json: JSON.stringify({ volume: state.volume, speed: state.speed }) }).catch(console.error);
}

/* Dragging the volume slider fires on every pointermove; writing the file each
   time is hundreds of writes per drag, so wait for the value to settle. */
function scheduleSaveSettings() {
  if (settingsSaveTimer != null) clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => {
    settingsSaveTimer = null;
    saveSettings();
  }, 400);
}
function savePlaylistState() {
  invoke("set_playlist", { json: JSON.stringify({ paths: state.playlist, index: state.playlistIndex }) }).catch(console.error);
}

/* Playlist */
function updateTrackButtons() {
  const hasPrev = state.playlistIndex > 0;
  const hasNext = state.playlistIndex >= 0 && state.playlistIndex < state.playlist.length - 1;
  el.prevTrack.disabled = !hasPrev;
  el.nextTrack.disabled = !hasNext;
}

function setPlaylist(paths, startIndex = 0) {
  const list = (paths || []).filter((p) => typeof p === "string" && p.length > 0);
  state.playlist = list;
  state.playlistIndex = list.length ? Math.max(0, Math.min(startIndex, list.length - 1)) : -1;
  updateTrackButtons();
  savePlaylistState();
  if (state.playlistIndex >= 0) {
    loadFile(state.playlist[state.playlistIndex]).catch(console.error);
  }
}

/* mpv reports the end of a file twice - once as the end-file event and once
   through the eof-reached property - so both callers share this one guard.
   Without it the second call advanced the playlist a second time and skipped
   a video. */
function advanceAfterEnd() {
  if (state.playlistIndex < 0 || state.playlistIndex >= state.playlist.length - 1) return;
  if (state.advanced) return;
  state.advanced = true;
  playNext();
}

function playNext() {
  if (state.playlistIndex < 0 || state.playlistIndex >= state.playlist.length - 1) return;
  state.playlistIndex += 1;
  updateTrackButtons();
  savePlaylistState();
  loadFile(state.playlist[state.playlistIndex]).catch(console.error);
}

function playPrev() {
  if (state.playlistIndex <= 0) return;
  state.playlistIndex -= 1;
  updateTrackButtons();
  savePlaylistState();
  loadFile(state.playlist[state.playlistIndex]).catch(console.error);
}

/* File loading */
async function loadFile(path) {
  state.advanced = false;
  saveCurrentResume();
  state.loaded = true;
  state.time = 0;
  state.duration = 0;
  state.showRemaining = false;
  state.currentPath = path;
  const resume = await getResumePosition(path);
  state.pendingResume = resume > 0 ? resume : null;

  state.lastResumeSave = 0;
  el.fileName.textContent = path.split(/[\\/]/).pop() || path;
  el.empty.classList.add("hidden");
  paintSeek(0);
  paintPlayPause();
  let playablePath = path;
  try {
    playablePath = await invoke("ensure_playable_path", { path });
    } catch (error) {
    console.error("ensure_playable_path failed:", error);
  }
  await command("loadfile", [playablePath]);
  const pause = await getProperty("pause", "flag");
  if (pause != null) {
    state.paused = Boolean(pause);
    paintPlayPause();
  }
  showUI();
}

async function openFile() {
  try {
    const selected = await open({
      multiple: true,
      filters: [
        {
          name: "Video",
          extensions: ["mp4", "mkv", "avi", "webm", "mov", "m4v", "ts", "flv", "wmv"],
        },
      ],
    });
    const paths = Array.isArray(selected) ? selected : (typeof selected === "string" ? [selected] : []);
    if (paths.length) setPlaylist(paths);
  } catch (error) {
    console.error("open file failed:", error);
  }
}

async function openFolder() {
  try {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected !== "string") return;
    const paths = await invoke("list_videos_in_folder", { folder: selected });
    if (Array.isArray(paths) && paths.length) setPlaylist(paths);
  } catch (error) {
    console.error("open folder failed:", error);
  }
}

el.openEmpty.addEventListener("click", openFile);
el.openFolder.addEventListener("click", openFolder);
el.prevTrack.addEventListener("click", playPrev);
el.nextTrack.addEventListener("click", playNext);

appWindow
  .onDragDropEvent(({ payload }) => {
    if (payload.type === "enter" || payload.type === "over") {
      el.empty.classList.add("drag-over");
      showUI();
    } else if (payload.type === "leave") {
      el.empty.classList.remove("drag-over");
    } else if (payload.type === "drop") {
      el.empty.classList.remove("drag-over");
      if (payload.paths.length > 0) setPlaylist(payload.paths);
    }
  })
  .catch(console.error);

/* mpv setup */
async function main() {
  await init({
    initialOptions: {
      vo: "gpu-next",
      hwdec: "auto-safe",
      "keep-open": "yes",
    },
    observedProperties: OBSERVED_PROPERTIES,
  });

  await listenEvents((event) => {
    if (event.event === "playback-restart" && restartResolve) {
      const resolve = restartResolve;
      restartResolve = null;
      resolve();
    }
    if (event.event === "end-file" && (event.reason === "eof" || event.reason === "EOF")) {
      advanceAfterEnd();
    }
  });

  await observeProperties(OBSERVED_PROPERTIES, ({ name, data }) => {
    switch (name) {
      case "eof-reached":
        if (data === true) advanceAfterEnd();
        break;
      case "pause":
        state.paused = Boolean(data);
        paintPlayPause();
        showUI();
        if (state.paused) saveCurrentResume();
        break;
      case "time-pos":
        state.time = data ?? 0;
    
        if (!state.dragging && state.pendingSeek == null && !state.seekBusy) {
          paintSeek(state.time);
        } else {
          el.currentTime.textContent = formatCurrentTime(state.pendingSeek ?? state.time);
        }
        if (state.loaded && state.currentPath) {
          const now = Date.now();
          if (now - state.lastResumeSave >= 5000) {
            state.lastResumeSave = now;
            saveResumePosition(state.currentPath, state.time, state.duration);
          }
        }
        break;
      case "duration":
        state.duration = data ?? 0;

        if (state.pendingResume != null && state.duration > 0) {
          const target = state.pendingResume;
          state.pendingResume = null;
          command("seek", [String(target), "absolute"]).catch(console.error);
        }
        paintSeek(state.time);
        break;
      case "filename":
        if (data) el.fileName.textContent = String(data);
        break;
      case "volume":
        state.volume = data ?? 0;
        paintVolume();
        break;
      case "mute":
        state.mute = Boolean(data);
        el.volumeIcon.innerHTML = state.mute ? MUTE_ICON : VOLUME_ICON;
        break;
      case "speed":
        state.speed = data ?? 1;
        el.speed.textContent = `${state.speed}x`;
        break;
      case "track-list":
        state.tracks = Array.isArray(data) ? data : [];
        break;
      case "sid":
        state.sid = data;
        break;
      case "aid":
        state.aid = data;
        break;
      default:
        break;
    }
  });

  const volume = await getProperty("volume", "double");
  if (volume != null) {
    state.volume = volume;
    paintVolume();
  }
  const pause = await getProperty("pause", "flag");
  if (pause != null) {
    state.paused = Boolean(pause);
    paintPlayPause();
  }

  const opened = await invoke("get_opened_file");
  if (typeof opened === "string" && opened.length > 0) {
    setPlaylist([opened]);
  }
  // Launched directly (no file argument): leave the empty screen as is.
  // Do not reopen the last played file.

  try {
    const raw = await invoke("get_settings");
    if (typeof raw === "string" && raw.length > 0) {
      const s = JSON.parse(raw);
      if (typeof s.volume === "number") setVolume(s.volume);
      if (typeof s.speed === "number") setProperty("speed", s.speed).catch(console.error);
    }
  } catch (e) {
    console.error("restore settings failed:", e);
  }

  // Registration is deferred until after startup so it cannot delay the first
  // interactive frame. It still repairs Open With entries for this install.
}

window.addEventListener("beforeunload", () => { saveCurrentResume(); saveSettings(); savePlaylistState(); });


const APP_VERSION = "1.3.0";

function parseVersion(value) {
  const parts = String(value || "").replace(/^v/i, "").split(".").map((p) => parseInt(p, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts.slice(0, 3);
}

function isNewer(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

/* The update notice only links to the release page; the app never installs
   anything by itself. */
function openReleasePage(url) {
  invoke("open_release_page", { url }).catch(console.error);
}

function showUpdateBanner(version, url) {
  el.updateText.textContent = `New version ${version} available`;
  el.updateBanner.classList.remove("hidden");
  el.updateDownload.textContent = "Open release page";
  el.updateDownload.onclick = () => openReleasePage(url);
  el.updateDismiss.onclick = () => el.updateBanner.classList.add("hidden");
}

async function openSettings() {
  el.settingsModal.classList.remove("hidden");
  el.supportedFormats.replaceChildren();
  try {
    const formats = await invoke("supported_extensions");
    for (const format of formats || []) {
      const chip = document.createElement("span");
      chip.className = "format-chip";
      chip.textContent = `.${format}`;
      el.supportedFormats.appendChild(chip);
    }
  } catch (error) {
    console.error("supported_extensions failed:", error);
  }
}

function closeSettings() {
  el.settingsModal.classList.add("hidden");
}

/* Runs once at startup, in the background. Any failure - offline, rate limit,
   a bad response - means no notice and no noise. Nothing waits on it. */
async function checkForUpdate() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch("https://api.github.com/repos/kareemxahmed/My-player/releases/latest", {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    });
    if (!res.ok) return;
    const data = await res.json();
    const tag = (data.tag_name || "").replace(/^v/i, "");
    const url = data.html_url || "https://github.com/kareemxahmed/My-player/releases";
    if (tag && isNewer(tag, APP_VERSION)) showUpdateBanner(tag, url);
  } catch (error) {
    console.error("update check skipped:", error);
  } finally {
    clearTimeout(timer);
  }
}

paintSeek(0);
paintVolume();
paintPlayPause();
updateTrackButtons();
function scheduleFileAssociationRepair() {
  const runRepair = () => {
    invoke("register_file_associations").catch((error) => {
      console.error("register_file_associations failed:", error);
    });
  };
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(runRepair, { timeout: 2000 });
  } else {
    setTimeout(runRepair, 0);
  }
}

main()
  .then(() => scheduleFileAssociationRepair())
  .catch((error) => {
    console.error("mpv initialization failed:", error);
    scheduleFileAssociationRepair();
  });
checkForUpdate();


