# Auralis

**Auralis** is a premium, local-first desktop music player for Windows. It plays your own library (MP3, WAV, FLAC, AAC, M4A, OGG, OPUS), reads tags and cover art, and wraps it in a polished dark glass interface with a live visualiser, 10-band equaliser, synced lyrics, playlists, a mini player, sleep timer, listening statistics, an app account system and optional cloud sync.

![Auralis home](docs/screenshots/02-home.png)

[![CI](https://github.com/ecn2012/auralis/actions/workflows/ci.yml/badge.svg)](https://github.com/ecn2012/auralis/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/ecn2012/auralis)](https://github.com/ecn2012/auralis/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## Download

Windows 10/11 (x64) builds are attached to the [latest release](https://github.com/ecn2012/auralis/releases/latest):

| File | What it is |
| --- | --- |
| `Auralis-1.2.0-setup.exe` | Installer for Auralis 1.2.0 (choose the folder, creates Desktop and Start Menu shortcuts, adds an uninstaller) |
| `Auralis-1.2.0-portable.exe` | Portable single-file build of Auralis 1.2.0 — no installation, keeps its data in `%APPDATA%\Auralis` |

The builds are not code-signed, so Windows SmartScreen can show a warning for a new publisher. Choose **More info → Run anyway** if you trust the source.

Full instructions: [docs/INSTALLATION.md](docs/INSTALLATION.md)

## What it does

- **Local library** — import files or whole folders (also drag and drop), tags and embedded cover art are read with `music-metadata`, library changes are watched, and duplicate files are skipped. Albums, artists, genres, recently played and recently added views are built from your library.
- **Playback** — HTML audio engine (a second element is used only for crossfades) with queue management (play next, remove, reorder, clear, save as playlist, restore recent queues), shuffle, repeat off/all/one, optional crossfade (off by default; 2, 3, 5, 8 or 10 seconds), seek, volume, mute, gapless preloading, resume-where-you-left-off and a sleep timer (timer or end of track).
- **Equaliser & visualiser** — a real 10-band Web Audio equaliser with presets and a live bar / wave / circle / spectrum visualiser fed by an `AnalyserNode`.
- **Lyrics** — automatic online lookup when a local song has no lyrics (LRCLIB, free, no account), plus synced `.lrc` (timestamps) or plain lyrics, loaded from the file, saved per song, or converted from plain text to timed lines.
- **Playlists, favourites & history** — create, rename, describe, duplicate, reorder (drag), delete and play playlists; favourite songs; listening history and listening statistics (plays, minutes, top artists/albums). Listens count real playback time, so skipping or seeking does not inflate history.
- **Discovery & search** — instant global search (Ctrl+K), filtered/sorted library, and a Discover page built from your own listening data.
- **Mini player** — a compact always-on-top window that mirrors the main player over IPC; media keys (play/pause, next, previous, stop) work system-wide.
- **App accounts** — local accounts with scrypt password hashing, recovery codes, multiple sessions, profile editing and password change. Nothing leaves your machine unless you turn on cloud sync.
- **Cloud sync (optional)** — syncs playlists, favourites, history, settings and metadata edits to the bundled sync server (`server/sync-server.mjs`) or your own deployment, with last-write-wins merging and delete tombstones.
- **Backup & restore** — create versioned, integrity-checked backups of settings, playlists and folders, favourites, listening history, lyrics, track details and cached artwork. Restore with **Merge** or **Replace** after a preview. A recovery backup is created and verified before every restore, database changes run in one transaction, and a failed restore rolls back cleanly. Missing music files never remove library entries. Music files stay out of normal backups; an optional off-by-default switch copies them too. Restored music files never overwrite an existing file and are never written into Windows, Program Files, ProgramData or Startup folders.
- **Downloads** — download direct audio links (`.mp3`, `.wav`, `.flac`, `.m4a`, `.aac`, `.ogg`, `.opus`) with progress, pause/resume, cancel and auto-import into the library.
- **Platforms** — connect Spotify, YouTube Music, SoundCloud, Apple Music and Audiomack links, with their real brand icons. See [Platforms & honest limits](#platforms--honest-limits).
- **Automatic update checker** — checks GitHub Releases shortly after startup and every 6 hours, shows a notice when a newer version is ready, and links to its download. Manual check and on/off switch live in Settings → About Auralis.
- **Themes** — four themes (Midnight, Violet Dusk, Deep Ocean, Ember), custom accent colour, reduced-motion support, keyboard shortcuts.
- **Accessibility** — screen-reader labels on icon buttons, labelled form fields, dialogs that trap and restore keyboard focus, visible focus rings, readable text contrast, polite live regions for notifications and reduced-motion support that follows Windows or the in-app setting.

What changed in 1.2.0: [docs/CHANGELOG.md](docs/CHANGELOG.md). More detail: [docs/FEATURES.md](docs/FEATURES.md)

### Screenshots

| Library | Now Playing | Settings |
| --- | --- | --- |
| ![Library](docs/screenshots/03-library.png) | ![Now playing](docs/screenshots/15-now-playing.png) | ![Settings](docs/screenshots/14-settings.png) |

All 17 screenshots in [`docs/screenshots`](docs/screenshots) are captured by the app itself through the built-in capture harness (`AURALIS_CAPTURE`), not mocked.

## Platforms & honest limits

Auralis **plays your own audio files**. Streaming services protect their audio, and Auralis does not download, decrypt or extract protected streams.

| Service | Without credentials | With your own API credentials (`.env`) |
| --- | --- | --- |
| **Spotify** | Track link: title via Spotify's public oEmbed; importable as a stream-only link | OAuth 2.0 PKCE + Web API: resolve tracks, albums, playlists (metadata), search. Playback and downloads: **not supported** — links open in Spotify. |
| **YouTube Music** | Video link: title via YouTube oEmbed; importable as a stream-only link | Google OAuth 2.0 (PKCE) + YouTube Data API v3: playlists, channels, search. No separate YouTube Music API exists. Playback/downloads: **not supported** — links open in YouTube Music. |
| **SoundCloud** | Track link: metadata via SoundCloud oEmbed | OAuth 2.1: track/playlist metadata, search. Playback/downloads: **not supported**. |
| **Apple Music** | Album/song/playlist links are parsed; title from the URL slug | Apple Music API developer token: catalog lookup for songs, albums, playlists and search (read-only). Playback/downloads: **not supported**. |
| **Audiomack** | Link detection only; stored as a link that opens in Audiomack | Not supported. |
| **Direct audio links** | Verified with a range request and downloaded to your Downloads folder | — |

Spotify, YouTube, SoundCloud, Apple Music and Audiomack tracks imported into Auralis are marked **stream-only**: the player shows the metadata and lyrics, and opens the original link in the official app or browser for authorised playback.

Details and setup: [docs/PLATFORMS.md](docs/PLATFORMS.md)

## Accounts & cloud sync

Auralis works fully offline. Accounts are stored locally (SQLite, scrypt-hashed passwords, one-time recovery code, hashed session tokens). Cloud sync is opt-in and talks only to the sync server URL you set (default `http://127.0.0.1:8787`).

Run the bundled sync server:

```bash
npm run sync-server
```

Then in Auralis open **Settings → Cloud Sync**, set the server URL, and enable sync. The server is a single dependency-free Node.js file that stores accounts and sync snapshots in a JSON file. Snapshots contain text metadata only — never audio.

Details: [docs/ACCOUNTS_AND_SYNC.md](docs/ACCOUNTS_AND_SYNC.md)

## Keyboard shortcuts

`Space` play/pause · `Ctrl+→/←` next/previous · `Ctrl+↑/↓` volume · `M` mute · `S` shuffle · `R` repeat · `Q` queue · `L` Now Playing & lyrics · `E` equaliser · `F` favourite · `Ctrl+K` search · `Ctrl+O` import files · `Ctrl+Shift+O` import folder · `Ctrl+,` settings · `Esc` close overlays · media keys system-wide.

Full list: [docs/SHORTCUTS.md](docs/SHORTCUTS.md)

## Build from source

Requirements: Windows 10/11 x64, Node.js 22+, npm.

```bash
npm install
node node_modules/electron/install.js   # only if npm blocked Electron's postinstall download
npm run build          # build main, preload and renderer into out/
npm run smoke          # optional: automated end-to-end check of the real app
npm run build:win      # installer + portable into release/
npm run dev            # development with hot reload
```

`npm run build:win` writes `release/Auralis-1.2.0-setup.exe`, `release/Auralis-1.2.0-portable.exe` and the unpacked app under `release/win-unpacked/`.

More: [docs/BUILD.md](docs/BUILD.md) · [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)

## Testing

- `npm test` — 187 Vitest unit tests in 20 files covering URL detection, LRC parsing and line re-timing, equaliser helpers, validation, sync merging, the sync server API, listening history helpers, lyrics lookup, update checks, database reliability and the v1 to v2 migration, settings persistence (including the Phase 4 keys and Phase 5 backup settings), library scanning, smart library grouping, sorting, search and filters, playlist folders, bulk edits, duplication and ordering, metadata editing and missing-field detection, duplicate detection, crossfade timing and curves, queue/shuffle/repeat rules, keyboard shortcut parsing, matching and sanitising, remaining time, visualiser styles and output device helpers, a read-only check of a real 1.1.0 database copy, and backup creation, manifest and integrity validation, merge and replace round trips, duplicate handling, missing files, optional music files (including checksum checks before listing, preview and restore), corrupted archives, unsupported versions, recovery backups, recovery verification failure, failed-restore rollback and file cleanup, playlist tombstone revival, local profile preservation, deletion, legacy database/settings compatibility and protected restore-path blocking. Playlist tests also cover the single batched playlist-with-songs query.
- `npm run smoke` — drives the built Electron app with real WAV files and a private sync server: import, tags, playlists, playback (play, seek, pause, volume, next, crossfade hand-over, rapid skipping, missing file), history, lyrics, settings, queue actions (play next, reorder, remove, clear, save as playlist, restore), shuffle/repeat, account lifecycle (register, login, logout, password change, sessions, recovery reset), Spotify public resolve, a real HTTP download, protected-link rejection and cloud sync. Phase 4 checks cover new settings, shortcut sanitising, the real mute shortcut, typing guards, output device fallback, lyric re-timing and reload. Phase 5 checks cover backup creation and validation, merge and replace previews and restores, recovery backups, corrupted-backup rejection, the optional music-file backup and deletion. Phase 6 checks cover play, pause and keyboard resume, previous/next/seek, volume and mute, visualiser and equaliser toggles, missing-file handling, reduced motion, toast live regions, dialog focus trapping and restore, and an accessible-name sweep of visible buttons and form fields across ten pages. Result on this release: **91 passed, 0 failed** in two runs in a row, and in two runs of the packaged 1.2.0 app.
- `npm run typecheck`, `npm run lint`.

Details: [docs/TESTING.md](docs/TESTING.md)

## Project structure

```
auralis/
├─ src/
│  ├─ main/          Electron main process: windows, tray, IPC, SQLite (sql.js), library,
│  │                 downloads, accounts, sync, media protocol, platform adapters, test harness
│  ├─ preload/       Typed contextBridge API (window.auralis)
│  ├─ shared/        Types and pure helpers shared by main and renderer (url-detect, lrc, eq, sync, validation)
│  └─ renderer/      React 19 + TypeScript + Tailwind UI (pages, components, zustand stores, audio engine)
├─ server/           Bundled dependency-free sync server (sync-server.mjs)
├─ tests/            Vitest unit tests
├─ scripts/          Icon generator, smoke-test runner
├─ docs/             Documentation and app-captured screenshots
├─ build/            App icons used by electron-builder (generated)
└─ .github/          CI and release workflows
```

## Documentation

- [Installation](docs/INSTALLATION.md)
- [Features](docs/FEATURES.md)
- [Shortcuts](docs/SHORTCUTS.md)
- [Platform integrations & limits](docs/PLATFORMS.md)
- [Accounts & cloud sync](docs/ACCOUNTS_AND_SYNC.md)
- [Development](docs/DEVELOPMENT.md)
- [Building & releasing](docs/BUILD.md)
- [Testing](docs/TESTING.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Changelog](docs/CHANGELOG.md)

## Privacy

Auralis stores your library, playlists, history, settings and local account in `%APPDATA%\Auralis` (SQLite database, covers, lyrics). Backups are written only to the backup folder you choose. It makes network requests only when you use features that need them: resolving a pasted link, connecting a platform, downloading a direct audio link, checking for or using cloud sync, looking up links through public oEmbed endpoints, looking up lyrics on LRCLIB (when automatic lyrics lookup is on) and checking GitHub Releases for updates (when automatic update checks are on, every 6 hours). There is no telemetry and no analytics. Both automatic checks can be turned off in Settings.

## Disclaimer

Auralis is an independent project. It is not affiliated with, endorsed by or sponsored by Spotify, Google/YouTube, SoundCloud, Apple or Audiomack. Use it only with music you own or are allowed to access. Respect the terms of service of any service you connect.

## License

[MIT](LICENSE) © Auralis Contributors
