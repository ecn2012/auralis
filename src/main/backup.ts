// Backup, validation and restore manager.
// Uses only Node and local modules so it can be unit tested without Electron.
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { SCHEMA_VERSION, type Db } from './db'
import { saveSettings, type SettingStore } from './settings'
import type { AppSettings } from '../shared/types'
import { songSyncKey } from '../shared/sync'
import { isAudioFile } from '../shared/url-detect'
import {
  BACKUP_EXTENSION,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BACKUP_MAX_FILE_BYTES,
  backupMusicDir,
  canonicalJson,
  categoriesFor,
  countBackup,
  emptyRestoreCounts,
  validateBackupFile,
  type BackupCover,
  type BackupCreateOptions,
  type BackupCreateResult,
  type BackupDeleteResult,
  type BackupFile,
  type BackupHistoryEntry,
  type BackupInspection,
  type BackupManifest,
  type BackupMusicFile,
  type BackupPayload,
  type BackupPlaylist,
  type BackupPlaylistFolder,
  type BackupPlaylistTrack,
  type BackupSong,
  type BackupSummary,
  type RestoreCounts,
  type RestoreMode,
  type RestorePreview,
  type RestoreProgress,
  type RestoreResult
} from '../shared/backup'

export interface ProtectedRestoreRoots {
  windows?: string
  programFiles?: string
  programFilesX86?: string
  programData?: string
  appData?: string
  localAppData?: string
}

/**
 * True when a restored music file would be written into an operating-system location,
 * or the path is relative. Restores only ever write audio files, but a crafted backup
 * must not be able to place one in Startup or a system folder.
 */
export function isProtectedRestorePath(target: string, roots: ProtectedRestoreRoots = {}): boolean {
  if (typeof target !== 'string' || !target.trim() || !isAbsolute(target)) return true
  const env = process.env
  const windows = roots.windows ?? env.SystemRoot ?? env.windir ?? 'C:\\Windows'
  const programFiles = roots.programFiles ?? env.ProgramFiles ?? 'C:\\Program Files'
  const programFilesX86 = roots.programFilesX86 ?? env['ProgramFiles(x86)'] ?? ''
  const programData = roots.programData ?? env.ProgramData ?? 'C:\\ProgramData'
  const appData = roots.appData ?? env.APPDATA ?? ''
  const localAppData = roots.localAppData ?? env.LOCALAPPDATA ?? ''
  const blocked = [
    windows,
    programFiles,
    programFilesX86,
    programData,
    appData && join(appData, 'Microsoft', 'Windows'),
    localAppData && join(localAppData, 'Microsoft', 'Windows'),
    programData && join(programData, 'Microsoft', 'Windows'),
    appData && join(appData, 'Microsoft', 'Windows', 'Start Menu'),
    localAppData && join(localAppData, 'Microsoft', 'Windows', 'Start Menu')
  ]
    .filter((root): root is string => !!root && isAbsolute(root))
    .map((root) => normalizeForCompare(root))
  const normalized = normalizeForCompare(target)
  return blocked.some((root) => normalized === root || normalized.startsWith(root.endsWith('\\') || root.endsWith('/') ? root : root + sepFor(normalized)))
}

function sepFor(path: string): string {
  return path.includes('/') && !path.includes('\\') ? '/' : '\\'
}

function normalizeForCompare(path: string): string {
  let out = resolve(path).replace(/[\\/]+$/, '')
  if (process.platform === 'win32' || /^[a-zA-Z]:[\\/]/.test(out)) out = out.toLowerCase()
  return out
}

interface SongRow {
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

interface PlaylistRow {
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
  folder_id: number | null
  sort_order: number | null
}

interface FolderRow {
  id: number
  name: string
  position: number
  created_at: number
  updated_at: number
}

interface HistoryKeyRow {
  played_at: number
  duration_played: number
  sync_id: string | null
  path: string
  source: string
  platform: string | null
  external_id: string | null
}

interface PlanFinalSong {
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
  missing: number
}

interface PlanSong {
  backup: BackupSong
  existing: SongRow | null
  action: 'add' | 'update' | 'unchanged'
  final: PlanFinalSong
}

interface PlanFolder {
  backup: BackupPlaylistFolder
  action: 'create' | 'existing' | 'duplicate'
  existingId: number | null
  duplicateOfSourceId: number | null
}

interface PlanPlaylist {
  backup: BackupPlaylist
  existingId: number | null
  action: 'create' | 'merge' | 'unchanged'
  tracksToAdd: BackupPlaylistTrack[]
}

interface RestorePlan {
  mode: RestoreMode
  songs: PlanSong[]
  folders: PlanFolder[]
  playlists: PlanPlaylist[]
  newHistory: BackupHistoryEntry[]
  counts: RestoreCounts
  warnings: string[]
}

interface VerifiedBackup {
  ok: boolean
  error?: string
  warnings: string[]
  file?: BackupFile
  sidecarDir: string
  musicAvailable: number
  musicMissing: number
}

export interface BackupManagerOptions {
  now?: () => number
  onProgress?: (progress: RestoreProgress) => void
}

const META_KEYS: Array<keyof PlanFinalSong> = [
  'title', 'artist', 'album', 'album_artist', 'genre', 'year', 'track_no', 'disc_no', 'cover_path', 'cover_url', 'lyrics', 'lyrics_synced'
]
const ALL_UPDATE_KEYS: Array<keyof PlanFinalSong> = [
  ...META_KEYS, 'duration', 'bitrate', 'sample_rate', 'codec', 'format', 'size', 'added_at', 'updated_at', 'play_count', 'last_played_at', 'favorite', 'missing'
]
const SAFE_COVER_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

function hashFileSync(file: string): string {
  const hash = createHash('sha256')
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024)
    let read = 0
    while ((read = readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, read))
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

function isoStamp(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/\.\d+Z$/, '')
    .replace('T', '_')
    .replace(/:/g, '-')
}

function maxNullable(a: number | null, b: number | null): number | null {
  if (a === null) return b
  if (b === null) return a
  return Math.max(a, b)
}

export class BackupManager {
  constructor(
    private db: Db,
    private settings: SettingStore,
    private coversDir: string,
    private recoveryDir: string,
    private appVersion: string,
    private options: BackupManagerOptions = {}
  ) {}

  private now(): number {
    return this.options.now ? this.options.now() : Date.now()
  }

  private emitProgress(step: RestoreProgress['step'], label: string, percent: number): void {
    try {
      this.options.onProgress?.({ step, label, percent })
    } catch {}
  }

  private tick(): Promise<void> {
    return new Promise((resolveTick) => setImmediate(resolveTick))
  }

  // ---------------- Creating backups ----------------

  createBackup(options: BackupCreateOptions = {}): BackupCreateResult {
    const warnings: string[] = []
    try {
      const dir = this.settings.current.backupDir
      if (!dir) return { ok: false, error: 'Choose a backup folder first.', warnings }
      mkdirSync(dir, { recursive: true })
      const nowMs = this.now()
      const base = `Auralis-${this.appVersion}-backup-${isoStamp(nowMs)}`
      const filePath = this.uniqueFilePath(dir, base)
      const includeMusic = !!options.includeMusic
      const sidecar = backupMusicDir(filePath)
      const payload = this.buildPayload(includeMusic, sidecar, warnings)
      const envelope = this.buildEnvelope(payload, nowMs)
      this.writeEnvelope(filePath, envelope)
      const summary = this.summarize(filePath)
      if (!summary.valid) {
        // Never report a backup as created when its own verification fails.
        try {
          unlinkSync(filePath)
        } catch {}
        if (includeMusic) {
          try {
            rmSync(sidecar, { recursive: true, force: true })
          } catch {}
        }
        return { ok: false, error: `Could not create a valid backup: ${summary.error || 'the backup failed validation.'}`, warnings: [...warnings, ...summary.warnings] }
      }
      return { ok: true, path: filePath, summary, warnings }
    } catch (err) {
      return { ok: false, error: `Could not create the backup: ${(err as Error).message || 'unknown error'}`, warnings }
    }
  }

  private uniqueFilePath(dir: string, base: string): string {
    let candidate = join(dir, base + BACKUP_EXTENSION)
    let n = 2
    while (existsSync(candidate)) candidate = join(dir, `${base}-${n++}${BACKUP_EXTENSION}`)
    return candidate
  }

  private buildEnvelope(payload: BackupPayload, nowMs: number): BackupFile {
    const canonical = canonicalJson(payload)
    const includesMusicFiles = (payload.musicFiles?.length ?? 0) > 0
    const counts = countBackup(payload)
    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      appVersion: this.appVersion,
      schemaVersion: SCHEMA_VERSION,
      createdAt: new Date(nowMs).toISOString(),
      categories: categoriesFor(includesMusicFiles),
      counts,
      includesMusicFiles,
      integrity: {
        algorithm: 'sha256',
        payloadSha256: sha256(canonical),
        payloadBytes: Buffer.byteLength(canonical, 'utf8')
      }
    }
    return { manifest, payload }
  }

  private writeEnvelope(filePath: string, envelope: BackupFile): void {
    const text = JSON.stringify(envelope, null, 2)
    const tmp = `${filePath}.tmp`
    try {
      writeFileSync(tmp, text, 'utf8')
      renameSync(tmp, filePath)
    } catch {
      try {
        unlinkSync(tmp)
      } catch {}
      // Windows can briefly lock the destination; fall back to a direct write.
      writeFileSync(filePath, text, 'utf8')
    }
  }

  private coverRef(coverPath: string | null, covers: Map<string, BackupCover>): string | null {
    if (!coverPath) return null
    const inCoversDir = resolve(dirname(coverPath)) === resolve(this.coversDir)
    if (!inCoversDir) return null
    const name = basename(coverPath)
    if (!SAFE_COVER_NAME.test(name) || name.includes('..')) return null
    if (!covers.has(name)) {
      try {
        if (!existsSync(coverPath)) return null
        const data = readFileSync(coverPath)
        covers.set(name, { file: name, data: data.toString('base64'), sha256: sha256(data), bytes: data.length })
      } catch {
        return null
      }
    }
    return name
  }

  private buildPayload(includeMusic: boolean, sidecarDir: string, warnings: string[]): BackupPayload {
    const covers = new Map<string, BackupCover>()
    const songRows = this.db.all<SongRow>('SELECT * FROM songs ORDER BY id ASC')
    const songKeyById = new Map<number, string>()
    const songs: BackupSong[] = songRows.map((row) => {
      const key = songSyncKey({ path: row.path, source: row.source, platform: row.platform, externalId: row.external_id })
      songKeyById.set(row.id, key)
      const source: 'local' | 'platform' = row.source === 'platform' ? 'platform' : 'local'
      return {
        sourceId: row.id,
        key,
        path: row.path,
        title: row.title,
        artist: row.artist,
        album: row.album,
        albumArtist: row.album_artist,
        genre: row.genre,
        year: row.year,
        trackNo: row.track_no,
        discNo: row.disc_no,
        duration: row.duration,
        bitrate: row.bitrate,
        sampleRate: row.sample_rate,
        codec: row.codec,
        format: row.format,
        size: row.size,
        coverPath: row.cover_path,
        coverFile: this.coverRef(row.cover_path, covers),
        coverUrl: row.cover_url,
        lyrics: row.lyrics,
        lyricsSynced: !!row.lyrics_synced,
        addedAt: row.added_at,
        updatedAt: row.updated_at,
        playCount: row.play_count,
        lastPlayedAt: row.last_played_at,
        favorite: !!row.favorite,
        source,
        platform: row.platform,
        externalId: row.external_id,
        externalUrl: row.external_url,
        streamOnly: !!row.stream_only,
        missing: !!row.missing
      }
    })

    const folderRows = this.db.all<FolderRow>('SELECT * FROM playlist_folders ORDER BY position ASC, id ASC')
    const folderIds = new Set(folderRows.map((f) => f.id))
    const playlistFolders: BackupPlaylistFolder[] = folderRows.map((f) => ({
      id: f.id,
      name: f.name,
      position: f.position,
      createdAt: f.created_at,
      updatedAt: f.updated_at
    }))

    const playlistRows = this.db.all<PlaylistRow>('SELECT * FROM playlists WHERE deleted = 0 ORDER BY sort_order ASC, id ASC')
    const playlists: BackupPlaylist[] = playlistRows.map((row) => {
      const trackRows = this.db.all<{ song_id: number; added_at: number }>(
        'SELECT song_id, added_at FROM playlist_songs WHERE playlist_id = ? ORDER BY position ASC, rowid ASC',
        [row.id]
      )
      const tracks: BackupPlaylistTrack[] = []
      for (const t of trackRows) {
        const key = songKeyById.get(t.song_id)
        if (key) tracks.push({ songKey: key, addedAt: t.added_at })
      }
      const source: 'local' | 'platform' = row.source === 'platform' ? 'platform' : 'local'
      const folderId = row.folder_id !== null && row.folder_id !== undefined && folderIds.has(row.folder_id) ? row.folder_id : null
      return {
        sourceId: row.id,
        syncId: row.sync_id || randomUUID(),
        name: row.name,
        description: row.description || '',
        coverPath: row.cover_path,
        coverFile: this.coverRef(row.cover_path, covers),
        coverUrl: row.cover_url,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        source,
        platform: row.platform,
        externalUrl: row.external_url,
        folderId,
        sortOrder: row.sort_order ?? 0,
        tracks
      }
    })

    const historyKeyRows = this.db.all<HistoryKeyRow>(
      `SELECT h.played_at, h.duration_played, h.sync_id, s.path, s.source, s.platform, s.external_id
       FROM history h JOIN songs s ON s.id = h.song_id ORDER BY h.played_at ASC, h.id ASC`
    )
    const history: BackupHistoryEntry[] = historyKeyRows.map((h) => ({
      songKey: songSyncKey({ path: h.path, source: h.source, platform: h.platform, externalId: h.external_id }),
      playedAt: h.played_at,
      durationPlayed: h.duration_played,
      syncId: h.sync_id || null
    }))

    let settingsSnapshot: Record<string, unknown>
    try {
      settingsSnapshot = JSON.parse(JSON.stringify(this.settings.current)) as Record<string, unknown>
    } catch {
      settingsSnapshot = {}
    }

    const payload: BackupPayload = {
      songs,
      playlists,
      playlistFolders,
      history,
      settings: settingsSnapshot,
      smartPlaylists: [],
      covers: [...covers.values()].sort((a, b) => a.file.localeCompare(b.file))
    }

    if (includeMusic) {
      const musicFiles: BackupMusicFile[] = []
      let index = 0
      for (const song of songs) {
        if (song.source !== 'local' || !song.path) continue
        if (!existsSync(song.path)) {
          warnings.push(`Music file not found, skipped: ${basename(song.path)}`)
          continue
        }
        try {
          const extRaw = extname(song.path).toLowerCase().replace(/[^.a-z0-9]/g, '')
          const ext = extRaw.length > 1 ? extRaw.slice(0, 12) : '.bin'
          index++
          const fileName = `track-${String(index).padStart(4, '0')}${ext}`
          mkdirSync(sidecarDir, { recursive: true })
          const target = join(sidecarDir, fileName)
          copyFileSync(song.path, target)
          const stat = statSync(target)
          musicFiles.push({
            songKey: song.key,
            file: fileName,
            originalPath: song.path,
            size: stat.size,
            sha256: hashFileSync(target)
          })
        } catch (err) {
          warnings.push(`Could not copy music file ${basename(song.path)}: ${(err as Error).message || 'copy failed'}`)
        }
      }
      if (musicFiles.length) {
        payload.musicFiles = musicFiles
      } else {
        try {
          rmSync(sidecarDir, { recursive: true, force: true })
        } catch {}
      }
    }

    return payload
  }

  // ---------------- Verifying and listing backups ----------------

  private verifyFile(file: string): VerifiedBackup {
    const sidecarDir = typeof file === 'string' ? backupMusicDir(file) : ''
    const fail = (error: string): VerifiedBackup => ({ ok: false, error, warnings: [], sidecarDir, musicAvailable: 0, musicMissing: 0 })
    if (typeof file !== 'string' || !file.toLowerCase().endsWith(BACKUP_EXTENSION)) {
      return fail('Only Auralis backup files (.auralis-backup) can be opened.')
    }
    const target = resolve(file)
    if (!existsSync(target)) return fail('The backup file was not found.')
    let size = 0
    try {
      const stat = statSync(target)
      if (!stat.isFile()) return fail('The backup path is not a file.')
      size = stat.size
    } catch (err) {
      return fail(`Could not read the backup file: ${(err as Error).message || 'unknown error'}`)
    }
    if (size > BACKUP_MAX_FILE_BYTES) return fail('This backup file is too large to open safely.')
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(target, 'utf8'))
    } catch {
      return fail('The backup file is damaged or incomplete: it is not valid JSON.')
    }
    const validation = validateBackupFile(parsed, { maxSchemaVersion: SCHEMA_VERSION })
    if (!validation.ok) {
      return { ok: false, error: validation.error, warnings: [], sidecarDir, musicAvailable: 0, musicMissing: 0 }
    }
    const backup = validation.file
    const canonical = canonicalJson(backup.payload)
    const expectedHash = backup.manifest.integrity.payloadSha256.toLowerCase()
    const expectedBytes = backup.manifest.integrity.payloadBytes
    if (sha256(canonical) !== expectedHash || Buffer.byteLength(canonical, 'utf8') !== expectedBytes) {
      return fail('The backup failed its integrity check. The file is damaged or was changed.')
    }
    for (const cover of backup.payload.covers) {
      const data = Buffer.from(cover.data, 'base64')
      if (data.length !== cover.bytes || sha256(data) !== cover.sha256.toLowerCase()) {
        return fail(`The backup failed its integrity check: artwork file ${cover.file} is damaged.`)
      }
    }
    const warnings: string[] = []
    let musicAvailable = 0
    let musicMissing = 0
    let musicDamaged = 0
    const musicFiles = backup.payload.musicFiles ?? []
    for (const mf of musicFiles) {
      const sidecarFile = join(sidecarDir, mf.file)
      try {
        if (!existsSync(sidecarFile)) {
          musicMissing++
          continue
        }
        // Verify the checksum up front so the list, preview and restore agree.
        if (statSync(sidecarFile).size === mf.size && hashFileSync(sidecarFile) === mf.sha256.toLowerCase()) {
          musicAvailable++
        } else {
          musicMissing++
          musicDamaged++
        }
      } catch {
        musicMissing++
      }
    }
    if (musicDamaged > 0) {
      warnings.push(
        musicDamaged === musicFiles.length
          ? 'The music files for this backup did not match their checksums and will not be restored. Only library data will be restored.'
          : `${musicDamaged} of ${musicFiles.length} music files in this backup did not match their checksums and will not be restored.`
      )
    }
    const musicAbsent = musicMissing - musicDamaged
    if (musicAbsent > 0) {
      warnings.push(
        musicAbsent === musicFiles.length
          ? 'The music files for this backup are not in its music folder. Only library data will be restored.'
          : `${musicAbsent} of ${musicFiles.length} music files in this backup are missing from its music folder. Only the present files and library data will be restored.`
      )
    }
    return { ok: true, warnings, file: backup, sidecarDir, musicAvailable, musicMissing }
  }

  private summarize(file: string): BackupSummary {
    let sizeBytes = 0
    try {
      sizeBytes = statSync(file).size
    } catch {}
    const verified = this.verifyFile(file)
    let createdAt: number | null = null
    if (verified.file) {
      const parsed = Date.parse(verified.file.manifest.createdAt)
      createdAt = Number.isFinite(parsed) ? parsed : null
    }
    return {
      path: resolve(file),
      fileName: basename(file),
      sizeBytes,
      valid: verified.ok,
      error: verified.ok ? null : verified.error || 'Invalid backup.',
      warnings: verified.warnings,
      manifest: verified.file?.manifest ?? null,
      createdAt,
      appVersion: verified.file?.manifest.appVersion ?? null,
      includesMusicFiles: verified.file?.manifest.includesMusicFiles ?? false,
      musicFilesAvailable: verified.musicAvailable,
      musicFilesMissing: verified.musicMissing
    }
  }

  listBackups(): BackupSummary[] {
    const dir = this.settings.current.backupDir
    if (!dir || !existsSync(dir)) return []
    let names: string[] = []
    try {
      names = readdirSync(dir)
    } catch {
      return []
    }
    const files = names
      .filter((n) => n.toLowerCase().endsWith(BACKUP_EXTENSION))
      .map((n) => join(dir, n))
      .filter((p) => {
        try {
          return statSync(p).isFile()
        } catch {
          return false
        }
      })
    const out = files.map((p) => this.summarize(p))
    out.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.fileName.localeCompare(b.fileName))
    return out
  }

  inspectBackup(file: string): BackupInspection {
    const verified = this.verifyFile(file)
    return {
      ok: verified.ok,
      error: verified.error,
      warnings: verified.warnings,
      manifest: verified.file?.manifest ?? null,
      musicFilesAvailable: verified.musicAvailable,
      musicFilesMissing: verified.musicMissing
    }
  }

  deleteBackup(file: string): BackupDeleteResult {
    if (typeof file !== 'string' || !file.toLowerCase().endsWith(BACKUP_EXTENSION)) {
      return { ok: false, error: 'That file is not an Auralis backup.' }
    }
    const dir = this.settings.current.backupDir
    if (!dir) return { ok: false, error: 'Choose a backup folder first.' }
    const target = resolve(file)
    if (dirname(target).toLowerCase() !== resolve(dir).toLowerCase()) {
      return { ok: false, error: 'Only backups inside the backup folder can be deleted.' }
    }
    if (!existsSync(target)) return { ok: false, error: 'The backup file was not found.' }
    try {
      unlinkSync(target)
      const sidecar = backupMusicDir(target)
      if (existsSync(sidecar)) rmSync(sidecar, { recursive: true, force: true })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: `Could not delete the backup: ${(err as Error).message || 'unknown error'}` }
    }
  }

  // ---------------- Planning a restore ----------------

  private musicSidecarReady(sidecarDir: string, mf: BackupMusicFile): boolean {
    try {
      const file = join(sidecarDir, mf.file)
      return existsSync(file) && statSync(file).size === mf.size && hashFileSync(file) === mf.sha256.toLowerCase()
    } catch {
      return false
    }
  }

  private resolveCover(coverFile: string | null, fallbackPath: string | null): string | null {
    if (coverFile) return join(this.coversDir, coverFile)
    if (fallbackPath && existsSync(fallbackPath)) return fallbackPath
    return null
  }

  private buildPlan(payload: BackupPayload, mode: RestoreMode, sidecarDir: string, assumeMusic: boolean): RestorePlan {
    const counts = emptyRestoreCounts()
    counts.settingsReplaced = mode === 'replace'
    const warnings: string[] = []

    const existingSongs = this.db.all<SongRow>('SELECT * FROM songs')
    const existingByKey = new Map<string, SongRow>()
    for (const row of existingSongs) {
      const key = songSyncKey({ path: row.path, source: row.source, platform: row.platform, externalId: row.external_id })
      if (!existingByKey.has(key)) existingByKey.set(key, row)
    }
    const musicPresentByKey = new Set<string>()
    for (const mf of payload.musicFiles ?? []) {
      if (this.musicSidecarReady(sidecarDir, mf)) musicPresentByKey.add(mf.songKey)
    }
    const missingFor = (song: BackupSong): number => {
      if (song.source !== 'local') return 0
      if (!song.path) return 1
      if (existsSync(song.path)) return 0
      if (assumeMusic && musicPresentByKey.has(song.key)) return 0
      return 1
    }

    const planSongs: PlanSong[] = []
    for (const b of payload.songs) {
      const existing = existingByKey.get(b.key) ?? null
      const backupCover = this.resolveCover(b.coverFile, b.coverPath)
      const missing = missingFor(b)
      let final: PlanFinalSong
      if (mode === 'replace' || !existing) {
        final = {
          title: b.title,
          artist: b.artist,
          album: b.album,
          album_artist: b.albumArtist,
          genre: b.genre,
          year: b.year,
          track_no: b.trackNo,
          disc_no: b.discNo,
          duration: b.duration,
          bitrate: b.bitrate,
          sample_rate: b.sampleRate,
          codec: b.codec,
          format: b.format,
          size: b.size,
          cover_path: backupCover,
          cover_url: b.coverUrl,
          lyrics: b.lyrics,
          lyrics_synced: b.lyricsSynced ? 1 : 0,
          added_at: b.addedAt,
          updated_at: b.updatedAt,
          play_count: b.playCount,
          last_played_at: b.lastPlayedAt,
          favorite: b.favorite ? 1 : 0,
          missing
        }
      } else {
        // Merge: newer metadata wins, favourites and play counts are combined, and missing
        // lyrics or artwork are filled in without ever removing current data.
        const takeNewer = b.updatedAt > existing.updated_at
        const useBackupLyrics = !!b.lyrics?.trim() && (takeNewer || !existing.lyrics?.trim())
        const useBackupCover = !!backupCover && (takeNewer || !existing.cover_path)
        final = {
          title: existing.title,
          artist: existing.artist,
          album: existing.album,
          album_artist: existing.album_artist,
          genre: existing.genre,
          year: existing.year,
          track_no: existing.track_no,
          disc_no: existing.disc_no,
          duration: existing.duration,
          bitrate: existing.bitrate,
          sample_rate: existing.sample_rate,
          codec: existing.codec,
          format: existing.format,
          size: existing.size,
          cover_path: useBackupCover ? backupCover : existing.cover_path,
          cover_url: useBackupCover ? b.coverUrl : existing.cover_url,
          lyrics: useBackupLyrics ? b.lyrics : existing.lyrics,
          lyrics_synced: useBackupLyrics ? (b.lyricsSynced ? 1 : 0) : existing.lyrics_synced,
          added_at: existing.added_at,
          updated_at: Math.max(existing.updated_at, b.updatedAt),
          play_count: Math.max(existing.play_count, b.playCount),
          last_played_at: maxNullable(existing.last_played_at, b.lastPlayedAt),
          favorite: existing.favorite || b.favorite ? 1 : 0,
          missing
        }
        if (takeNewer) {
          final.title = b.title
          final.artist = b.artist
          final.album = b.album
          final.album_artist = b.albumArtist
          final.genre = b.genre
          final.year = b.year
          final.track_no = b.trackNo
          final.disc_no = b.discNo
          final.duration = b.duration
          final.bitrate = b.bitrate
          final.sample_rate = b.sampleRate
          final.codec = b.codec
          final.format = b.format
          final.size = b.size
        }
      }
      let action: PlanSong['action']
      if (!existing) action = 'add'
      else if (ALL_UPDATE_KEYS.some((k) => final[k] !== existing[k])) action = 'update'
      else action = 'unchanged'
      planSongs.push({ backup: b, existing, action, final })
      if (action === 'add') counts.songsAdded++
      else if (action === 'update') counts.songsUpdated++
      else counts.songsUnchanged++
      if (action === 'update' && existing && META_KEYS.some((k) => final[k] !== existing[k])) counts.metadataUpdated++
      if (final.lyrics && final.lyrics.trim() && (existing?.lyrics ?? '') !== final.lyrics) counts.lyricsAdded++
      if (final.favorite === 1 && !existing?.favorite) counts.favouritesAdded++
      if (existing?.favorite && final.favorite === 0) counts.favouritesRemoved++
      if (final.missing) counts.missingFiles++
    }

    // Folders
    const existingFolders = this.db.all<FolderRow>('SELECT * FROM playlist_folders ORDER BY position ASC, id ASC')
    const planFolders: PlanFolder[] = []
    if (mode === 'replace') {
      for (const f of payload.playlistFolders) {
        planFolders.push({ backup: f, action: 'create', existingId: null, duplicateOfSourceId: null })
        counts.foldersAdded++
      }
      counts.foldersRemoved = existingFolders.length
    } else {
      const byName = new Map<string, number>()
      for (const f of existingFolders) {
        const key = f.name.trim().toLowerCase()
        if (!byName.has(key)) byName.set(key, f.id)
      }
      const planned = new Map<string, number>()
      for (const f of payload.playlistFolders) {
        const key = f.name.trim().toLowerCase()
        if (byName.has(key)) {
          planFolders.push({ backup: f, action: 'existing', existingId: byName.get(key)!, duplicateOfSourceId: null })
        } else if (planned.has(key)) {
          planFolders.push({ backup: f, action: 'duplicate', existingId: null, duplicateOfSourceId: planned.get(key)! })
        } else {
          planFolders.push({ backup: f, action: 'create', existingId: null, duplicateOfSourceId: null })
          planned.set(key, f.id)
          counts.foldersAdded++
        }
      }
    }

    // Playlists
    const existingPlaylists = this.db.all<PlaylistRow>('SELECT * FROM playlists WHERE deleted = 0 ORDER BY sort_order ASC, id ASC')
    const planPlaylists: PlanPlaylist[] = []
    if (mode === 'replace') {
      for (const p of payload.playlists) {
        planPlaylists.push({ backup: p, existingId: null, action: 'create', tracksToAdd: p.tracks })
        counts.playlistsAdded++
        counts.playlistTracksAdded += p.tracks.length
      }
      counts.playlistsRemoved = existingPlaylists.length
    } else {
      const bySyncId = new Map<string, PlaylistRow>()
      const byName = new Map<string, PlaylistRow>()
      for (const row of existingPlaylists) {
        if (row.sync_id) bySyncId.set(row.sync_id, row)
        const nameKey = row.name.trim().toLowerCase()
        if (!byName.has(nameKey)) byName.set(nameKey, row)
      }
      const used = new Set<number>()
      for (const p of payload.playlists) {
        let match = bySyncId.get(p.syncId) || byName.get(p.name.trim().toLowerCase()) || null
        if (match && used.has(match.id)) match = null
        if (match) {
          used.add(match.id)
          const rows = this.db.all<{ song_id: number }>('SELECT ps.song_id FROM playlist_songs ps JOIN songs s ON s.id = ps.song_id WHERE ps.playlist_id = ?', [match.id])
          const songById = new Map(existingSongs.map((s) => [s.id, s]))
          const existingKeys = new Set<string>()
          for (const r of rows) {
            const s = songById.get(r.song_id)
            if (s) existingKeys.add(songSyncKey({ path: s.path, source: s.source, platform: s.platform, externalId: s.external_id }))
          }
          const tracksToAdd = p.tracks.filter((t) => !existingKeys.has(t.songKey))
          if (tracksToAdd.length) {
            planPlaylists.push({ backup: p, existingId: match.id, action: 'merge', tracksToAdd })
            counts.playlistsUpdated++
            counts.playlistTracksAdded += tracksToAdd.length
          } else {
            planPlaylists.push({ backup: p, existingId: match.id, action: 'unchanged', tracksToAdd: [] })
          }
        } else {
          planPlaylists.push({ backup: p, existingId: null, action: 'create', tracksToAdd: p.tracks })
          counts.playlistsAdded++
          counts.playlistTracksAdded += p.tracks.length
        }
      }
    }

    // History
    const existingHistory = this.db.all<HistoryKeyRow>(
      `SELECT h.played_at, h.duration_played, h.sync_id, s.path, s.source, s.platform, s.external_id
       FROM history h JOIN songs s ON s.id = h.song_id`
    )
    const newHistory: BackupHistoryEntry[] = []
    if (mode === 'replace') {
      newHistory.push(...payload.history)
      counts.historyReplaced = existingHistory.length
      counts.historyAdded = payload.history.length
    } else {
      const syncIds = new Set<string>()
      const composites = new Set<string>()
      for (const h of existingHistory) {
        if (h.sync_id) syncIds.add(h.sync_id)
        composites.add(`${songSyncKey({ path: h.path, source: h.source, platform: h.platform, externalId: h.external_id })}|${h.played_at}|${h.duration_played}`)
      }
      for (const h of payload.history) {
        if (h.syncId && syncIds.has(h.syncId)) continue
        const comp = `${h.songKey}|${h.playedAt}|${h.durationPlayed}`
        if (composites.has(comp)) continue
        newHistory.push(h)
        if (h.syncId) syncIds.add(h.syncId)
        composites.add(comp)
      }
      counts.historyAdded = newHistory.length
    }

    counts.coversRestored = payload.covers.filter((c) => !existsSync(join(this.coversDir, c.file))).length
    if (assumeMusic) {
      counts.musicFilesRestored = (payload.musicFiles ?? []).filter((mf) => musicPresentByKey.has(mf.songKey) && !existsSync(mf.originalPath)).length
    }
    if (counts.missingFiles > 0) {
      const n = counts.missingFiles
      warnings.push(
        `${n} track${n === 1 ? '' : 's'} from this backup ${n === 1 ? 'is' : 'are'} not on this PC. ${n === 1 ? 'Its library entry is' : 'Their library entries are'} kept and marked as missing.`
      )
    }

    return { mode, songs: planSongs, folders: planFolders, playlists: planPlaylists, newHistory, counts, warnings }
  }

  // ---------------- Preview ----------------

  previewRestore(file: string, mode: RestoreMode): RestorePreview {
    const empty = emptyRestoreCounts()
    if (mode !== 'merge' && mode !== 'replace') {
      return { ok: false, error: 'Unknown restore mode.', mode: 'merge', manifest: null, counts: empty, warnings: [] }
    }
    const verified = this.verifyFile(file)
    if (!verified.ok || !verified.file) {
      return { ok: false, error: verified.error || 'Invalid backup.', mode, manifest: null, counts: empty, warnings: verified.warnings }
    }
    const plan = this.buildPlan(verified.file.payload, mode, verified.sidecarDir, true)
    return {
      ok: true,
      mode,
      manifest: verified.file.manifest,
      counts: plan.counts,
      warnings: [...new Set([...verified.warnings, ...plan.warnings])]
    }
  }

  // ---------------- Restoring ----------------

  private createRecoveryBackup(): string {
    mkdirSync(this.recoveryDir, { recursive: true })
    const nowMs = this.now()
    let file = join(this.recoveryDir, `recovery-${isoStamp(nowMs)}${BACKUP_EXTENSION}`)
    let n = 2
    while (existsSync(file)) file = join(this.recoveryDir, `recovery-${isoStamp(nowMs)}-${n++}${BACKUP_EXTENSION}`)
    const warnings: string[] = []
    const payload = this.buildPayload(false, '', warnings)
    const envelope = this.buildEnvelope(payload, nowMs)
    this.writeEnvelope(file, envelope)
    return file
  }

  async restoreBackup(file: string, mode: RestoreMode): Promise<RestoreResult> {
    const empty = emptyRestoreCounts()
    const warnings: string[] = []
    if (mode !== 'merge' && mode !== 'replace') {
      return { ok: false, error: 'Unknown restore mode.', mode: 'merge', backupPath: file, recoveryPath: null, rolledBack: false, counts: empty, warnings }
    }
    if (typeof file !== 'string' || !file.toLowerCase().endsWith(BACKUP_EXTENSION)) {
      return { ok: false, error: 'Only Auralis backup files (.auralis-backup) can be restored.', mode, recoveryPath: null, rolledBack: false, counts: empty, warnings }
    }
    this.emitProgress('validate', 'Checking the backup…', 8)
    await this.tick()
    const verified = this.verifyFile(file)
    if (!verified.ok || !verified.file) {
      this.emitProgress('error', 'The backup could not be used', 0)
      return {
        ok: false,
        error: verified.error || 'Invalid backup.',
        mode,
        backupPath: file,
        recoveryPath: null,
        rolledBack: false,
        counts: empty,
        warnings: verified.warnings
      }
    }
    warnings.push(...verified.warnings)
    const payload = verified.file.payload
    const sidecarDir = verified.sidecarDir

    this.emitProgress('recovery', 'Creating a recovery backup of your current data…', 24)
    await this.tick()
    let recoveryPath: string | null = null
    let recoveryCandidate: string | null = null
    try {
      recoveryCandidate = this.createRecoveryBackup()
      const check = this.verifyFile(recoveryCandidate)
      if (!check.ok) throw new Error(check.error || 'The recovery backup could not be verified.')
      recoveryPath = recoveryCandidate
    } catch (err) {
      // A recovery file that failed verification is not offered as a safe recovery path.
      if (recoveryCandidate && !recoveryPath) {
        try {
          unlinkSync(recoveryCandidate)
        } catch {}
      }
      this.emitProgress('error', 'Recovery backup failed', 0)
      return {
        ok: false,
        error: `Restore stopped before any changes: the recovery backup could not be created or verified (${(err as Error).message || 'unknown error'}). Your data is unchanged.`,
        mode,
        backupPath: file,
        recoveryPath: null,
        rolledBack: false,
        counts: empty,
        warnings
      }
    }

    this.emitProgress('prepare', 'Preparing artwork and files…', 42)
    await this.tick()
    // Files created before the database transaction are removed again if the restore fails.
    const createdFiles: string[] = []
    const removeCreatedFiles = (): void => {
      for (const created of createdFiles) {
        try {
          unlinkSync(created)
        } catch {}
      }
    }
    let coversWritten = 0
    try {
      mkdirSync(this.coversDir, { recursive: true })
      for (const cover of payload.covers) {
        const target = join(this.coversDir, cover.file)
        if (existsSync(target)) continue
        writeFileSync(target, Buffer.from(cover.data, 'base64'))
        createdFiles.push(target)
        coversWritten++
      }
    } catch (err) {
      removeCreatedFiles()
      this.emitProgress('error', 'Artwork could not be prepared', 0)
      return {
        ok: false,
        error: `Restore stopped before any changes: artwork files could not be prepared (${(err as Error).message || 'unknown error'}). Your data is unchanged.`,
        mode,
        backupPath: file,
        recoveryPath,
        rolledBack: false,
        counts: empty,
        warnings
      }
    }

    let musicRestored = 0
    const backupSongs = new Map(payload.songs.map((song) => [song.key, song]))
    for (const mf of payload.musicFiles ?? []) {
      // Validation already binds originalPath to the song's own path; read it from the song again.
      const song = backupSongs.get(mf.songKey)
      const targetPath = song && song.source === 'local' && mf.originalPath === song.path ? song.path : ''
      if (!targetPath || !isAudioFile(targetPath)) continue
      if (isProtectedRestorePath(targetPath)) {
        warnings.push(`A music file in this backup targets a protected system location and was not restored: ${basename(targetPath)}`)
        continue
      }
      const source = join(sidecarDir, mf.file)
      if (!existsSync(source) || existsSync(targetPath)) continue
      try {
        const stat = statSync(source)
        if (stat.size !== mf.size || hashFileSync(source) !== mf.sha256.toLowerCase()) {
          warnings.push(`A music file in this backup did not match its checksum and was not restored: ${basename(targetPath)}`)
          continue
        }
        mkdirSync(dirname(targetPath), { recursive: true })
        copyFileSync(source, targetPath)
        createdFiles.push(targetPath)
        musicRestored++
      } catch (err) {
        warnings.push(`Could not restore music file ${basename(targetPath)}: ${(err as Error).message || 'copy failed'}`)
      }
    }

    this.emitProgress('database', 'Restoring library data…', 64)
    await this.tick()
    const plan = this.buildPlan(payload, mode, sidecarDir, false)
    plan.counts.coversRestored = coversWritten
    plan.counts.musicFilesRestored = musicRestored
    let nextSettings: AppSettings | null = null
    try {
      nextSettings = this.db.transaction(() => this.applyPlan(payload, mode, plan))
    } catch (err) {
      removeCreatedFiles()
      this.emitProgress('error', 'Restore failed', 0)
      const message = (err as Error).message || 'unknown error'
      return {
        ok: false,
        error: `The restore failed and was rolled back: ${message}. No new files were kept.`,
        mode,
        backupPath: file,
        recoveryPath,
        rolledBack: true,
        counts: empty,
        warnings
      }
    }
    if (nextSettings) this.settings.adopt(nextSettings)
    this.emitProgress('done', 'Restore complete', 100)
    return {
      ok: true,
      mode,
      backupPath: resolve(file),
      recoveryPath,
      rolledBack: false,
      counts: plan.counts,
      warnings: [...new Set([...warnings, ...plan.warnings])]
    }
  }

  private applyPlan(payload: BackupPayload, mode: RestoreMode, plan: RestorePlan): AppSettings | null {
    const db = this.db
    const now = this.now()
    if (mode === 'replace') {
      // Keep removed playlists as tombstones so cloud sync removes them on other devices too.
      db.run('DELETE FROM playlist_songs')
      db.run('UPDATE playlists SET deleted = 1, updated_at = MAX(updated_at, ?) WHERE deleted = 0', [now])
      db.run('DELETE FROM playlist_folders')
      db.run('DELETE FROM history')
      db.run('UPDATE songs SET play_count = 0, last_played_at = NULL')
    }

    const songIdByKey = new Map<string, number>()
    const songIdBySource = new Map<number, number>()
    let skipped = 0

    for (const item of plan.songs) {
      const b = item.backup
      const f = item.final
      if (item.action === 'add') {
        const res = db.run(
          `INSERT INTO songs (path, title, artist, album, album_artist, genre, year, track_no, disc_no, duration, bitrate, sample_rate,
           codec, format, size, cover_path, cover_url, lyrics, lyrics_synced, added_at, updated_at, play_count, last_played_at, favorite,
           source, platform, external_id, external_url, stream_only, missing)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            b.path, f.title, f.artist, f.album, f.album_artist, f.genre, f.year, f.track_no, f.disc_no, f.duration, f.bitrate, f.sample_rate,
            f.codec, f.format, f.size, f.cover_path, f.cover_url, f.lyrics, f.lyrics_synced, f.added_at, f.updated_at, f.play_count,
            f.last_played_at, f.favorite, b.source, b.platform, b.externalId, b.externalUrl, b.streamOnly ? 1 : 0, f.missing
          ]
        )
        songIdByKey.set(b.key, res.lastId)
        songIdBySource.set(b.sourceId, res.lastId)
      } else if (item.action === 'update' && item.existing) {
        db.run(
          `UPDATE songs SET title=?, artist=?, album=?, album_artist=?, genre=?, year=?, track_no=?, disc_no=?, duration=?, bitrate=?,
           sample_rate=?, codec=?, format=?, size=?, cover_path=?, cover_url=?, lyrics=?, lyrics_synced=?, added_at=?, updated_at=?,
           play_count=?, last_played_at=?, favorite=?, missing=? WHERE id=?`,
          [
            f.title, f.artist, f.album, f.album_artist, f.genre, f.year, f.track_no, f.disc_no, f.duration, f.bitrate, f.sample_rate,
            f.codec, f.format, f.size, f.cover_path, f.cover_url, f.lyrics, f.lyrics_synced, f.added_at, f.updated_at, f.play_count,
            f.last_played_at, f.favorite, f.missing, item.existing.id
          ]
        )
        songIdByKey.set(b.key, item.existing.id)
        songIdBySource.set(b.sourceId, item.existing.id)
      } else if (item.existing) {
        songIdByKey.set(b.key, item.existing.id)
        songIdBySource.set(b.sourceId, item.existing.id)
      }
    }

    // Folders
    const folderIdBySource = new Map<number, number>()
    let nextFolderPosition = (db.get<{ m: number | null }>('SELECT MAX(position) AS m FROM playlist_folders')?.m ?? -1) + 1
    for (const item of plan.folders) {
      const f = item.backup
      if (item.action === 'create') {
        const position = mode === 'replace' ? f.position : nextFolderPosition++
        const res = db.run('INSERT INTO playlist_folders (name, position, created_at, updated_at) VALUES (?,?,?,?)', [
          f.name,
          position,
          f.createdAt,
          f.updatedAt
        ])
        folderIdBySource.set(f.id, res.lastId)
      } else if (item.action === 'existing' && item.existingId) {
        folderIdBySource.set(f.id, item.existingId)
      } else if (item.action === 'duplicate' && item.duplicateOfSourceId !== null) {
        const target = folderIdBySource.get(item.duplicateOfSourceId)
        if (target) folderIdBySource.set(f.id, target)
      }
    }

    // Playlists
    const playlistIdBySource = new Map<number, number>()
    let nextSortOrder = (db.get<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM playlists WHERE deleted = 0')?.m ?? -1) + 1
    for (const item of plan.playlists) {
      const p = item.backup
      if (item.action === 'create') {
        const folderId = p.folderId !== null ? folderIdBySource.get(p.folderId) ?? null : null
        const sortOrder = mode === 'replace' ? p.sortOrder : nextSortOrder++
        // A deleted playlist leaves a sync tombstone. Revive that row instead of adding a
        // second row with the same sync id, and make it newer than the tombstone so sync keeps it.
        const tomb = p.syncId
          ? db.get<{ id: number; updated_at: number }>('SELECT id, updated_at FROM playlists WHERE sync_id = ? AND deleted = 1 ORDER BY updated_at DESC, id DESC LIMIT 1', [p.syncId])
          : undefined
        let playlistId: number
        if (tomb) {
          playlistId = tomb.id
          db.run('DELETE FROM playlist_songs WHERE playlist_id IN (SELECT id FROM playlists WHERE sync_id = ? AND id <> ?)', [p.syncId, playlistId])
          db.run('DELETE FROM playlists WHERE sync_id = ? AND id <> ? AND deleted = 1', [p.syncId, playlistId])
          db.run(
            `UPDATE playlists SET name = ?, description = ?, cover_path = ?, cover_url = ?, created_at = ?, updated_at = ?, source = ?, platform = ?,
             external_url = ?, deleted = 0, folder_id = ?, sort_order = ? WHERE id = ?`,
            [
              p.name,
              p.description || '',
              this.resolveCover(p.coverFile, p.coverPath),
              p.coverUrl,
              p.createdAt,
              Math.max(p.updatedAt, tomb.updated_at + 1, now),
              p.source,
              p.platform,
              p.externalUrl,
              folderId,
              sortOrder,
              playlistId
            ]
          )
        } else {
          const res = db.run(
            `INSERT INTO playlists (name, description, cover_path, cover_url, created_at, updated_at, source, platform, external_url, sync_id, deleted, folder_id, sort_order)
             VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?)`,
            [
              p.name,
              p.description || '',
              this.resolveCover(p.coverFile, p.coverPath),
              p.coverUrl,
              p.createdAt,
              p.updatedAt,
              p.source,
              p.platform,
              p.externalUrl,
              p.syncId,
              folderId,
              sortOrder
            ]
          )
          playlistId = res.lastId
        }
        playlistIdBySource.set(p.sourceId, playlistId)
        let position = 0
        for (const t of item.tracksToAdd) {
          const songId = songIdByKey.get(t.songKey)
          if (!songId) {
            skipped++
            continue
          }
          db.run('INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?,?,?,?)', [
            playlistId,
            songId,
            position++,
            t.addedAt || now
          ])
        }
      } else if (item.action === 'merge' && item.existingId) {
        const maxRow = db.get<{ m: number | null }>('SELECT MAX(position) AS m FROM playlist_songs WHERE playlist_id = ?', [item.existingId])
        let position = (maxRow?.m ?? -1) + 1
        for (const t of item.tracksToAdd) {
          const songId = songIdByKey.get(t.songKey)
          if (!songId) {
            skipped++
            continue
          }
          db.run('INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?,?,?,?)', [
            item.existingId,
            songId,
            position++,
            t.addedAt || now
          ])
        }
        db.run('UPDATE playlists SET updated_at = ? WHERE id = ?', [Math.max(p.updatedAt, now), item.existingId])
        playlistIdBySource.set(p.sourceId, item.existingId)
      } else if (item.existingId) {
        playlistIdBySource.set(p.sourceId, item.existingId)
      }
    }

    // History
    for (const entry of plan.newHistory) {
      const songId = songIdByKey.get(entry.songKey)
      if (!songId) {
        skipped++
        continue
      }
      db.run('INSERT INTO history (song_id, played_at, duration_played, sync_id) VALUES (?,?,?,?)', [
        songId,
        entry.playedAt,
        entry.durationPlayed,
        entry.syncId ?? null
      ])
    }

    // Settings (replace only). Merge keeps current preferences.
    let nextSettings: AppSettings | null = null
    if (mode === 'replace') {
      const raw: Record<string, unknown> = { ...payload.settings }
      raw.lastTrackId = typeof raw.lastTrackId === 'number' ? songIdBySource.get(raw.lastTrackId) ?? null : null
      if (Array.isArray(raw.recentQueues)) {
        const mapped: Array<{ playlistId: number; name: string; songIds: number[]; at: number }> = []
        for (const entry of raw.recentQueues) {
          if (!entry || typeof entry !== 'object') continue
          const q = entry as Record<string, unknown>
          const playlistId = typeof q.playlistId === 'number' ? playlistIdBySource.get(q.playlistId) : undefined
          if (!playlistId) continue
          const songIds: number[] = []
          if (Array.isArray(q.songIds)) {
            for (const id of q.songIds) {
              if (typeof id !== 'number') continue
              const mappedId = songIdBySource.get(id)
              if (mappedId && !songIds.includes(mappedId)) songIds.push(mappedId)
            }
          }
          if (!songIds.length) continue
          mapped.push({
            playlistId,
            name: typeof q.name === 'string' && q.name.trim() ? q.name : 'Saved queue',
            songIds,
            at: typeof q.at === 'number' && Number.isFinite(q.at) ? q.at : now
          })
        }
        raw.recentQueues = mapped
      }
      nextSettings = this.settings.restoreValues(raw)
      saveSettings(db, nextSettings)
      db.run('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
        'settings.updatedAt',
        String(now)
      ])
    }
    if (skipped > 0) plan.counts.skipped += skipped
    return nextSettings
  }
}
