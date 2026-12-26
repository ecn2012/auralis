# Installing Auralis

Auralis is built for **Windows 10 and Windows 11 (x64)**.

## Option 1 — Installer (recommended)

1. Download `Auralis-1.2.0-setup.exe` from the [latest release](https://github.com/ecn2012/auralis/releases/latest).
2. Run it. Windows SmartScreen may warn because the build is not code-signed: choose **More info → Run anyway**.
3. Pick an installation folder (per-user install, no administrator rights needed).
4. The installer creates a Desktop shortcut, a Start Menu entry and an uninstaller (**Settings → Apps → Installed apps → Auralis**).
5. Launch **Auralis** from the Start Menu or Desktop.

Uninstalling does not delete your library database, playlists or covers. They live in `%APPDATA%\Auralis`. **Settings → Data Management → Reset preferences** only resets your preferences; to remove all data as well, delete `%APPDATA%\Auralis`.

## Option 2 — Portable build

1. Download `Auralis-1.2.0-portable.exe` from the release page.
2. Put it in any folder and run it. Nothing is installed.

The portable build still keeps its database and settings in `%APPDATA%\Auralis` so data is shared with an installed copy.

## First run

1. A short intro animation plays (skipped when Windows reduced motion is on).
2. Go to **Local Music** or **Import Music** and choose files or a folder, or drop audio files onto the window.
3. Auralis reads tags (title, artist, album, genre, year, track number), duration and embedded cover art, then adds the tracks to your library.
4. Press **Play** or hit `Space`.

Supported audio files: `.mp3`, `.wav`, `.flac`, `.aac`, `.m4a`, `.ogg`, `.opus`.

## Where your data lives

| What | Location |
| --- | --- |
| Database, settings, covers, lyrics | `%APPDATA%\Auralis` (`auralis.db`, `covers/`, `lyrics/`) |
| Downloaded music | `Music\Auralis Downloads` (changeable in **Settings → Downloads**) |
| Your original music files | Never moved or copied — Auralis reads them in place |

## Optional: API credentials

Auralis works without any credentials. To connect streaming platforms, copy `.env.example` to `.env` next to the app or in the project folder and fill in the values for the services you use. See [PLATFORMS.md](PLATFORMS.md).

For the installed app, put `.env` in the same folder as `Auralis.exe` (or set the variables in your environment before launching).

## Optional: cloud sync

Cloud sync needs a sync server. The simplest option is the bundled one:

```bash
npm run sync-server
```

It listens on `http://127.0.0.1:8787` and stores data in `server/data/db.json`. Then open **Settings → Cloud Sync**, enter the URL and enable sync. See [ACCOUNTS_AND_SYNC.md](ACCOUNTS_AND_SYNC.md).

## Updating

Install the newer `Auralis-x.y.z-setup.exe` over the old version. Your library and account stay in `%APPDATA%\Auralis`.

## Requirements

- Windows 10 (1809+) or Windows 11, x64
- A sound output device
- No runtime, Node.js or Visual C++ redistributable needed for the packaged builds

## Uninstall

Use **Settings → Apps → Installed apps → Auralis → Uninstall**, or run the uninstaller from the installation folder. To remove all data as well, delete `%APPDATA%\Auralis`.
