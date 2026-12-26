# Changelog

All notable changes to Auralis are recorded here. The current public version is **1.2.0**.

## [1.2.0] — 2026-12-26

Auralis 1.2.0 adds crossfade, saved queues, playlist folders, library tools, player experience settings, backup and restore, and a wide accessibility and reliability pass. Windows builds: `Auralis-1.2.0-setup.exe` (installer) and `Auralis-1.2.0-portable.exe` (portable). Updates from 1.1.0 keep your library, playlists and account in `%APPDATA%\Auralis`; the database migrates to schema v2 after a backup, and 1.1.0 backups can be restored.

### Phase 6 — Final polish, performance, accessibility and release readiness

- **Accessibility**
  - The shared Modal now moves focus inside the dialog, traps `Tab` / `Shift` + `Tab`, closes on `Esc` and restores focus to the control that opened it. Dialogs and overlays use `role="dialog"`, `aria-modal="true"` and a label.
  - Search overlay, queue panel and song context menu gained dialog semantics and keyboard support. The context menu works with arrow keys, `Home`, `End`, `Enter` and `Esc`.
  - Icon-only buttons across the app (title bar, sidebar, player bar, Now Playing, queue, cards, song rows, equaliser, mini player, settings, library pages, downloads, platforms, history, profile, import, backup) have accessible names and pressed/checked state where relevant.
  - Form fields have linked labels (`htmlFor`/`id` or `aria-label`) in the metadata editor, playlist form, Settings (appearance, sync, library, equaliser), Profile, Import Music, Discover, Downloads, Playlists, PlaylistDetail and SongsView. Error and validation messages use `role="alert"`.
  - Theme, accent, filter, bulk-selection, sidebar and section toggles expose `aria-pressed` or `aria-current`.
  - Toasts use a polite live region; errors use `role="alert"`. Toasts and playback errors have labelled dismiss buttons.
  - Focus-visible rings were added for tabs, menu items, textareas and summary elements. Hover-revealed row actions stay visible while keyboard focus is inside the row.
  - Timed lyric lines, album cards and playlist cards are operable from the keyboard. The mini player seek bar is labelled.
- **Contrast** — secondary text, labels, placeholders and icons were raised from 20–50% white to 55–65% white on the dark glass background. Input and ghost-button borders were made clearer. Text emphasis on inactive lyric lines was raised.
- **Reduced motion** — the OS preference now applies as a CSS fallback when the in-app setting is on "Follow Windows" (or settings are not loaded yet). A `MotionConfig` drives Framer Motion from the same preference, the CSS rule stops skeleton shimmer and equaliser bars, smooth lyric scrolling becomes instant, and looping glow/pulse animations stop. The mini player follows the OS preference.
- **Performance**
  - `playlists:list` loads every playlist with its songs in one batched query (`LibraryManager.listPlaylistsWithSongs`) instead of two queries per playlist.
  - The search overlay computes `searchSongs` once per query instead of once per result row.
  - Song rows and song cards subscribe to boolean selectors, so play/pause no longer re-renders every row and card.
  - The Home visualiser pauses while the full Now Playing view is open so only one canvas draws at a time.
  - Playlist artwork import now rejects unsupported image types and files over 25 MB.
- **Security and reliability**
  - Backup restore skips any music file that targets Windows, Program Files, Program Files (x86), ProgramData, `%LOCALAPPDATA%\Microsoft\Windows` or a Windows Startup folder, or uses a relative path. A warning is reported and the data restore continues.
  - `will-navigate` is restricted to the same dev-server origin in development and denied in production. The mini player window now has the same external-link and navigation guards as the main window, and external links only open for `http(s)` URLs.
- **Bug fixes**
  - The Local Music folder row now uses a folder icon for "Open folder in Explorer" instead of a refresh icon.
  - Reduced-motion detection no longer reports "no motion reduction" before settings finish loading.
- **Packaging and checks** — Windows installer and portable builds generated with electron-builder; the unpacked packaged app was run through the smoke test. Typecheck, ESLint (0 errors, 0 warnings), 187 unit tests and 91 smoke checks pass.
- **Documentation** — README, FEATURES, TESTING, TROUBLESHOOTING and SHORTCUTS updated; this changelog added.

### Phase 5 — Backup, restore and data management

- Versioned `.auralis-backup` files with manifest, SHA-256 payload integrity, per-cover hashes and validation before any restore.
- Merge and Replace restore modes with a preview, reference remapping, duplicate handling and tombstones for sync.
- Verified recovery backup before every restore; database changes run in a single transaction and roll back on failure, removing new files.
- Optional (off-by-default) copy of local music files with checksum checks before listing, preview and restore.
- Backup list with validation status, deletion with optional music folder, and Data Management → Backup & Restore settings.

### Phase 4 — Player experience polish

- Show remaining time option in the player bar and Now Playing.
- Audio output device selection with honest fallback when the build or device is unavailable.
- Visualiser styles (Bars, Wave, Circle, Spectrum, Mirror, Particles), show/hide from the player bar, Now Playing, `V` or Settings.
- Configurable keyboard shortcuts with recorder, conflict detection, clearing and reset to defaults.
- Lyric line re-timing and plain-to-timed conversion; mute state saved with volume.

### Phase 3 — Smart library, playlist folders and metadata tools

- Playlist folders, drag-and-drop playlist ordering, sorting keys, duplication with folder and cover, bulk add/remove and track counts.
- Library tools: read-only duplicate report and missing-metadata report with edit action.
- Library views for recently added, recently played and most played; enhanced metadata editing.

### Phase 2 — Crossfade, saved queues and shuffle/repeat improvements

- Optional equal-power crossfade (2, 3, 5, 8, 10 seconds; off by default) using a second audio element with safe fallback on errors.
- Queue panel with save-as-playlist and restore of recently saved queues, plus drag reordering.
- Shuffle that keeps the current track first and avoids immediate repeats; repeat off/all/one rules; previous-track behaviour.

### Phase 1 — Reliability hardening

- Hardened playback, library scanning, database migration and settings validation; read-only checks against a 1.1.0 database.

### Release preparation

- Version bumped to 1.2.0 in `package.json` and `package-lock.json`. The lyrics lookup and download User-Agents now use the running app version (`Auralis/<version>`), the Settings version fallback says 1.2.0, and the backup manifest smoke check compares against the running app version.
- The smoke harness now waits for two asynchronous results instead of fixed timing: the first track advancing after play, and the downloaded file appearing in the library after auto-import.
- The Release workflow now runs typecheck, unit tests and the bundle build as separate steps, so a failed check stops packaging and publishing.
- Windows installer `Auralis-1.2.0-setup.exe` (about 140 MB) and portable `Auralis-1.2.0-portable.exe` (about 120 MB) carry version 1.2.0 metadata. The packaged 1.2.0 app passed all 91 smoke checks in two runs.

## [1.1.0] — 2026-12-23

- Brand platform icons, automatic LRCLIB lyrics lookup, GitHub Releases update checker, listening history fixes and smoother UI transitions.
- Windows installer and portable builds for the public release.

## [1.0.0] — 2026-12-22

- Local-first Windows desktop music player: library import and tagging, playlists, favourites, listening history, 10-band equaliser, visualiser, lyrics, downloads, platforms, local accounts, optional cloud sync, themes and keyboard shortcuts.
