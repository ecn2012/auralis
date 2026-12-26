import { randomUUID } from 'node:crypto'
import { safeStorage } from 'electron'
import type { Db } from './db'
import type { SettingStore } from './settings'
import type { LibraryManager, PlaylistRow, SongRow } from './library'
import type { SyncPlaylist, SyncSnapshot, SyncStatus, SongPatch } from '../shared/types'
import { mergeSnapshots, songSyncKey } from '../shared/sync'
import { rowToPlaylist } from './library'

interface SyncMetaRow {
  key: string
  value: string
}

function encrypt(value: string): string {
  if (!value) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(value).toString('base64')
  } catch {}
  return 'b64:' + Buffer.from(value).toString('base64')
}

function decrypt(value: string): string {
  if (!value) return ''
  try {
    if (value.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'))
    if (value.startsWith('b64:')) return Buffer.from(value.slice(4), 'base64').toString('utf8')
  } catch {}
  return ''
}

class SyncHttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

async function jsonRequest<T>(url: string, init: RequestInit = {}, timeoutMs = 12000): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  const text = await res.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {}
  if (!res.ok) throw new SyncHttpError(res.status, body?.error || `HTTP ${res.status}`)
  return body as T
}

export class SyncManager {
  private running = false
  private shuttingDown = false
  private timer: NodeJS.Timeout | null = null
  private status: SyncStatus
  private listeners: Array<(s: SyncStatus) => void> = []
  private lastSyncAt: number | null

  constructor(
    private db: Db,
    private settings: SettingStore,
    private library: LibraryManager,
    private getAccount: () => { username: string; email: string } | null,
    private onApplied: () => void
  ) {
    this.lastSyncAt = Number(this.meta('sync.lastSyncAt') || 0) || null
    this.status = {
      enabled: settings.current.syncEnabled,
      state: settings.current.syncEnabled ? 'idle' : 'disabled',
      lastSyncAt: this.lastSyncAt,
      message: settings.current.syncEnabled ? 'Ready to sync.' : 'Cloud sync is turned off.'
    }
  }

  onStatus(cb: (s: SyncStatus) => void): void {
    this.listeners.push(cb)
  }

  getStatus(): SyncStatus {
    return { ...this.status, enabled: this.settings.current.syncEnabled }
  }

  private setStatus(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch }
    const snapshot = this.getStatus()
    for (const cb of this.listeners) {
      try {
        cb(snapshot)
      } catch {}
    }
  }

  private meta(key: string): string | null {
    const row = this.db.get<SyncMetaRow>('SELECT value FROM sync_meta WHERE key = ?', [key])
    return row?.value ?? null
  }

  private setMeta(key: string, value: string): void {
    this.db.run('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value])
  }

  private serverUrl(): string {
    return (this.settings.current.syncServerUrl || 'http://127.0.0.1:8787').replace(/\/+$/, '')
  }

  private token(): string {
    return decrypt(this.meta('sync.token') || '')
  }

  hasCredentials(): boolean {
    return !!this.token()
  }

  /** Authenticates with the sync server using the local account credentials and enables sync. */
  async enable(password: string): Promise<SyncStatus> {
    const account = this.getAccount()
    if (!account) throw new Error('Sign in to your Auralis account before you turn on cloud sync.')
    if (!password) throw new Error('Enter your account password to set up cloud sync.')
    const base = this.serverUrl()
    let token = ''
    try {
      const res = await jsonRequest<{ token: string }>(`${base}/api/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: account.username, email: account.email, password })
      })
      token = res.token
    } catch (err) {
      if (err instanceof SyncHttpError && (err.status === 409 || err.status === 422)) {
        const res = await jsonRequest<{ token: string }>(`${base}/api/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: account.email, password })
        })
        token = res.token
      } else if (err instanceof SyncHttpError) {
        throw new Error(`Sync server rejected the request: ${err.message}`)
      } else {
        throw new Error(`Could not reach the sync server at ${base}. Start it with "npm run sync-server" or set your server URL.`)
      }
    }
    this.setMeta('sync.token', encrypt(token))
    this.setMeta('sync.serverUrl', base)
    this.settings.setKey('syncEnabled', true)
    this.setStatus({ enabled: true, state: 'idle', message: 'Sync enabled.' })
    return this.run()
  }

  disable(): SyncStatus {
    this.shuttingDown = true
    this.settings.setKey('syncEnabled', false)
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.setStatus({ enabled: false, state: 'disabled', message: 'Cloud sync is turned off.' })
    this.shuttingDown = false
    return this.getStatus()
  }

  /**
   * Called during application shutdown: cancels a scheduled sync and stops any sync
   * that would start after the database is closed.
   */
  shutdown(): void {
    this.shuttingDown = true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  /** Called by the IPC layer when the server URL changes. */
  updateServerUrl(url: string): void {
    this.settings.setKey('syncServerUrl', url)
    this.setMeta('sync.token', '')
  }

  scheduleSync(delay = 4000): void {
    if (this.shuttingDown) return
    if (!this.settings.current.syncEnabled || !this.hasCredentials()) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.run()
    }, delay)
  }

  async run(): Promise<SyncStatus> {
    if (this.shuttingDown) return this.getStatus()
    if (!this.settings.current.syncEnabled) {
      this.setStatus({ enabled: false, state: 'disabled', message: 'Cloud sync is turned off.' })
      return this.getStatus()
    }
    if (this.running) return this.getStatus()
    const account = this.getAccount()
    if (!account) {
      this.setStatus({ state: 'error', message: 'Sign in to your account to sync.' })
      return this.getStatus()
    }
    const token = this.token()
    if (!token) {
      this.setStatus({ state: 'error', message: 'Cloud sync is not set up. Confirm your password in Settings → Sync.' })
      return this.getStatus()
    }
    this.running = true
    this.setStatus({ enabled: true, state: 'syncing', message: 'Syncing…' })
    const base = this.serverUrl()
    try {
      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
      const remoteRes = await jsonRequest<{ snapshot: SyncSnapshot | null }>(`${base}/api/snapshot`, { headers })
      const local = this.buildLocalSnapshot()
      const merged = mergeSnapshots(local, remoteRes.snapshot)
      await jsonRequest(`${base}/api/snapshot`, { method: 'PUT', headers, body: JSON.stringify({ snapshot: merged }) })
      this.applySnapshot(merged)
      this.lastSyncAt = Date.now()
      this.setMeta('sync.lastSyncAt', String(this.lastSyncAt))
      this.setStatus({ state: 'synced', lastSyncAt: this.lastSyncAt, message: 'All changes synced.' })
      this.onApplied()
    } catch (err) {
      const message = (err as Error).message || 'Sync failed.'
      if (err instanceof SyncHttpError && (err.status === 401 || err.status === 403)) {
        this.setStatus({ state: 'error', message: 'Sync sign-in expired. Re-enter your password in Settings → Sync.' })
      } else {
        this.setStatus({ state: 'offline', message: `Sync server unreachable: ${message}` })
      }
    } finally {
      this.running = false
    }
    return this.getStatus()
  }

  // ---------------- Snapshot building ----------------

  private allSongs(): SongRow[] {
    return this.db.all<SongRow>('SELECT * FROM songs')
  }

  buildLocalSnapshot(): SyncSnapshot {
    const s = this.settings.current
    const songs = this.allSongs()
    const songById = new Map<number, SongRow>()
    const songByKey = new Map<string, SongRow>()
    for (const song of songs) {
      songById.set(song.id, song)
      songByKey.set(songSyncKey({ path: song.path, source: song.source, platform: song.platform, externalId: song.external_id }), song)
    }

    const playlistRows = this.db.all<PlaylistRow>('SELECT * FROM playlists WHERE deleted = 0')
    const playlists: SyncPlaylist[] = playlistRows.map((row) => {
      const pl = rowToPlaylist(row)
      const tracks = this.db
        .all<{ song_id: number; position: number }>('SELECT song_id, position FROM playlist_songs WHERE playlist_id = ? ORDER BY position ASC', [row.id])
        .map((t) => {
          const song = songById.get(t.song_id)
          if (!song) return null
          return {
            key: songSyncKey({ path: song.path, source: song.source, platform: song.platform, externalId: song.external_id }),
            position: t.position
          }
        })
        .filter((t): t is { key: string; position: number } => !!t)
      return {
        syncId: row.sync_id || this.ensurePlaylistSyncId(row.id),
        name: pl.name,
        description: pl.description,
        coverUrl: pl.coverUrl,
        platform: pl.platform,
        externalUrl: pl.externalUrl,
        createdAt: pl.createdAt,
        updatedAt: pl.updatedAt,
        tracks
      }
    })

    const deletedPlaylists = this.db
      .all<{ sync_id: string | null; updated_at: number }>('SELECT sync_id, updated_at FROM playlists WHERE deleted = 1 AND sync_id IS NOT NULL')
      .map((r) => ({ syncId: r.sync_id!, deletedAt: r.updated_at }))

    const favorites = songs.map((song) => ({
      key: songSyncKey({ path: song.path, source: song.source, platform: song.platform, externalId: song.external_id }),
      favorite: !!song.favorite,
      updatedAt: song.updated_at
    }))

    const historyRows = this.db.all<{ id: number; song_id: number; played_at: number; duration_played: number; sync_id: string | null }>(
      'SELECT * FROM history ORDER BY played_at ASC'
    )
    const history = historyRows
      .map((h) => {
        const song = songById.get(h.song_id)
        if (!song) return null
        if (!h.sync_id) {
          h.sync_id = randomUUID()
          this.db.run('UPDATE history SET sync_id = ? WHERE id = ?', [h.sync_id, h.id])
        }
        return {
          id: h.sync_id,
          key: songSyncKey({ path: song.path, source: song.source, platform: song.platform, externalId: song.external_id }),
          playedAt: h.played_at,
          durationPlayed: h.duration_played
        }
      })
      .filter((h): h is NonNullable<typeof h> => !!h)

    const metadataOverrides = songs
      .filter((song) => song.source === 'local' && song.updated_at > song.added_at + 500)
      .map((song) => ({
        key: songSyncKey({ path: song.path, source: song.source, platform: song.platform, externalId: song.external_id }),
        fields: {
          title: song.title,
          artist: song.artist,
          album: song.album,
          albumArtist: song.album_artist,
          genre: song.genre,
          year: song.year,
          trackNo: song.track_no,
          discNo: song.disc_no,
          lyrics: song.lyrics,
          lyricsSynced: !!song.lyrics_synced
        } as SongPatch,
        updatedAt: song.updated_at
      }))

    void songByKey

    return {
      version: 1,
      updatedAt: Date.now(),
      settings: {
        theme: s.theme,
        accent: s.accent,
        animations: s.animations,
        volume: s.volume,
        eqEnabled: s.eqEnabled,
        eqBands: s.eqBands,
        eqPreset: s.eqPreset,
        customEqPresets: s.customEqPresets,
        visualizerStyle: s.visualizerStyle,
        updatedAt: Number(this.meta('settings.updatedAt') || 0)
      },
      playlists,
      favorites,
      history,
      metadataOverrides,
      deletedPlaylists
    }
  }

  private ensurePlaylistSyncId(id: number): string {
    const existing = this.db.get<{ sync_id: string | null }>('SELECT sync_id FROM playlists WHERE id = ?', [id])
    if (existing?.sync_id) return existing.sync_id
    const syncId = randomUUID()
    this.db.run('UPDATE playlists SET sync_id = ? WHERE id = ?', [syncId, id])
    return syncId
  }

  // ---------------- Applying a merged snapshot ----------------

  applySnapshot(snapshot: SyncSnapshot): void {
    const now = Date.now()
    const songs = this.allSongs()
    const songByKey = new Map<string, SongRow>()
    for (const song of songs) {
      songByKey.set(songSyncKey({ path: song.path, source: song.source, platform: song.platform, externalId: song.external_id }), song)
    }

    // Settings (last writer wins by timestamp).
    const localSettingsTs = Number(this.meta('settings.updatedAt') || 0)
    if ((snapshot.settings?.updatedAt ?? 0) > localSettingsTs) {
      this.settings.update({
        theme: snapshot.settings.theme,
        accent: snapshot.settings.accent,
        animations: snapshot.settings.animations,
        volume: snapshot.settings.volume,
        eqEnabled: snapshot.settings.eqEnabled,
        eqBands: snapshot.settings.eqBands,
        eqPreset: snapshot.settings.eqPreset,
        customEqPresets: snapshot.settings.customEqPresets,
        visualizerStyle: snapshot.settings.visualizerStyle
      })
      this.setMeta('settings.updatedAt', String(snapshot.settings.updatedAt))
    }

    // Favourites.
    for (const fav of snapshot.favorites) {
      const song = songByKey.get(fav.key)
      if (!song) continue
      const current = !!song.favorite
      if (current !== fav.favorite) {
        this.db.run('UPDATE songs SET favorite = ?, updated_at = MAX(updated_at, ?) WHERE id = ?', [fav.favorite ? 1 : 0, fav.updatedAt, song.id])
      }
    }

    // Playlist tombstones.
    for (const tomb of snapshot.deletedPlaylists) {
      this.db.run('DELETE FROM playlist_songs WHERE playlist_id IN (SELECT id FROM playlists WHERE sync_id = ?)', [tomb.syncId])
      this.db.run('DELETE FROM playlists WHERE sync_id = ?', [tomb.syncId])
    }

    // Playlists.
    for (const pl of snapshot.playlists) {
      const existing = this.db.get<PlaylistRow>('SELECT * FROM playlists WHERE sync_id = ?', [pl.syncId])
      let playlistId: number
      if (!existing) {
        const res = this.db.run(
          'INSERT INTO playlists (name, description, cover_url, created_at, updated_at, source, platform, external_url, sync_id, deleted) VALUES (?,?,?,?,?,?,?,?,?,0)',
          [pl.name, pl.description, pl.coverUrl, pl.createdAt, pl.updatedAt, pl.platform ? 'platform' : 'local', pl.platform, pl.externalUrl, pl.syncId]
        )
        playlistId = res.lastId
      } else {
        playlistId = existing.id
        if (pl.updatedAt > existing.updated_at || existing.deleted) {
          this.db.run('UPDATE playlists SET name = ?, description = ?, cover_url = ?, updated_at = ?, deleted = 0, source = ?, platform = ?, external_url = ? WHERE id = ?', [
            pl.name, pl.description, pl.coverUrl, pl.updatedAt, pl.platform ? 'platform' : 'local', pl.platform, pl.externalUrl, playlistId
          ])
        } else {
          continue
        }
      }
      this.db.run('DELETE FROM playlist_songs WHERE playlist_id = ?', [playlistId])
      for (const t of [...pl.tracks].sort((a, b) => a.position - b.position)) {
        const song = songByKey.get(t.key)
        if (!song) continue
        this.db.run('INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?,?,?,?)', [playlistId, song.id, t.position, now])
      }
    }

    // History (union by sync id).
    for (const h of snapshot.history) {
      const exists = this.db.get('SELECT 1 AS x FROM history WHERE sync_id = ?', [h.id])
      if (exists) continue
      const song = songByKey.get(h.key)
      if (!song) continue
      this.db.run('INSERT INTO history (song_id, played_at, duration_played, sync_id) VALUES (?,?,?,?)', [song.id, h.playedAt, h.durationPlayed, h.id])
    }

    // Metadata overrides.
    const col: Record<string, string> = {
      title: 'title', artist: 'artist', album: 'album', albumArtist: 'album_artist', genre: 'genre', year: 'year',
      trackNo: 'track_no', discNo: 'disc_no', coverPath: 'cover_path', coverUrl: 'cover_url', lyrics: 'lyrics', lyricsSynced: 'lyrics_synced'
    }
    for (const ov of snapshot.metadataOverrides || []) {
      const song = songByKey.get(ov.key)
      if (!song || ov.updatedAt <= song.updated_at) continue
      const sets: string[] = []
      const params: (string | number | null)[] = []
      for (const [k, v] of Object.entries(ov.fields || {})) {
        if (!col[k] || v === undefined) continue
        sets.push(`${col[k]} = ?`)
        params.push(typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number | null))
      }
      if (!sets.length) continue
      sets.push('updated_at = ?')
      params.push(ov.updatedAt, song.id)
      this.db.run(`UPDATE songs SET ${sets.join(', ')} WHERE id = ?`, params)
    }
  }
}
