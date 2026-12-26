import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync, watch, type FSWatcher, type Stats } from 'node:fs'
import { basename, extname, join, resolve, sep } from 'node:path'
import { parseFile } from 'music-metadata'
import type { Db, Param } from './db'
import { isAudioFile } from '../shared/url-detect'
import type { ExternalTrack, ImportResult, Playlist, PlaylistWithSongs, Song, SongPatch } from '../shared/types'

export interface SongRow {
  id: number
  path: string
  title: string
  artist: string
  album: string
  album_artist: string
  genre: string
  year: number | null
  track_no: number | null
  disc_no: number | null
  duration: number
  bitrate: number | null
  sample_rate: number | null
  codec: string
  format: string
  size: number
  cover_path: string | null
  cover_url: string | null
  lyrics: string | null
  lyrics_synced: number
  added_at: number
  updated_at: number
  play_count: number
  last_played_at: number | null
  favorite: number
  source: string
  platform: string | null
  external_id: string | null
  external_url: string | null
  stream_only: number
  missing: number
}

export function rowToSong(r: SongRow): Song {
  return {
    id: r.id,
    path: r.path,
    title: r.title,
    artist: r.artist,
    album: r.album,
    albumArtist: r.album_artist || r.artist,
    genre: r.genre,
    year: r.year,
    trackNo: r.track_no,
    discNo: r.disc_no,
    duration: r.duration,
    bitrate: r.bitrate,
    sampleRate: r.sample_rate,
    codec: r.codec,
    format: r.format,
    size: r.size,
    coverPath: r.cover_path,
    coverUrl: r.cover_url,
    lyrics: r.lyrics,
    lyricsSynced: !!r.lyrics_synced,
    addedAt: r.added_at,
    updatedAt: r.updated_at,
    playCount: r.play_count,
    lastPlayedAt: r.last_played_at,
    favorite: !!r.favorite,
    source: r.source === 'platform' ? 'platform' : 'local',
    platform: r.platform,
    externalId: r.external_id,
    externalUrl: r.external_url,
    streamOnly: !!r.stream_only,
    missing: !!r.missing
  }
}

export interface PlaylistRow {
  id: number
  name: string
  description: string
  cover_path: string | null
  cover_url: string | null
  created_at: number
  updated_at: number
  source: string
  platform: string | null
  external_url: string | null
  sync_id: string | null
  deleted: number
}

export function rowToPlaylist(r: PlaylistRow): Playlist {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    coverPath: r.cover_path,
    coverUrl: r.cover_url,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    source: r.source === 'platform' ? 'platform' : 'local',
    platform: r.platform,
    externalUrl: r.external_url
  }
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp'
}

export function extFromMime(mime: string): string {
  return MIME_EXT[mime.toLowerCase()] || 'jpg'
}

const MAX_SCAN_DEPTH = 40

interface WalkHooks {
  shouldCancel?: () => boolean
  onError?: (folder: string, err: Error) => void
  onFound?: (file: string) => void
}

/**
 * Non-blocking folder walk. Calls onFound for each audio file, yields to the event loop
 * between folders, and stops as soon as shouldCancel() returns true.
 */
async function walkAudioFiles(folder: string, hooks: WalkHooks = {}, depth = 0): Promise<void> {
  if (depth > MAX_SCAN_DEPTH || hooks.shouldCancel?.()) return
  let entries: string[]
  try {
    entries = readdirSync(folder)
  } catch (err) {
    hooks.onError?.(folder, err as Error)
    return
  }
  for (const name of entries) {
    if (hooks.shouldCancel?.()) return
    if (name.startsWith('.')) continue
    const full = join(folder, name)
    let st: Stats
    try {
      st = statSync(full)
    } catch {
      continue
    }
    if (st.isDirectory()) {
      await walkAudioFiles(full, hooks, depth + 1)
    } else if (st.isFile() && isAudioFile(full)) {
      hooks.onFound?.(full)
    }
  }
  await new Promise<void>((r) => setTimeout(r, 0))
}

export interface ScanProgress {
  phase: 'discovering' | 'importing' | 'done'
  folder: string
  found: number
  processed: number
  added: number
  updated: number
  skipped: number
  errors: number
}

export interface ScanHandle {
  promise: Promise<ImportResult>
  cancel(): void
}

interface ImportHooks {
  shouldCancel?: () => boolean
  onProgress?: (done: number, total: number) => void
}

export class LibraryManager {
  private watchers = new Map<string, FSWatcher>()
  private watchTimers = new Map<string, NodeJS.Timeout>()
  private scanRunning = false
  private scanAbort: (() => void) | null = null

  constructor(
    private db: Db,
    private coversDir: string,
    private onChanged: () => void
  ) {
    mkdirSync(coversDir, { recursive: true })
  }

  listSongs(): Song[] {
    return this.db.all<SongRow>('SELECT * FROM songs ORDER BY added_at DESC').map(rowToSong)
  }

  getSong(id: number): Song | null {
    const row = this.db.get<SongRow>('SELECT * FROM songs WHERE id = ?', [id])
    return row ? rowToSong(row) : null
  }

  findSongByPath(filePath: string): Song | null {
    const row = this.db.get<SongRow>('SELECT * FROM songs WHERE path = ?', [filePath])
    return row ? rowToSong(row) : null
  }

  saveCoverBuffer(data: Uint8Array, mime: string): string {
    const ext = extFromMime(mime || 'image/jpeg')
    const hash = createHash('sha1').update(data).digest('hex')
    const file = join(this.coversDir, `${hash}.${ext}`)
    if (!existsSync(file)) writeFileSync(file, data)
    return file
  }

  /**
   * Imports a list of audio files.
   * - Same-size, unchanged-mtime files already in the library are skipped on rescan (no tag parsing).
   * - Files with broken tags still import with file-name fallbacks; no entry is duplicated.
   * - Hooks allow progress display and safe cancellation (imported files are kept).
   */
  async importFiles(files: string[], force = false, hooks: ImportHooks = {}): Promise<ImportResult> {
    const result: ImportResult = { added: 0, updated: 0, skipped: 0, errors: [] }
    let processed = 0
    for (const raw of files) {
      if (hooks.shouldCancel?.()) break
      processed++
      if (processed % 5 === 0 || processed === files.length) hooks.onProgress?.(processed, files.length)
      const file = resolve(raw)
      if (!isAudioFile(file)) continue
      if (!existsSync(file)) {
        result.skipped++
        continue
      }
      try {
        let stat: Stats
        try {
          stat = statSync(file)
        } catch {
          result.skipped++
          continue
        }
        const existing = this.findSongByPath(file)
        if (existing && !force) {
          const unchanged = existing.size === stat.size && existing.updatedAt >= Math.floor(stat.mtimeMs) - 1000 && !existing.missing
          if (unchanged) {
            result.skipped++
            continue
          }
        }
        type Parsed = Awaited<ReturnType<typeof parseFile>>
        let meta: Parsed
        try {
          meta = await parseFile(file, { duration: true, skipCovers: false })
        } catch (parseErr) {
          // Corrupted or unknown tags: keep the song with safe file-name metadata.
          console.warn('[library] metadata parse failed, using file-name fallback:', basename(file))
          void parseErr
          meta = { common: {}, format: {} } as unknown as Parsed
        }
        const c = meta.common as typeof meta.common & {
          albumartist?: string
          genre?: string[]
          year?: number
          trackNumber?: number
          discNumber?: number
          track?: { no: number | null }
          disk?: { no: number | null }
        }
        const f = meta.format || ({} as Parsed['format'])
        const now = Date.now()
        let coverPath: string | null = existing?.coverPath ?? null
        const pic = c.picture?.[0]
        if (pic?.data?.length) {
          try {
            coverPath = this.saveCoverBuffer(pic.data, pic.format || 'image/jpeg')
          } catch (err) {
            console.warn('[library] cover extract failed', err)
          }
        }
        const title = (c.title || '').trim() || basename(file, extname(file))
        const artist = (c.artist || c.artists?.[0] || '').trim() || 'Unknown Artist'
        const album = (c.album || '').trim() || 'Unknown Album'
        const albumArtist = (c.albumArtist || c.albumartist || artist).trim()
        const genre = (c.genres?.[0] || c.genre?.[0] || '').trim()
        const parsedYear = c.date ? parseInt(String(c.date).slice(0, 4), 10) : NaN
        const year = c.year ? Number(c.year) : Number.isFinite(parsedYear) && parsedYear > 0 ? parsedYear : null
        const trackNo = c.track?.no ?? c.trackNumber ?? null
        const discNo = c.disk?.no ?? c.discNumber ?? null
        const format = (f.container || extname(file).slice(1) || '').toUpperCase()
        const codec = f.codec || format
        if (existing) {
          this.db.run(
            `UPDATE songs SET title=?, artist=?, album=?, album_artist=?, genre=?, year=?, track_no=?, disc_no=?,
             duration=?, bitrate=?, sample_rate=?, codec=?, format=?, size=?, cover_path=?, added_at=?, updated_at=?, missing=0
             WHERE id=?`,
            [
              title, artist, album, albumArtist, genre, year, trackNo, discNo, f.duration ?? 0, f.bitrate ? Math.round(f.bitrate) : null,
              f.sampleRate ?? null, codec, format, stat.size, coverPath, existing.addedAt, now, existing.id
            ]
          )
          result.updated++
        } else {
          const embeddedLyrics = c.lyrics as unknown[] | undefined
          let lyrics: string | null = null
          if (Array.isArray(embeddedLyrics) && embeddedLyrics.length) {
            const first = embeddedLyrics[0] as unknown
            const text =
              typeof first === 'string'
                ? first
                : ((first as { text?: string; lyrics?: string } | null)?.text ?? (first as { lyrics?: string } | null)?.lyrics ?? '')
            lyrics = text || null
          }
          this.db.run(
            `INSERT INTO songs (path, title, artist, album, album_artist, genre, year, track_no, disc_no, duration, bitrate, sample_rate,
             codec, format, size, cover_path, lyrics, lyrics_synced, added_at, updated_at, source)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'local')`,
            [
              file, title, artist, album, albumArtist, genre, year, trackNo, discNo, f.duration ?? 0,
              f.bitrate ? Math.round(f.bitrate) : null, f.sampleRate ?? null, codec, format, stat.size, coverPath,
              lyrics, lyrics && /\[\d{1,3}:\d{1,2}/.test(lyrics) ? 1 : 0, now, now
            ]
          )
          result.added++
        }
      } catch (err) {
        result.skipped++
        result.errors.push(`${basename(file)}: ${(err as Error).message}`)
      }
    }
    if (result.added || result.updated) this.onChanged()
    return result
  }

  /**
   * Scans a folder in the background. Returns a handle with cancel() and a promise.
   * A cancelled scan keeps everything imported so far and stops promptly.
   */
  scanFolder(folder: string, hooks: { onProgress?: (p: ScanProgress) => void; force?: boolean } = {}): ScanHandle {
    let cancelled = false
    const cancel = (): void => {
      cancelled = true
    }
    const promise = (async (): Promise<ImportResult> => {
      const result: ImportResult = { added: 0, updated: 0, skipped: 0, errors: [] }
      if (this.scanRunning) {
        result.errors.push('A scan is already running.')
        return result
      }
      this.scanRunning = true
      this.scanAbort = cancel
      const dir = resolve(folder)
      const emit = (phase: ScanProgress['phase'], found: number, processed: number): void => {
        hooks.onProgress?.({
          phase,
          folder: dir,
          found,
          processed,
          added: result.added,
          updated: result.updated,
          skipped: result.skipped,
          errors: result.errors.length
        })
      }
      try {
        if (!existsSync(dir)) {
          result.errors.push(`Folder not found: ${dir}`)
          emit('done', 0, 0)
          return result
        }
        const files: string[] = []
        await walkAudioFiles(dir, {
          shouldCancel: () => cancelled,
          onError: (badFolder) => {
            result.errors.push(`Folder could not be read: ${badFolder}`)
          },
          onFound: (file) => {
            files.push(file)
            if (files.length % 25 === 0) emit('discovering', files.length, 0)
          }
        })
        emit('discovering', files.length, 0)
        if (cancelled) {
          emit('done', files.length, 0)
          return result
        }
        const r = await this.importFiles(files, !!hooks.force, {
          shouldCancel: () => cancelled,
          onProgress: (done, total) => {
            if (done % 5 === 0 || done === total) emit('importing', total, done)
          }
        })
        result.added += r.added
        result.updated += r.updated
        result.skipped += r.skipped
        result.errors.push(...r.errors)
        emit('done', files.length, files.length)
      } finally {
        if (this.scanAbort === cancel) this.scanAbort = null
        this.scanRunning = false
      }
      return result
    })()
    return { promise, cancel }
  }

  isScanning(): boolean {
    return this.scanRunning
  }

  cancelScan(): void {
    this.scanAbort?.()
  }

  /**
   * Flags local songs inside the scanned folders whose files are gone as missing.
   * Never removes songs and never flags songs outside the scanned folders, so a
   * temporarily unavailable drive cannot mark its songs.
   */
  markMissingInFolders(folders: string[]): number {
    const roots = folders.map((f) => resolve(f))
    const rows = this.db.all<{ id: number; path: string }>("SELECT id, path FROM songs WHERE source = 'local' AND path <> '' AND missing = 0")
    const toMark: number[] = []
    for (const row of rows) {
      const inFolder = roots.some((root) => row.path === root || row.path.startsWith(root.endsWith(sep) ? root : root + sep))
      if (!inFolder) continue
      if (!existsSync(row.path)) toMark.push(row.id)
    }
    if (toMark.length) {
      this.db.transaction(() => {
        for (const id of toMark) this.db.run('UPDATE songs SET missing = 1 WHERE id = ?', [id])
      })
      this.onChanged()
    }
    return toMark.length
  }

  /** Scans all folders in sequence, emitting progress, then flags missing files inside them. */
  async scanFolders(folders: string[], hooks: { onProgress?: (p: ScanProgress) => void } = {}): Promise<ImportResult> {
    const combined: ImportResult = { added: 0, updated: 0, skipped: 0, errors: [] }
    const scanned: string[] = []
    for (const folder of folders) {
      if (this.scanRunning) break
      if (!existsSync(folder)) {
        combined.errors.push(`Folder not found: ${folder}`)
        continue
      }
      const r = await this.scanFolder(folder, hooks).promise
      if (r.errors.includes('A scan is already running.')) break
      scanned.push(folder)
      combined.added += r.added
      combined.updated += r.updated
      combined.skipped += r.skipped
      combined.errors.push(...r.errors)
    }
    this.markMissingInFolders(scanned)
    return combined
  }

  async importFolder(folder: string): Promise<ImportResult> {
    const dir = resolve(folder)
    const files: string[] = []
    await walkAudioFiles(dir, { onFound: (file) => files.push(file) })
    return this.importFiles(files)
  }

  removeSong(id: number, deleteFile = false): { ok: boolean; error?: string } {
    const song = this.getSong(id)
    if (!song) return { ok: false, error: 'Song not found.' }
    if (deleteFile && song.source === 'local' && song.path && existsSync(song.path)) {
      try {
        unlinkSync(song.path)
      } catch (err) {
        return { ok: false, error: `Could not delete the file: ${(err as Error).message}` }
      }
    }
    this.db.transaction(() => {
      this.db.run('DELETE FROM playlist_songs WHERE song_id = ?', [id])
      this.db.run('DELETE FROM history WHERE song_id = ?', [id])
      this.db.run('DELETE FROM songs WHERE id = ?', [id])
    })
    this.onChanged()
    return { ok: true }
  }

  updateSong(id: number, patch: SongPatch): Song | null {
    const song = this.getSong(id)
    if (!song) return null
    const allowed: Array<keyof SongPatch> = ['title', 'artist', 'album', 'albumArtist', 'genre', 'year', 'trackNo', 'discNo', 'coverPath', 'coverUrl', 'lyrics', 'lyricsSynced']
    const sets: string[] = []
    const params: Param[] = []
    const col: Record<string, string> = {
      title: 'title', artist: 'artist', album: 'album', albumArtist: 'album_artist', genre: 'genre', year: 'year',
      trackNo: 'track_no', discNo: 'disc_no', coverPath: 'cover_path', coverUrl: 'cover_url', lyrics: 'lyrics', lyricsSynced: 'lyrics_synced'
    }
    for (const key of allowed) {
      if (!(key in patch)) continue
      let value = patch[key] as Param | boolean | undefined
      if (typeof value === 'boolean') value = value ? 1 : 0
      if (value === undefined) value = null
      sets.push(`${col[key]} = ?`)
      params.push(value)
    }
    if (!sets.length) return song
    sets.push('updated_at = ?')
    params.push(Date.now(), id)
    this.db.run(`UPDATE songs SET ${sets.join(', ')} WHERE id = ?`, params)
    this.onChanged()
    return this.getSong(id)
  }

  setFavorite(id: number, favorite: boolean): void {
    this.db.run('UPDATE songs SET favorite = ?, updated_at = ? WHERE id = ?', [favorite ? 1 : 0, Date.now(), id])
    this.onChanged()
  }

  setCoverFromBuffer(songId: number, data: Uint8Array, mime: string): Song | null {
    const coverPath = this.saveCoverBuffer(data, mime)
    return this.updateSong(songId, { coverPath, coverUrl: null })
  }

  async importImageFile(filePath: string): Promise<{ buffer: Uint8Array; mime: string }> {
    const { readFile } = await import('node:fs/promises')
    const buf = await readFile(filePath)
    const ext = extname(filePath).slice(1).toLowerCase()
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg'
    return { buffer: new Uint8Array(buf), mime }
  }

  addExternalSong(track: ExternalTrack, platform: string, externalUrl?: string): Song {
    const existing = this.db.get<SongRow>('SELECT * FROM songs WHERE platform = ? AND external_id = ?', [platform, track.externalId])
    if (existing) return rowToSong(existing)
    const now = Date.now()
    this.db.run(
      `INSERT INTO songs (path, title, artist, album, album_artist, duration, cover_url, added_at, updated_at, source, platform, external_id, external_url, stream_only)
       VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?, 'platform', ?, ?, ?, ?)`,
      [track.title, track.artist || 'Unknown Artist', track.album || '', track.artist || 'Unknown Artist', track.duration || 0, track.artworkUrl || null, now, now, platform, track.externalId, externalUrl || track.externalUrl, track.streamOnly ? 1 : 0]
    )
    const song = this.db.get<SongRow>('SELECT * FROM songs WHERE platform = ? AND external_id = ?', [platform, track.externalId])
    this.onChanged()
    return rowToSong(song!)
  }

  // ---------------- Playlists ----------------

  listPlaylists(): Playlist[] {
    return this.db.all<PlaylistRow>('SELECT * FROM playlists WHERE deleted = 0 ORDER BY updated_at DESC').map(rowToPlaylist)
  }

  getPlaylist(id: number): PlaylistWithSongs | null {
    const row = this.db.get<PlaylistRow>('SELECT * FROM playlists WHERE id = ? AND deleted = 0', [id])
    if (!row) return null
    const songs = this.db
      .all<SongRow>(
        `SELECT s.* FROM playlist_songs ps JOIN songs s ON s.id = ps.song_id WHERE ps.playlist_id = ? ORDER BY ps.position ASC`,
        [id]
      )
      .map(rowToSong)
    return { ...rowToPlaylist(row), songs }
  }

  private syncIdFor(id: number): string {
    const row = this.db.get<{ sync_id: string | null }>('SELECT sync_id FROM playlists WHERE id = ?', [id])
    if (row?.sync_id) return row.sync_id
    const syncId = randomUUID()
    this.db.run('UPDATE playlists SET sync_id = ? WHERE id = ?', [syncId, id])
    return syncId
  }

  createPlaylist(name: string, songIds: number[] = [], opts: Partial<{ description: string; coverUrl: string | null; source: 'local' | 'platform'; platform: string | null; externalUrl: string | null }> = {}): PlaylistWithSongs {
    const now = Date.now()
    const id = this.db.transaction(() => {
      const { lastId } = this.db.run(
        'INSERT INTO playlists (name, description, cover_url, created_at, updated_at, source, platform, external_url) VALUES (?,?,?,?,?,?,?,?)',
        [name.trim() || 'New Playlist', opts.description || '', opts.coverUrl ?? null, now, now, opts.source || 'local', opts.platform ?? null, opts.externalUrl ?? null]
      )
      this.syncIdFor(lastId)
      this.setPlaylistSongs(lastId, songIds)
      return lastId
    })
    this.onChanged()
    return this.getPlaylist(id)!
  }

  renamePlaylist(id: number, name: string, description?: string): void {
    if (description === undefined) {
      this.db.run('UPDATE playlists SET name = ?, updated_at = ? WHERE id = ?', [name.trim() || 'Untitled Playlist', Date.now(), id])
    } else {
      this.db.run('UPDATE playlists SET name = ?, description = ?, updated_at = ? WHERE id = ?', [name.trim() || 'Untitled Playlist', description, Date.now(), id])
    }
    this.onChanged()
  }

  deletePlaylist(id: number): void {
    const now = Date.now()
    this.db.transaction(() => {
      this.db.run('UPDATE playlists SET deleted = 1, updated_at = ? WHERE id = ?', [now, id])
      this.db.run('DELETE FROM playlist_songs WHERE playlist_id = ?', [id])
    })
    this.onChanged()
  }

  duplicatePlaylist(id: number): PlaylistWithSongs | null {
    const src = this.getPlaylist(id)
    if (!src) return null
    return this.createPlaylist(`${src.name} (Copy)`, src.songs.map((s) => s.id), {
      description: src.description,
      coverUrl: src.coverUrl,
      source: src.source,
      platform: src.platform,
      externalUrl: src.externalUrl
    })
  }

  setPlaylistCover(id: number, coverPath: string): void {
    this.db.run('UPDATE playlists SET cover_path = ?, cover_url = NULL, updated_at = ? WHERE id = ?', [coverPath, Date.now(), id])
    this.onChanged()
  }

  private setPlaylistSongs(playlistId: number, songIds: number[]): void {
    this.db.run('DELETE FROM playlist_songs WHERE playlist_id = ?', [playlistId])
    const now = Date.now()
    const seen = new Set<number>()
    let pos = 0
    for (const songId of songIds) {
      if (seen.has(songId)) continue
      const songExists = this.db.get('SELECT 1 AS x FROM songs WHERE id = ?', [songId])
      if (!songExists) continue
      seen.add(songId)
      this.db.run('INSERT INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?,?,?,?)', [playlistId, songId, pos++, now])
    }
    this.db.run('UPDATE playlists SET updated_at = ? WHERE id = ?', [now, playlistId])
  }

  addSongsToPlaylist(id: number, songIds: number[]): void {
    this.db.transaction(() => {
      const maxRow = this.db.get<{ m: number | null }>('SELECT MAX(position) AS m FROM playlist_songs WHERE playlist_id = ?', [id])
      let pos = (maxRow?.m ?? -1) + 1
      const now = Date.now()
      for (const songId of songIds) {
        const exists = this.db.get('SELECT 1 AS x FROM playlist_songs WHERE playlist_id = ? AND song_id = ?', [id, songId])
        if (exists) continue
        const songExists = this.db.get('SELECT 1 AS x FROM songs WHERE id = ?', [songId])
        if (!songExists) continue
        this.db.run('INSERT INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?,?,?,?)', [id, songId, pos++, now])
      }
      this.db.run('UPDATE playlists SET updated_at = ? WHERE id = ?', [now, id])
    })
    this.onChanged()
  }

  removeSongFromPlaylist(id: number, songId: number): void {
    this.db.transaction(() => {
      this.db.run('DELETE FROM playlist_songs WHERE playlist_id = ? AND song_id = ?', [id, songId])
      this.db.run('UPDATE playlists SET updated_at = ? WHERE id = ?', [Date.now(), id])
    })
    this.onChanged()
  }

  reorderPlaylist(id: number, songIds: number[]): void {
    this.db.transaction(() => {
      this.db.run('DELETE FROM playlist_songs WHERE playlist_id = ?', [id])
      const now = Date.now()
      const seen = new Set<number>()
      songIds.forEach((songId, pos) => {
        if (seen.has(songId)) return
        const exists = this.db.get('SELECT 1 AS x FROM songs WHERE id = ?', [songId])
        if (!exists) return
        seen.add(songId)
        this.db.run('INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?,?,?,?)', [id, songId, pos, now])
      })
      this.db.run('UPDATE playlists SET updated_at = ? WHERE id = ?', [now, id])
    })
    this.onChanged()
  }

  // ---------------- Watchers ----------------

  watchFolders(folders: string[]): void {
    for (const [folder, watcher] of this.watchers) {
      if (!folders.includes(folder)) {
        watcher.close()
        this.watchers.delete(folder)
      }
    }
    for (const folder of folders) {
      if (this.watchers.has(folder) || !existsSync(folder)) continue
      try {
        const watcher = watch(folder, { recursive: true }, (_event, filename) => {
          if (!filename) return
          const name = String(filename)
          if (!isAudioFile(name)) return
          const full = resolve(folder, name)
          const existing = this.watchTimers.get(full)
          if (existing) clearTimeout(existing)
          this.watchTimers.set(
            full,
            setTimeout(async () => {
              this.watchTimers.delete(full)
              if (!existsSync(full)) return
              if (this.findSongByPath(full)) return
              await this.importFiles([full])
            }, 1500)
          )
        })
        watcher.on('error', (err) => console.warn('[library] watcher error', folder, err))
        this.watchers.set(folder, watcher)
      } catch (err) {
        console.warn('[library] could not watch folder', folder, err)
      }
    }
  }

  close(): void {
    this.scanAbort?.()
    this.scanAbort = null
    for (const w of this.watchers.values()) w.close()
    this.watchers.clear()
    for (const t of this.watchTimers.values()) clearTimeout(t)
    this.watchTimers.clear()
  }
}
