# Testing

Auralis is tested at three levels: static checks, unit tests, and a real-app smoke test that drives the built Electron application.

## Static checks

```bash
npm run typecheck   # main/preload and renderer TypeScript projects
npm run lint        # ESLint flat config
```

## Unit tests (Vitest)

```bash
npm test
```

`tests/` contains 187 tests in 20 files:

| File | Covers |
| --- | --- |
| `tests/url-detect.test.ts` | Platform detection and URL normalisation for Spotify, YouTube/YouTube Music, SoundCloud, Apple Music (including `?i=` track ids), Audiomack and direct audio links; audio extension helpers |
| `tests/lrc.test.ts` | Synced and plain LRC parsing, multi-timestamp lines, metadata tags, sorting, current-line lookup, plain-to-LRC conversion, re-timing a single line (plain and timed, bracket escaping), LRC time formatting |
| `tests/eq-validation.test.ts` | Equaliser presets and clamping, username/email/password validation, http(s) URL check |
| `tests/sync.test.ts` | Song sync keys and snapshot merging: playlists LWW, tombstones, favourites, history union, settings, metadata overrides |
| `tests/sync-server.test.ts` | The bundled sync server on an ephemeral port: health, register (weak password, duplicate), login (bad password), authenticated snapshot GET/PUT, 401 without token |
| `tests/history.test.ts` | Listen threshold and played-time helpers |
| `tests/lyrics.test.ts` | Lyrics lookup helpers |
| `tests/update.test.ts` | Version comparison and release parsing for the update checker |
| `tests/database.test.ts` | New database creation, reopening a 1.1.0 database, adding a missing column with a backup, corrupt file backup, transaction rollback, history record consistency, opening a copy of a v2 library with Phase 4 data (no migration) |
| `tests/settings.test.ts` | Defaults, save and reload, replacement of invalid stored values, corrupted JSON, validation of updates, Phase 4 keys (mute, remaining time, visualiser style, output device, shortcuts), Phase 5 backup folder and music-copy settings, old stored settings getting the new defaults |
| `tests/backup.test.ts` | Full backup creation with manifest, categories, counts and integrity; manifest validation; integrity verification and corrupted archives; unsupported format/schema versions; replace and merge round trips with reference remapping; duplicate handling; missing music files; optional music-file backup (off by default), checksum checks in the list, preview and restore, path binding to the library track, and missing sidecar; backup list and deletion; invalid backup creation cleanup; recovery backup creation, verification failure and failure; transactional rollback, file cleanup and recovery restore; playlist tombstone revival on merge and replace; local profile preservation; legacy settings and migrated v1 database compatibility; protected restore paths (Windows, Program Files, ProgramData, startup folders and relative paths) |
| `tests/metadata.test.ts` | Library-only metadata edits, missing-metadata detection and listing, read-only duplicate detection |
| `tests/playlists.test.ts` | Playlist folders, bulk add and remove, drag order, sorting keys, duplicate with folder and cover, track counts, and the single batched `listPlaylistsWithSongs` query matching `getPlaylist` |
| `tests/library.test.ts` | Recursive scan with generated WAV files, unchanged-file skip, changed-size re-import, corrupted file fallback, missing file flagging (no removal, no flag for unscanned folders), re-appearance, cancel, transactional playlist order |
| `tests/phase1.test.ts` | Media path allow-list, empty folder scan, no parallel scan, read-only check of a copy of a real 1.1.0 database |
| `tests/crossfade.test.ts` | Crossfade options and safe defaults, duration shortening for short tracks, equal-power fade curves (no jumps), fade start timing for every allowed duration |
| `tests/queue.test.ts` | Play next and add to queue, remove, clear, reorder (with and without shuffle), deleted-song removal, empty queue, shuffle without immediate repeats, unshuffle, repeat off/all/one, previous track, recent queues cleanup and naming |
| `tests/shortcuts.test.ts` | Shortcut parsing and formatting, matching (modifiers, Meta as Ctrl, `?`, `Ctrl+,`), default map actions, `Ctrl+F` spare search key, user overrides, clearing a shortcut, sanitising invalid values and duplicates, building combinations from key events |
| `tests/player-extra.test.ts` | Remaining time, visualiser style list and normalisation, output device normalisation, fallback and labels, merged equaliser preset names |

Run a single file with `npx vitest run tests/sync.test.ts`.

## Smoke test (real app)

```bash
npm run build
npm run smoke
```

`scripts/smoke.mjs`:

1. Starts the bundled sync server on a random local port with a temporary data file.
2. Launches the **built** Electron app (`out/`) with a temporary `userData` directory, `AURALIS_SMOKE=<report.json>` and `AURALIS_SMOKE_SYNC_URL`.
3. The harness in `src/main/harness.ts` runs through the app's real UI and IPC APIs.
4. The script prints failures and exits non-zero if any check fails or the report is missing.

### What the smoke test checks (91 checks)

- **Library**: import two generated WAV files, list songs, edit metadata, set a favourite.
- **Playlists**: create, reorder, duplicate, rename, remove.
- **Playback through the real player hook** (`window.__auralis`): play an 8 s WAV and confirm audio time advances (`playing: true`, `t > 0.6`, `duration: 8`), seek, pause, set volume, play a two-song queue and skip to the next track (confirming it plays).
- **History**: stats show at least one play with seconds; history list has entries.
- **Lyrics**: save synced lyrics.
- **Settings**: update accent and equaliser bands, read them back.
- **Accounts**: register (recovery code issued), current account, duplicate rejection, wrong-password rejection, logout, login, update profile, wrong current password rejection, change password, list sessions, reset password with recovery code, login with the new password.
- **Platforms**: resolve a public Spotify track URL without credentials (oEmbed), confirm it is importable and that notes state the limits.
- **Downloads**: reject a protected Spotify link with a clear message; download a real WAV from a local HTTP server with range support until completion; confirm auto-import adds it to the library.
- **Cloud sync** (with the local sync server): enable sync, first sync succeeds, playlists are preserved after a sync run, a second run reports synced.
- **Database**: the database file exists on disk.
- **Phase 4** (8 checks): new settings defaults, visualiser style and remaining time save and validate, shortcut sanitising (invalid and duplicate keys), the real `M` key handler mutes and saves the mute state, shortcuts do not fire inside a text input, an unknown output device is rejected and playback stays on the default, re-timing one lyric line saves it while other plain lines stay, and the new settings survive a reload.
- **Phase 5** (10 checks): backup settings defaults (music copy off, folder set), backup creation with a valid versioned manifest and categories, backup list validation and details, merge preview counts before restoring, merge restore combining data while keeping extra items and current settings, replace preview, replace restore restoring backup data and keeping extra library tracks, corrupted backup rejection without changes, optional music-file backup copying files into its music folder, and backup list invalid flagging plus deletion of the backup and its music folder.
- **Phase 6** (9 checks): play (waits for audio time to advance), pause and keyboard resume; previous, next and seek; volume and mute; visualiser and equaliser toggles; a missing music file stopping safely with a clear error; the reduced-motion preference updating the document; toast live regions; the shortcuts dialog trapping focus, being labelled and restoring focus when closed; and a sweep of ten pages confirming every visible enabled button and form field has an accessible name.

A typical run takes about 15 seconds. Set `AURALIS_KEEP_SMOKE=1` to keep the temporary folder for inspection.

Earlier packaged builds were checked the same way before release: the Phase 1 packaged build reported **38 passed, 0 failed**. The Phase 2 development build reported **56 passed, 0 failed** (the same 38 checks plus 18 checks for crossfade, missing files, queue actions, shuffle/repeat and saved queues). The Phase 3 development build reported **64 passed, 0 failed** (the same 56 checks plus 8 checks for playlist folders, bulk remove, duplicate detection, missing-metadata detection and play counts). The Phase 4 development build reported **72 passed, 0 failed** in two runs in a row (the same 64 checks plus 8 checks for Phase 4 settings, shortcut handling, the output device fallback, lyric re-timing and reload). The Phase 5 development build reported **82 passed, 0 failed** in two runs in a row (the same 72 checks plus 10 checks for backup creation, validation, merge and replace restore, recovery backups, corrupted-backup rejection, optional music files and deletion). The 1.2.0 release build reports **91 passed, 0 failed** in two runs in a row (the same 82 checks plus 9 Phase 6 checks for audio reliability, accessibility and reduced motion). The packaged 1.2.0 app (`release/win-unpacked/Auralis.exe`, from the build that produced `release/Auralis-1.2.0-setup.exe` and `release/Auralis-1.2.0-portable.exe`; launched with `AURALIS_SMOKE`, a fresh `AURALIS_USER_DATA` folder and the bundled sync server) also reported **91 passed, 0 failed** in two runs in a row. The harness waits for the first track to advance (polling up to 4.5 s) instead of using a fixed delay, because cold packaged launches can start audio later. The download auto-import check also polls for the imported song to appear, because the download row is marked completed just before the import runs.

### Screenshot capture

```bash
npm run build
AURALIS_CAPTURE=docs/screenshots AURALIS_USER_DATA=/tmp/auralis-capture npx electron .
```

(On Windows use a Windows path for `AURALIS_USER_DATA`.) The capture harness imports six generated demo WAVs, labels them, seeds favourites/history/playlists, then captures every page of the real UI into PNG files and quits. The images in `docs/screenshots/` were produced this way.

## What is not covered by automated tests

- The UI is verified visually through the captured screenshots, not by UI automation frameworks.
- Native Windows folder and file pickers (used to choose a backup folder or restore from a backup file) were not clicked through automatically. Backup creation, listing, preview, restore, validation and deletion are covered through the IPC smoke checks and unit tests. The Backup & Restore settings section was not inspected by eye; the captured screenshots cover the main pages, Now Playing, playlist detail and Settings → Appearance.
- Real third-party OAuth flows (Spotify, Google, SoundCloud, Apple Music) need your developer credentials and a browser login, so they are not part of the automated smoke test. The public Spotify oEmbed fallback is tested.
- Audio output through a physical sound device is not asserted; the playback checks verify that the audio element loads the file through the custom protocol and that playback time advances.
- The 1.2.0 installer and portable exe were produced by electron-builder, both carry version 1.2.0 metadata, and the unpacked packaged app (`win-unpacked/Auralis.exe`) passed the full smoke test. The installer exe, the portable exe and the NSIS install/uninstall wizard were not executed by the maintainer.
