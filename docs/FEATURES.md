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
- Seek bar with buffered progress, volume slider, mute.
- Gapless-style preloading of the next queue track.
- Resume where you left off on the next launch (configurable in Settings → Playback).
- Sleep timer: 15/30/45/60/90/120 minutes or "end of current track", auto-cancels at the end.
- Missing or unreadable files show a clear error and playback stops safely.

## Audio quality

- 10-band graphical equaliser (31 Hz – 16 kHz, ±12 dB) with presets: Flat, Bass Boost, Treble Boost, Vocal, Rock, Pop, Electronic, Pod, Loudness, Night.
- Equaliser has a real Web Audio effect chain (`BiquadFilterNode`s) and an on/off switch.
- Live visualiser with four styles: Bars, Wave, Circle, Spectrum. It reads real frequency/time-domain data from an `AnalyserNode` when audio is flowing, and stays idle otherwise.
- Volume normalisation is not applied — no fake processing.

## Lyrics

- Automatic online lookup: when a local song has no embedded lyrics, Auralis asks LRCLIB (free, no account) for synced lyrics and saves them with the song. Turn it off in Settings → Playback.
- Use “Find lyrics online” in Now Playing to search again at any time.
- Synced lyrics with timestamps (`[mm:ss.xx]`) and plain lyrics.
- Loaded from embedded tags or from a `.lrc` file next to the audio file, or saved per song in the database (with "Synced" flag).
- Plain lyrics can be converted automatically to timed lines (LRC) when the duration is known.
- The Now Playing view highlights the current line and scrolls with playback.

## Now Playing & mini player

- Full Now Playing view with large artwork, visualiser, lyrics, favourite toggle, shuffle/repeat/seek and the queue.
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
- Playback: gapless preloading, remember playback position, show visualiser in Now Playing, and an explanation of how playback works.
- Audio & Equaliser: equaliser enable, presets, custom presets and bands, visualiser style.
- Music Library: library folders (scanned and watched while Auralis runs), auto-scan folders, scan on startup, rescan and remove-song actions.
- Downloads: download destination folder and a summary of what can and cannot be downloaded.
- Startup & System: launch at login, start minimised to tray, close to tray, minimise to tray, global media keys.
- Mini Player: always on top.
- Cloud Sync: server URL, enable/disable, sync now, status and last sync summary.
- Data Management: storage locations with open-folder buttons; maintenance actions to clear listening history and reset preferences.
- Keyboard Shortcuts and About Auralis (version, paths, credits).

## Internationalisation

The interface is in English only.
