# Troubleshooting

## The app does not start or shows a blank window

- Make sure you run a built app (`npm run build` first for `npm run start` / `npm run smoke`), or use a packaged build from the release page.
- Check `%APPDATA%\Auralis\logs` if present; for source runs, start with `ELECTRON_ENABLE_LOGGING=1` to see main-process and console output.
- If you see `Identifier 'require' has already been declared`, you are running a stale `out/` bundle against newer sources. Run `npm run build` again.

## SmartScreen or antivirus warning

The installer and portable exe are not code-signed. SmartScreen shows "Windows protected your PC" for new, unsigned publishers. Choose **More info → Run anyway** if you downloaded the file from this repository's Releases page.

## No sound

- Check the volume slider in the player bar and the Windows volume mixer (Auralis must not be muted there).
- Check **Settings → Audio & Equaliser**: nothing there mutes audio; an extreme equaliser does not cause silence unless bands are at −12 dB everywhere — reset to the **Flat** preset to be sure.
- A file that is missing or in an unsupported format shows an error in the player bar. Supported: MP3, WAV, FLAC, AAC, M4A, OGG, OPUS.
- Bluetooth devices: reconnect the device if it was switched after Auralis started.

## A song shows "could not be played"

- The file was moved, renamed or deleted. Auralis stores the absolute path. Re-import the file in its new location, or remove the missing entry from the library.
- WMA, AIFF, ALAC-in-M4A and other formats outside the supported list are rejected.

## Cover art is missing

- Auralis reads embedded cover art from the file's tags. It does not fetch covers from the internet for local files.
- If a file has no embedded picture, the UI shows a generated gradient placeholder based on the title.

## Imported file is not in the library

- Importing the same file again updates the existing entry instead of adding a duplicate.
- Check the import report (added / updated / skipped / errors) on the Import page.

## A platform link fails to resolve

- Without credentials only public metadata is available: Spotify/YouTube/SoundCloud track titles and Apple Music titles from the URL. Playlists and albums need platform credentials.
- Check `.env` in the project folder (or next to `Auralis.exe`): variable names must match `.env.example`.
- Connect the platform on **Connected Platforms** after adding the credentials; Google and Spotify apps must have `http://127.0.0.1:8888/callback` as an allowed redirect URI.
- Apple Music developer tokens expire; generate a new one if Apple lookups stop working.
- "Could not load full details…" means the account token failed and Auralis fell back to public information. Reconnect the platform.

## "This link is protected" when downloading

Spotify, YouTube, SoundCloud, Apple Music and Audiomack streams are protected and Auralis will not download them. Use their official offline features. Only direct audio links (URLs that point to an audio file) can be downloaded.

## Download fails or stalls

- The server may not support HTTP range requests; Auralis restarts the download from zero when that happens.
- A download starting with a 200/206 response that returns `text/html` is rejected — the link is a web page, not an audio file.
- Resume needs the same URL to still be valid; expired signed links fail and must be added again.

## Sync fails

- Start the sync server first: `npm run sync-server` (default `http://127.0.0.1:8787`).
- Check the URL in **Settings → Cloud Sync** (no trailing slash needed) and that the server responds at `/health`.
- **"Incorrect email/username or password"**: the server already has an account with this username/email and a different password. Use a fresh server data file, or an account whose password matches the server. Local account passwords and sync server passwords are separate.
- If the server data is stale or corrupted, stop the server, remove `server/data/db.json` and start it again (this deletes server-side accounts and snapshots).

## A backup is rejected or a restore fails

- "Not an Auralis backup", "failed its integrity check" and "incomplete or damaged" mean the file was changed, truncated or is not a backup. Nothing is changed when a backup is rejected. Create a new backup.
- "format version" or "newer version" means the backup was made by a newer Auralis release. Update Auralis and try again.
- Every restore first writes a recovery backup of your current data and verifies it. If the recovery backup cannot be written (for example the disk is full), the restore stops before changing anything.
- If the database update fails, all changes are rolled back and the result dialog shows the error. Your previous data is unchanged.
- The result dialog shows the path of the recovery backup. Use **Restore from file…** to pick it later and restore your previous state.
- Tracks whose music files are not on this PC stay in the library and are marked as missing. Their playlists, favourites and history are kept.
- If a music file next to a backup does not match its stored checksum, it is listed as damaged and is not restored. Library data from that backup still restores.
- With Cloud Sync on, Replace syncs removed playlists to your other devices. Listening history and favourites are combined by sync, so old entries from another device can come back after the next sync.
- A music file in a backup that points into Windows, Program Files, Program Files (x86), ProgramData, `%LOCALAPPDATA%\Microsoft\Windows` or a Windows Startup folder is skipped with a warning. It is never written there.

## Upgrading, uninstalling or reinstalling

- Your library, playlists, settings and account live in `%APPDATA%\Auralis`, not in the folder where Auralis is installed. Upgrading or reinstalling the app keeps them.
- The uninstaller has `deleteAppDataOnUninstall: false`, so uninstalling Auralis leaves `%APPDATA%\Auralis` (and its `recovery-backups` folder) in place. Reinstalling picks up the same data.
- Backups are written to the folder you choose in **Settings → Backup & Restore** (default `%APPDATA%\Auralis Backups`). Keep that folder when you uninstall if you want to restore later, and create a fresh backup before a large upgrade.
- The portable build also keeps its data in `%APPDATA%\Auralis`; you can move the portable exe without losing your library.
- The installer, uninstaller and reinstall flow were not clicked through automatically during development. Only the unpacked packaged app (`release/win-unpacked/Auralis.exe`) was run through the automated smoke test.

## Accessibility and keyboard use

- Press `Tab` / `Shift` + `Tab` to move between controls. Focus rings are shown on buttons, links, sliders, selects, checkboxes and tabs.
- Dialogs and overlays trap keyboard focus while open and return focus to the control that opened them when closed. `Esc` closes dialogs, search, the queue, Now Playing and the equaliser.
- Row actions that appear on hover also appear when the row receives keyboard focus.
- The song context menu can be used from the keyboard: open it with the More options button, then use the arrow keys, `Home`, `End`, `Enter` and `Esc`.
- Timed lyric lines, album cards, playlist cards and the mini player seek bar are reachable with `Tab` and activated with `Enter` or `Space`.
- **Reduced motion** follows Windows by default. Change it in **Settings → Appearance → Motion & accessibility** (Follow Windows, Always reduce, Never reduce). The setting also stops the animated splash, page transitions, the visualiser glow loop and smooth lyric scrolling.
- Toasts are announced through a polite live region; errors use an alert role. If a notification is missed, the same message appears in the page where the action was taken.

## Account recovery

- The recovery code is shown once when you register. If you lost it, a local account cannot be recovered (there is no email server); create a new account. Local data is not tied to the account, so playlists and history are kept.

## Media keys do not work

Another app may have registered them first. Close that app or switch off **Settings → Startup & System → Enable global media keys**.

## Where is my data?

- Database, covers, lyrics: `%APPDATA%\Auralis`
- Installer install location: the folder you choose (default per-user Programs folder); the portable build keeps nothing beside the exe
- Default downloads: `Music\Auralis Downloads`
- Default backup folder: `%APPDATA%\Auralis Backups`
- Recovery backups (made before each restore): `%APPDATA%\Auralis\recovery-backups`
- Sync server data: `server/data/db.json` (or `AURALIS_SYNC_DATA`)

Use **Settings → Backup & Restore** to create and restore backups. Backups contain library data only; accounts, platform tokens, sync credentials and music files are not included unless you turn on **Include music files**.

## Running from source on a machine where npm blocks postinstall

Some npm configurations block install scripts. If Electron is not downloaded after `npm install`, run:

```bash
node node_modules/electron/install.js
```

## Windows EPERM / rename errors in the log

`[db] save failed … EPERM` can appear if antivirus or a file indexer briefly locks `auralis.db`. Saving falls back to a direct write; if it persists, exclude `%APPDATA%\Auralis` from real-time scanning.
