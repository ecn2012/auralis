# Development

## Stack

| Layer | Technology |
| --- | --- |
| Shell | Electron 45, electron-vite 6, Vite 8 |
| UI | React 19, TypeScript 5.9, Tailwind CSS 3, Framer Motion |
| State | Zustand |
| Icons | lucide-react |
| Database | SQLite via sql.js (WASM) stored as a file in `%APPDATA%\Auralis\auralis.db` |
| Tags | music-metadata |
| Tests | Vitest |
| Packaging | electron-builder (NSIS + portable) |

sql.js (WASM) was chosen instead of a native SQLite module so the build needs no C++ toolchain or native rebuilds.

## Setup

```bash
npm install
node node_modules/electron/install.js   # only if npm blocked Electron's postinstall download
npm run dev
```

`npm run dev` runs `electron-vite dev` with hot reload for the renderer.

Useful scripts:

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development with HMR |
| `npm run build` | Production bundles into `out/` |
| `npm run start` | Preview the production bundle |
| `npm run typecheck` | `tsc --noEmit` for main/preload (`tsconfig.node.json`) and renderer (`tsconfig.web.json`) |
| `npm run lint` | ESLint across the repo |
| `npm test` | Vitest unit tests |
| `npm run smoke` | End-to-end smoke test of the built app (needs `npm run build`) |
| `npm run build:win` | Installer + portable into `release/` |
| `npm run sync-server` | Start the bundled sync server on `http://127.0.0.1:8787` |
| `node scripts/make-icons.mjs` | Regenerate icons from `resources/icon.svg` |

## Architecture

```
src/main/index.ts        app bootstrap, env loading, windows, tray, media keys, harness trigger
src/main/db.ts           sql.js database wrapper, schema, debounced flush
src/main/settings.ts     typed settings store on top of the database
src/main/library.ts      imports, metadata, cover extraction, file watching, library folders
src/main/history.ts      listening history + stats
src/main/auth.ts         local accounts, scrypt, recovery codes, sessions
src/main/sync.ts         snapshot build, merge, HTTP client, auto sync
src/main/backup.ts       backup creation, integrity checks, restore planning, transactions, recovery backups
src/main/downloads.ts    downloads with range resume and auto-import
src/main/protocol.ts     auralis-media:// file protocol with HTTP Range support
src/main/ipc.ts          all ipcMain handlers (window.auralis API)
src/main/platforms/      adapters: oauth loopback/PKCE, spotify, youtube, soundcloud, applemusic, audiomack
src/main/harness.ts      smoke checks (AURALIS_SMOKE) and screenshot capture (AURALIS_CAPTURE)
src/preload/index.ts     contextBridge exposing window.auralis
src/shared/              types + pure helpers (url-detect, lrc, eq, sync, backup, validation, api types)
src/renderer/src/
  App.tsx                routing, global shortcuts, IPC event handling, test hooks
  lib/audio.ts           single audio element + Web Audio EQ + analyser
  lib/utils.ts           formatting, mediaUrl(), cover helpers
  store/                 zustand stores: player, settings, library, ui, features
  components/            Sidebar, TitleBar, PlayerBar, Visualizer, NowPlaying, MiniPlayer, BackupRestore, ...
  pages/                 Home, Discover, Library, LocalMusic, OnlineMusic, ImportMusic, Platforms,
                         Downloads, Playlists, PlaylistDetail, Favourites, History, CollectionDetail,
                         Profile, Settings
server/sync-server.mjs   bundled sync server
```

### Security model

- Renderer runs with `contextIsolation: true`, `nodeIntegration: false`, a sandboxed preload and a strict CSP. All privileged work goes through the typed `window.auralis` API.
- Local files are served to the renderer only through `auralis-media://` (range requests supported).
- Platform tokens are encrypted with `safeStorage` when available.
- `contextBridge` never exposes Node or Electron objects.

### Backup format

Backups are `.auralis-backup` JSON files with two top-level keys: `manifest` and `payload`.

- `manifest`: `format` (`auralis-backup`), `formatVersion` (1), `appVersion`, `schemaVersion`, `createdAt`, `categories`, `counts`, `includesMusicFiles` and `integrity` (`algorithm: sha256`, `payloadSha256`, `payloadBytes`).
- `payload`: `songs`, `playlists`, `playlistFolders`, `history`, `settings`, `smartPlaylists` (reserved, empty in this version), `covers` (base64 artwork with SHA-256) and, only when requested, `musicFiles`.
- The payload hash is computed over `canonicalJson(payload)` (sorted keys, no whitespace), so formatting changes do not break the hash.
- Optional music files live in a sibling folder named `<backup file name without extension>.music/`.
- Recovery backups are written to `%APPDATA%\Auralis\recovery-backups` before every restore.
- The format is versioned independently of the SQLite schema. `src/shared/backup.ts` validates structure and references; `src/main/backup.ts` adds cryptographic checks and the restore plan.

### Where to change things

- Add an IPC action: define it in `src/shared/api.ts` types, implement it in `src/main/ipc.ts`, expose it in `src/preload/index.ts`.
- Add a page: create `src/renderer/src/pages/X.tsx`, add a route in `App.tsx`, a navigation entry in `components/Sidebar.tsx`.
- Add a settings field: extend `AppSettings` in `src/shared/types.ts`, defaults in `src/main/settings.ts`, UI in `pages/Settings.tsx`.
- Add a platform adapter: implement `PlatformAdapter` in `src/main/platforms/`, register it in `src/main/platforms/index.ts` and add URL detection in `src/shared/url-detect.ts`.

## Code style

- TypeScript strict; no `any` in new public code unless unavoidable.
- Tailwind utility classes with the CSS variables `--accent`, `--accent-rgb`, `--accent-soft`, `--accent-glow` for theming.
- ESLint flat config (`eslint.config.js`): run `npm run lint` before pushing. Unused-variable warnings do not fail the build.
- Never commit secrets; `.env` is ignored, `.env.example` documents every variable.
- Git commits should be focused and describe why.

## Release process

See [BUILD.md](BUILD.md).
