# Accounts and cloud sync

## App account (local)

Auralis has its own account system, stored locally in `%APPDATA%\Auralis\auralis.db`. It is not a cloud identity unless you also enable sync.

- **Register** from **Profile → Create account**: username (3–24 letters, digits, underscore), email, password (at least 8 characters with letters and numbers), optional display name.
- Each account gets a one-time **recovery code** shown once after registration. Store it somewhere safe — it is the only way to reset a forgotten password.
- **Passwords** are hashed with scrypt (N=16384, r=8, p=1) and a random 16-byte salt. The plain password is never stored.
- **Sessions** are random 256-bit tokens stored hashed (SHA-256) with device name and timestamps. You can view sessions and revoke any of them; revoking the current session logs you out.
- **Change password** requires the current password and invalidates other sessions.
- **Reset password** with the recovery code sets a new password and revokes every session.
- **Profile**: change display name, avatar colour, username and email; delete the account (this signs out and removes the account record, while your library, playlists and history stay on the device).
- Login can be remembered or kept for the session only.

Registering an account is optional: the player, library, playlists and equaliser work without it. Saved resume position and preferences are stored in the settings table regardless of account state.

## Cloud sync

Cloud sync copies a small JSON snapshot (text only, never audio) between your device and a sync server:

- playlists and their song order,
- favourites,
- listening history,
- settings (theme, accent, EQ, playback options),
- metadata overrides (your edits to title/artist/album/genre/year/lyrics).

### Setup

1. Start a sync server:

   ```bash
   npm run sync-server
   ```

   Listens on `http://127.0.0.1:8787`, stores data in `server/data/db.json`.
   Environment: `PORT`, `HOST`, `AURALIS_SYNC_DATA`.

2. In Auralis open **Settings → Cloud Sync**.
3. Enter the server URL (default `http://127.0.0.1:8787`).
4. Enable sync. If the account does not exist on that server yet, Auralis registers it with your local username, email and password; otherwise it logs in. Use **Sync now** any time.

### How merging works

- Each record has an `updatedAt` timestamp. Conflicting changes go to the newer one (last-write-wins).
- Playlists: merged by `syncId`; deleted playlists leave a tombstone (`deletedPlaylists`) so a delete on one device removes the playlist on the other.
- Favourites: merged per song key, newer timestamp wins.
- History: union by entry id.
- Settings: the newer settings object wins as a whole.
- Metadata overrides: merged per song key, newer wins.
- Audio files are not uploaded. Song references use the normalised file path for local songs and `platform:externalId` for stream-only songs. The same paths on two machines sync cleanly; different paths keep their own entries.

The merge logic is pure and covered by unit tests in `tests/sync.test.ts`.

### The bundled sync server

`server/sync-server.mjs` is a single file with no dependencies:

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Service status |
| `POST` | `/api/register` | `{ username, email, password }` → `{ token, user }` |
| `POST` | `/api/login` | `{ identifier, password }` (email or username) → `{ token, user }` |
| `GET` | `/api/snapshot` | Current snapshot and revision (Bearer token) |
| `PUT` | `/api/snapshot` | `{ snapshot }` → `{ ok, rev }` (Bearer token) |

- Passwords are hashed with scrypt; tokens are random 256-bit values stored only as SHA-256 hashes.
- Data is stored in a single JSON file (`AURALIS_SYNC_DATA`, default `server/data/db.json`). Back it up by copying the file.
- It is intended for local use or a small private deployment behind a reverse proxy with HTTPS. It has no rate limiting or multi-tenant hardening. For public deployments put it behind HTTPS and restrict access.

### Disconnecting

Turn off **Enable cloud sync** in Settings → Cloud Sync. The local data stays; the server keeps its snapshot until you delete the server's data file.
