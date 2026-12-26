# Features

Everything listed here is implemented in the app. Where a feature depends on an external service or credentials, that is stated.

## Library

- Import single files or whole folders (multi-select dialogs), or drag and drop files/folders onto the window.
- Reads title, artist, album, album artist, genre, year, track/disc number, duration, bitrate, sample rate and embedded cover art (PNG/JPEG/WebP/GIF/BMP) with `music-metadata`. Embedded lyrics are imported too.
- Files without tags fall back to the file name and "Unknown Artist/Album".
- Duplicate files (same normalised path) are skipped, re-importing a moved or edited file updates it.
- Watched folders: a re-scan skips files that have the same size and modification time as the last import. A background scan shows progress and can be cancelled from Local Music. A deleted file is marked as missing, not removed, and songs in a folder that was not scanned (for example an unplugged drive) stay untouched.
- Edit metadata and lyrics for any song; the original file on disk is never modified. The metadata editor has an optional, unticked box to also write the tags into the audio file; only then is the file changed, and a backup copy is kept first.
- Remove songs from the library without deleting the file.
- Views: All Songs, Albums, Artists, Playlists, Recently Added, Recently Played and Most Played; filters for source (Everything / Local / Online), artist, album, genre, length and favourites; sort by title, artist, album, date added, duration or play count. Lists above 2000 songs show the first 2000 rows and ask you to search or filter.
- Library tools (Library page): a read-only duplicate report (same size and title, plus an exact hash check for files with the same size) and a missing-metadata report with an Edit button. Auralis never deletes duplicate files.
- Playlists: folders (create, rename, delete, drag a playlist into a folder, move a playlist from its page), covers, duplicate, rename, bulk add and bulk remove of tracks, drag-and-drop track reorder, drag-and-drop playlist order, sorting by name, date created, last changed or number of tracks, and empty states.
- Album and artist detail pages (open from library cards or search).

## Playback

- Audio engine: one `HTMLAudioElement` routed through Web Audio (10-band EQ, analyser, visualiser) plays normally. A second element is used only during a crossfade. Media Session metadata is set.
- Crossfade: off by default. Choose 2, 3, 5, 8 or 10 seconds in Settings → Playback behaviour. Near the end of a track, the next track fades in on the second element while the current track fades out (equal-power curve, so there is no volume jump and the EQ and visualiser keep working). Very short tracks (under 3 s) are not faded, and the fade is shortened for short tracks so it always ends before the track does. Skipping, pausing or choosing a new song cancels a fade cleanly; if the next file cannot play, the player stops the fade and skips to the next good track. Repeat one crossfades back into the same track.
- Queue panel: add to queue, play next, reorder by drag, remove, clear (keeps the current track), save the queue as a playlist, and restore recently saved queues (the last 5 saved queues, in order).
- Shuffle (reshuffle that keeps the current track first and avoids playing the just-played track again straight away), repeat off / all / one. Manual next always moves on; repeat one repeats only during automatic playback.
- Seek bar with buffered progress and accurate seeking. Elapsed time is shown on the left; the right side shows the total duration, or the time remaining when **Show remaining time** is on in Settings → Playback.
- Volume slider (double-click it to mute) and mute. The mute state is saved with the volume, so it survives a restart. Pressing a volume key unmutes.
- Audio output device: choose the system default or a connected output device from the speaker menu in the player bar, or in Settings → Audio & Equaliser. A build that cannot choose a device says so and plays on the system default. If a saved device is unplugged, playback falls back to the system default with a message.
- Gapless-style preloading of the next queue track.
- Resume where you left off on the next launch (configurable in Settings → Playback).
- Sleep timer: 15/30/45/60/90/120 minutes or "end of current track", auto-cancels at the end.
- Missing or unreadable files show a clear error and playback stops safely.

## Audio quality

- 10-band graphical equaliser (31 Hz – 16 kHz, ±12 dB) with presets: Flat, Bass Boost, Treble Boost, Vocal, Rock, Pop, Electronic, Pod, Loudness, Night.
- Equaliser has a real Web Audio effect chain (`BiquadFilterNode`s) and an on/off switch.
- Live visualiser with six styles: Bars, Wave, Circular, Spectrum, Mirror and Particles. It reads real frequency/time-domain data from an `AnalyserNode` when audio is flowing, and stays idle otherwise. It stops drawing while the window is hidden.
- The visualiser can be hidden from the player bar, from Now Playing, with the `V` key, or with **Show visualiser** in Settings → Playback. The style and the on/off state are saved.
- Volume normalisation is not applied — no fake processing.

## Lyrics

- Automatic online lookup: when a local song has no embedded lyrics, Auralis asks LRCLIB (free, no account) for synced lyrics and saves them with the song. Turn it off in Settings → Playback.
- Use “Find lyrics online” in Now Playing to search again at any time.
- Synced lyrics with timestamps (`[mm:ss.xx]`) and plain lyrics.
- Loaded from embedded tags or from a `.lrc` file next to the audio file, or saved per song in the database (with "Synced" flag).
- Plain lyrics can be converted automatically to timed lines (LRC) when the duration is known.
- The Now Playing view highlights the current line and scrolls with playback.
- Re-time a lyric line: click the clock button on a line in Now Playing (or focus the line with `Tab` and press `Enter`) to seek to its timestamp. The clock button appears on hover or keyboard focus, and gives the line the current playback position. Timed lines stay sorted.
- **Add timestamps** turns plain lyrics into simple LRC lines spread over the track duration. Plain lines without a timestamp are kept when you re-time one line.

## Now Playing & mini player

- Full Now Playing view with large artwork, visualiser and style picker, lyrics editor, favourite toggle, shuffle/repeat/seek and the queue.
- Artwork fades between covers, shows a loader while the next image loads, and keeps the previous cover visible for a moment so there is no flash. A blurred copy of the cover is the background, with a smooth crossfade when the track changes.
- Keyboard focus is visible on buttons, links, selects, checkboxes, sliders and tabs (focus ring).
- Compact **mini player** window: always-on-top frameless strip that mirrors the main player (play/pause, previous/next, seek, favourite, open main window). It is controlled over IPC, so both windows stay in sync.
- Minimise to tray: closing or minimising the main window hides it to the tray while music keeps playing (configurable in Settings → Startup & System).
- System-wide media keys: MediaPlayPause, MediaNextTrack, MediaPreviousTrack, MediaStop (toggle in Settings → Startup & System).

## Playlists, favourites, history & stats

- Playlists: create, rename, describe, duplicate, delete, add/remove songs, reorder by drag, play/shuffle a playlist.
- Favourites: toggle from any song row, the player bar or the Now Playing view.
- Listening history: every track counted once it passes the listen threshold (2 s, a quarter of short tracks, max 10 s); history list with a clear button.
- Statistics on the Profile page: total plays, listening time, top artists and top albums.
- Discover page: built only from your own listening data (top artists, top albums, genres in your library, forgotten favourites, recently added) — no external tracking.

## Search

- Global search overlay (`Ctrl+K` / `Ctrl+F`): songs, albums, artists, playlists, quick actions, and online search per connected platform.
- Library filter box with instant filtering.

## Downloads

- Download direct audio links (`direct` URLs that point to an audio file, verified with a range request before starting).
- Progress display, pause and resume (HTTP `Range`, automatic restart if the server ignores the range), cancel, retry, open file and open folder.
- Optionally auto-import finished downloads into the library.
- Protected streaming links (Spotify, YouTube, SoundCloud, Apple Music, Audiomack) are **rejected with a clear explanation**. Auralis never downloads or extracts protected audio.

## Platforms

See [PLATFORMS.md](PLATFORMS.md) for capabilities, setup and limits. In short: paste a link on **Import Music** or **Online Music**, or open **Connected Platforms**. Auralis resolves metadata (publicly where possible, with your own platform credentials for full lookups) and imports tracks or whole playlists/albums as **stream-only links** that open in the official app or browser.

## Account system

See [ACCOUNTS_AND_SYNC.md](ACCOUNTS_AND_SYNC.md). Local-first accounts: register with username/email/password (scrypt), login, logout, profile (display name), change password, list and revoke sessions, reset password with a one-time recovery code.

## Settings

- Appearance: 4 themes, 10 accent colours + custom colour, interface animations, reduced motion (follow Windows / always / never).
- Playback: gapless preloading, remember playback position, show visualiser in Now Playing, visualiser style (six styles), show remaining time, and an explanation of how playback works.
- Audio & Equaliser: output device (with an honest note when the build does not support device choice), equaliser enable, presets, custom presets and bands.
- Music Library: library folders (scanned and watched while Auralis runs), auto-scan folders, scan on startup, rescan and remove-song actions.
- Downloads: download destination folder and a summary of what can and cannot be downloaded.
- Startup & System: launch at login, start minimised to tray, close to tray, minimise to tray, global media keys.
- Mini Player: always on top.
- Cloud Sync: server URL, enable/disable, sync now, status and last sync summary.
- Data Management: storage locations with open-folder buttons; maintenance actions to clear listening history and reset preferences.
- Backup & Restore: choose the backup folder, create a backup (optional music-file copy is off by default), see every backup with date, size, counts and validation status, preview Merge or Replace before confirming, restore from any backup file, and delete backups with confirmation. Create Backup and Restore show clear progress and completion feedback.
- Keyboard Shortcuts: the full shortcut list, a recorder (click Change, press keys, Esc cancels, Backspace clears, duplicates are refused) and Reset to defaults. System-wide media keys and `Esc` are listed too. Press `Shift` + `?` in the app to open the shortcut overlay.
- Data Management → Reset preferences also resets remaining time, output device, shortcuts and mute.
- About Auralis (version, paths, credits).

## Backup & restore

- **Create backup** in Settings → Backup & Restore. Choose the backup folder; backups are named with the date and time and use the `.auralis-backup` format.
- A backup contains: settings and preferences (including equaliser presets, shortcuts, library folders and saved queues), playlists with folders and order, favourites, listening history and play counts, lyrics (plain and synced), edited track metadata and cached artwork. The artwork references travel with the backup and the image files are stored inside it.
- Each backup has a manifest with the format version (1), Auralis app version, library schema version, creation timestamp, included data categories, item counts and integrity information (SHA-256 of the payload plus its byte size). Each artwork file also has its own SHA-256. The full document is validated before any restore starts.
- **Portability**: the format uses portable song keys (normalised path for local files, platform plus external id for online tracks) and file names for artwork. Backups from one Auralis 1.2.0 installation open on another. A backup from a newer format version or newer library schema is rejected with a clear message.
- **Music files** are not included in ordinary backups. The **Include music files** switch (off by default) copies local audio files into a folder next to the backup. Each copied file is checked against its stored SHA-256 before it is shown as available or restored; a file that fails the check is reported and skipped. Files are restored only to the path of their own library track when the file is missing. Existing files are never overwritten, and a music file that targets Windows, Program Files, Program Files (x86), ProgramData, `%LOCALAPPDATA%\Microsoft\Windows` or a Windows Startup folder is skipped with a warning.
- **Restore**: pick a backup from the list or use **Restore from file…**. Choose **Merge** or **Replace** and review the preview first.
  - **Merge** combines the backup with current data: adds missing tracks and playlists, joins favourites (true wins), combines history without duplicates, fills missing lyrics/artwork, lets newer track details win, appends new tracks to matching playlists and keeps current settings. It never deletes current data.
  - **Replace** replaces settings, playlists, playlist folders, favourites, listening history, lyrics and track details with the backup. Library tracks that are not in the backup stay in the library. References such as the last track and saved queues are remapped to the restored items.
- **Duplicate handling**: songs match by portable key, playlists match by sync id or name, history entries match by sync id or exact song/time/duration. Running the same merge twice changes nothing.
- **Missing files**: when a local music file is not on this PC, its library entry is kept and marked as missing, so playlists, favourites and history stay intact. The preview and result show how many tracks are missing.
- **Recovery and safety**: before every restore a recovery backup of the current data is created, read back and verified. If it cannot be created or verified, the restore stops with no changes. Artwork and optional music files are prepared before the database update; all database changes run in one SQLite transaction. A failure rolls everything back and reports the error. The recovery backup stays available and can be restored with **Restore from file…**. Corrupted, tampered, incomplete or unsupported backups are rejected without changing data.
- **Backup list and deletion**: every backup in the folder shows its date, size, app version, counts and validation status. Delete a backup with confirmation; its copied music folder is removed too.
- **Not included**: local account passwords, connected platform tokens, cloud sync credentials and the database file itself. The backup format reserves a category for smart playlists; this version has no smart-playlist feature, so the category is empty.
- **Cloud Sync**: Replace marks removed playlists as deleted so the deletion syncs to other devices. History and favourites are combined by sync, not deleted on the sync server, so older history entries or favourites from another device can come back after the next sync.

## Accessibility

- Every icon-only button has an accessible name (`aria-label` or visible label), including transport controls, window buttons, row actions, the mini player, toasts and dialog close buttons.
- Form fields on Settings, Profile, Import Music, Discover, Downloads, Playlists, SongsView, the metadata editor and the playlist form have labels linked with `htmlFor`/`id` or an `aria-label`. Validation and error messages use an alert role.
- Dialogs and overlays use `role="dialog"`, `aria-modal="true"` and a label. The shared Modal moves focus inside, keeps `Tab` / `Shift` + `Tab` within the dialog, closes on `Esc` and returns focus to the control that opened it. The search overlay, queue panel and context menu follow the same pattern; the context menu supports arrow keys, `Home`, `End` and `Enter`.
- Toggles (theme, accent, equaliser, mute, shuffle, repeat, favourites, filters, visualiser, sidebar) expose their state with `aria-pressed`, `aria-checked` or `aria-current`.
- Focus-visible rings are defined for buttons, links, tabs, menu items, sliders, selects, checkboxes, textareas and summary elements. Hover-revealed row actions also appear when keyboard focus enters the row.
- Text contrast was raised across every screen (secondary text and placeholders now use at least 55–65% white on the dark glass background) and input and ghost-button borders are clearer.
- Toasts live in a polite live region (`role="region"`, `aria-live="polite"`); errors use `role="alert"`.
- Reduced motion follows Windows by default and can be set to Follow Windows, Always reduce or Never reduce in Settings → Appearance. The preference updates the document, disables Framer Motion transforms through `MotionConfig`, stops CSS animations and skeleton shimmer, turns off smooth lyric scrolling and pauses the looping glow and floating animations.
- Timed lyric lines, album and playlist cards are keyboard-operable. Existing keyboard shortcuts are unchanged.

## Internationalisation

The interface is in English only.
