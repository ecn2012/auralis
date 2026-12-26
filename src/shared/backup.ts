// Backup format, validation helpers and shared types for Auralis backup & restore.
// This file is pure (no Node or Electron imports) so the renderer and tests can use it.
import { songSyncKey } from './sync'
import { isAudioFile } from './url-detect'

export const BACKUP_FORMAT = 'auralis-backup'
export const BACKUP_FORMAT_VERSION = 1
export const BACKUP_SUPPORTED_FORMAT_VERSIONS: number[] = [1]
export const BACKUP_EXTENSION = '.auralis-backup'
export const BACKUP_MUSIC_DIR_SUFFIX = '.music'
export const BACKUP_RECOVERY_DIR = 'recovery-backups'
export const BACKUP_MAX_FILE_BYTES = 512 * 1024 * 1024

export const BACKUP_CATEGORIES = [
  'settings',
  'playlists',
  'playlistFolders',
  'favourites',
  'history',
  'smartPlaylists',
  'lyrics',
  'metadata',
  'artwork',
  'libraryOrganisation'
] as const

export type BaseBackupCategory = (typeof BACKUP_CATEGORIES)[number]
export type BackupCategory = BaseBackupCategory | 'musicFiles'

export const REQUIRED_BACKUP_CATEGORIES: BaseBackupCategory[] = [...BACKUP_CATEGORIES]

export const BACKUP_CATEGORY_LABELS: Record<BackupCategory, string> = {
  settings: 'Settings',
  playlists: 'Playlists',
  playlistFolders: 'Playlist folders',
  favourites: 'Favourites',
  history: 'Listening history',
  smartPlaylists: 'Smart playlists',
  lyrics: 'Lyrics',
  metadata: 'Track metadata',
  artwork: 'Artwork',
  libraryOrganisation: 'Library organisation',
  musicFiles: 'Music files'
}

export interface BackupCounts {
  songs: number
  playlists: number
  playlistTracks: number
  playlistFolders: number
  favourites: number
  history: number
  lyrics: number
  covers: number
  smartPlaylists: number
  musicFiles: number
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT
  formatVersion: number
  appVersion: string
  schemaVersion: number
  createdAt: string
  categories: BackupCategory[]
  counts: BackupCounts
  includesMusicFiles: boolean
  integrity: {
    algorithm: 'sha256'
    payloadSha256: string
    payloadBytes: number
  }
}

export interface BackupSong {
  /** Database id in the backup source, used to remap settings such as the last track and saved queues. */
  sourceId: number
  /** Portable song key: path for local files, platform:externalId for online tracks. */
  key: string
  path: string
  title: string
  artist: string
  album: string
  albumArtist: string
  genre: string
  year: number | null
  trackNo: number | null
  discNo: number | null
  duration: number
  bitrate: number | null
  sampleRate: number | null
  codec: string
  format: string
  size: number
  coverPath: string | null
  /** File name inside the backup's artwork collection, or null. */
  coverFile: string | null
  coverUrl: string | null
  lyrics: string | null
  lyricsSynced: boolean
  addedAt: number
  updatedAt: number
  playCount: number
  lastPlayedAt: number | null
  favorite: boolean
  source: 'local' | 'platform'
  platform: string | null
  externalId: string | null
  externalUrl: string | null
  streamOnly: boolean
  missing: boolean
}

export interface BackupPlaylistTrack {
  songKey: string
  addedAt: number
}

export interface BackupPlaylist {
  /** Database id in the backup source. */
  sourceId: number
  syncId: string
  name: string
  description: string
  coverPath: string | null
  coverFile: string | null
  coverUrl: string | null
  createdAt: number
  updatedAt: number
  source: 'local' | 'platform'
  platform: string | null
  externalUrl: string | null
  /** Folder id in the backup source, or null for the top level. */
  folderId: number | null
  sortOrder: number
  tracks: BackupPlaylistTrack[]
}

export interface BackupPlaylistFolder {
  id: number
  name: string
  position: number
  createdAt: number
  updatedAt: number
}

export interface BackupHistoryEntry {
  songKey: string
  playedAt: number
  durationPlayed: number
  syncId: string | null
}

export interface BackupCover {
  file: string
  /** Base64 of the image bytes. */
  data: string
  sha256: string
  bytes: number
}

export interface BackupMusicFile {
  songKey: string
  file: string
  originalPath: string
  size: number
  sha256: string
}

export interface BackupPayload {
  songs: BackupSong[]
  playlists: BackupPlaylist[]
  playlistFolders: BackupPlaylistFolder[]
  history: BackupHistoryEntry[]
  settings: Record<string, unknown>
  /** Reserved for smart playlists. Format version 1 backups from Auralis contain an empty list. */
  smartPlaylists: Array<Record<string, unknown>>
  covers: BackupCover[]
  musicFiles?: BackupMusicFile[]
}

export interface BackupFile {
  manifest: BackupManifest
  payload: BackupPayload
}

export interface BackupValidationOk {
  ok: true
  file: BackupFile
}

export interface BackupValidationError {
  ok: false
  error: string
  unsupportedVersion?: boolean
}

export type BackupValidationResult = BackupValidationOk | BackupValidationError

export interface BackupInspection {
  ok: boolean
  error?: string
  warnings: string[]
  manifest: BackupManifest | null
  musicFilesAvailable: number
  musicFilesMissing: number
}

export interface BackupSummary {
  path: string
  fileName: string
  sizeBytes: number
  valid: boolean
  error: string | null
  warnings: string[]
  manifest: BackupManifest | null
  createdAt: number | null
  appVersion: string | null
  includesMusicFiles: boolean
  musicFilesAvailable: number
  musicFilesMissing: number
}

export interface BackupCreateResult {
  ok: boolean
  error?: string
  path?: string
  summary?: BackupSummary
  warnings: string[]
}

export interface BackupDeleteResult {
  ok: boolean
  error?: string
}

export interface BackupCreateOptions {
  includeMusic?: boolean
}

export type RestoreMode = 'merge' | 'replace'

export interface RestoreCounts {
  songsAdded: number
  songsUpdated: number
  songsUnchanged: number
  favouritesAdded: number
  favouritesRemoved: number
  lyricsAdded: number
  metadataUpdated: number
  playlistsAdded: number
  playlistsUpdated: number
  playlistsRemoved: number
  playlistTracksAdded: number
  foldersAdded: number
  foldersRemoved: number
  historyAdded: number
  historyReplaced: number
  settingsReplaced: boolean
  coversRestored: number
  musicFilesRestored: number
  missingFiles: number
  skipped: number
}

export interface RestorePreview {
  ok: boolean
  error?: string
  mode: RestoreMode
  manifest: BackupManifest | null
  counts: RestoreCounts
  warnings: string[]
}

export interface RestoreProgress {
  step: 'validate' | 'recovery' | 'prepare' | 'database' | 'finish' | 'done' | 'error'
  label: string
  percent: number
}

export interface RestoreResult {
  ok: boolean
  error?: string
  mode: RestoreMode
  backupPath?: string
  recoveryPath: string | null
  rolledBack: boolean
  counts: RestoreCounts
  warnings: string[]
}

export function emptyRestoreCounts(): RestoreCounts {
  return {
    songsAdded: 0,
    songsUpdated: 0,
    songsUnchanged: 0,
    favouritesAdded: 0,
    favouritesRemoved: 0,
    lyricsAdded: 0,
    metadataUpdated: 0,
    playlistsAdded: 0,
    playlistsUpdated: 0,
    playlistsRemoved: 0,
    playlistTracksAdded: 0,
    foldersAdded: 0,
    foldersRemoved: 0,
    historyAdded: 0,
    historyReplaced: 0,
    settingsReplaced: false,
    coversRestored: 0,
    musicFilesRestored: 0,
    missingFiles: 0,
    skipped: 0
  }
}

/** Directory that holds optional music files next to a backup file. */
export function backupMusicDir(backupPath: string): string {
  const lower = backupPath.toLowerCase()
  const base = lower.endsWith(BACKUP_EXTENSION) ? backupPath.slice(0, backupPath.length - BACKUP_EXTENSION.length) : backupPath
  return base + BACKUP_MUSIC_DIR_SUFFIX
}

function normalizeForCanonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : normalizeForCanonical(v)))
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(obj).sort()) {
      if (obj[key] === undefined) continue
      out[key] = normalizeForCanonical(obj[key])
    }
    return out
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return null
  return value
}

/**
 * Deterministic JSON for hashing. Object keys are sorted and undefined values are
 * skipped, so the same payload always produces the same bytes.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalizeForCanonical(value))
}

export function countBackup(payload: BackupPayload): BackupCounts {
  return {
    songs: payload.songs.length,
    playlists: payload.playlists.length,
    playlistTracks: payload.playlists.reduce((sum, p) => sum + p.tracks.length, 0),
    playlistFolders: payload.playlistFolders.length,
    favourites: payload.songs.filter((s) => s.favorite).length,
    history: payload.history.length,
    lyrics: payload.songs.filter((s) => !!s.lyrics && s.lyrics.trim().length > 0).length,
    covers: payload.covers.length,
    smartPlaylists: payload.smartPlaylists.length,
    musicFiles: payload.musicFiles?.length ?? 0
  }
}

export function categoriesFor(includesMusicFiles: boolean): BackupCategory[] {
  return includesMusicFiles ? [...BACKUP_CATEGORIES, 'musicFiles'] : [...BACKUP_CATEGORIES]
}

const HEX64 = /^[a-f0-9]{64}$/i
const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
function isStr(v: unknown): v is string {
  return typeof v === 'string'
}
function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}
function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v)
}
function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean'
}
function isNullableStr(v: unknown): v is string | null {
  return v === null || typeof v === 'string'
}
function isNullableNum(v: unknown): v is number | null {
  return v === null || (typeof v === 'number' && Number.isFinite(v))
}
function isSafeFile(v: unknown): v is string {
  return typeof v === 'string' && SAFE_FILE.test(v) && !v.includes('..')
}
function isBase64(v: unknown): v is string {
  return typeof v === 'string' && v.length % 4 === 0 && BASE64.test(v)
}
function isSyncId(v: unknown): v is string | null {
  return v === null || (typeof v === 'string' && v.length > 0)
}

function validSong(s: unknown): s is BackupSong {
  if (!isRecord(s)) return false
  if (!isInt(s.sourceId) || s.sourceId < 1) return false
  if (!isStr(s.key) || !s.key) return false
  if (!isStr(s.path) || !isStr(s.title) || !isStr(s.artist) || !isStr(s.album) || !isStr(s.albumArtist) || !isStr(s.genre)) return false
  if (!isNullableNum(s.year) || !isNullableNum(s.trackNo) || !isNullableNum(s.discNo)) return false
  if (!isNum(s.duration) || s.duration < 0 || !isNum(s.size) || s.size < 0) return false
  if (!isNullableNum(s.bitrate) || !isNullableNum(s.sampleRate)) return false
  if (!isStr(s.codec) || !isStr(s.format)) return false
  if (!isNullableStr(s.coverPath) || !isNullableStr(s.coverUrl)) return false
  if (s.coverFile !== null && !isSafeFile(s.coverFile)) return false
  if (!isNullableStr(s.lyrics)) return false
  if (!isBool(s.lyricsSynced) || !isNum(s.addedAt) || !isNum(s.updatedAt) || !isNum(s.playCount) || s.playCount < 0) return false
  if (!isNullableNum(s.lastPlayedAt)) return false
  if (!isBool(s.favorite) || !isBool(s.streamOnly) || !isBool(s.missing)) return false
  if (s.source !== 'local' && s.source !== 'platform') return false
  if (!isNullableStr(s.platform) || !isNullableStr(s.externalId) || !isNullableStr(s.externalUrl)) return false
  return true
}

function validFolder(f: unknown): f is BackupPlaylistFolder {
  if (!isRecord(f)) return false
  if (!isInt(f.id) || f.id < 1) return false
  if (!isStr(f.name)) return false
  if (!isNum(f.position)) return false
  if (!isNum(f.createdAt) || !isNum(f.updatedAt)) return false
  return true
}

function validPlaylist(p: unknown): p is BackupPlaylist {
  if (!isRecord(p)) return false
  if (!isInt(p.sourceId) || p.sourceId < 1) return false
  if (!isStr(p.syncId) || !p.syncId) return false
  if (!isStr(p.name)) return false
  if (!isStr(p.description)) return false
  if (!isNullableStr(p.coverPath) || !isNullableStr(p.coverUrl)) return false
  if (p.coverFile !== null && !isSafeFile(p.coverFile)) return false
  if (!isNum(p.createdAt) || !isNum(p.updatedAt)) return false
  if (p.source !== 'local' && p.source !== 'platform') return false
  if (!isNullableStr(p.platform) || !isNullableStr(p.externalUrl)) return false
  if (p.folderId !== null && (!isInt(p.folderId) || p.folderId < 1)) return false
  if (!isNum(p.sortOrder)) return false
  if (!Array.isArray(p.tracks)) return false
  for (const t of p.tracks) {
    if (!isRecord(t) || !isStr(t.songKey) || !t.songKey || !isNum(t.addedAt)) return false
  }
  return true
}

function validHistory(h: unknown): h is BackupHistoryEntry {
  if (!isRecord(h)) return false
  if (!isStr(h.songKey) || !h.songKey) return false
  if (!isNum(h.playedAt)) return false
  if (!isNum(h.durationPlayed) || h.durationPlayed < 0) return false
  if (!isSyncId(h.syncId)) return false
  return true
}

function validCover(c: unknown): c is BackupCover {
  if (!isRecord(c)) return false
  if (!isSafeFile(c.file)) return false
  if (!isBase64(c.data)) return false
  if (!isStr(c.sha256) || !HEX64.test(c.sha256)) return false
  if (!isInt(c.bytes) || c.bytes < 0) return false
  return true
}

function validMusicFile(m: unknown): m is BackupMusicFile {
  if (!isRecord(m)) return false
  if (!isStr(m.songKey) || !m.songKey) return false
  if (!isSafeFile(m.file)) return false
  if (!isStr(m.originalPath) || !m.originalPath || !isAudioFile(m.originalPath)) return false
  if (!isInt(m.size) || m.size < 0) return false
  if (!isStr(m.sha256) || !HEX64.test(m.sha256)) return false
  return true
}

/**
 * Validates the complete backup document (format, version, manifest, payload and
 * internal references). Cryptographic checks (payload hash, artwork hashes, music
 * file sidecar) are done in the main process where Node crypto is available.
 */
export function validateBackupFile(value: unknown, options: { maxSchemaVersion?: number } = {}): BackupValidationResult {
  if (!isRecord(value)) return { ok: false, error: 'This file is not a valid Auralis backup.' }
  const manifest = value.manifest
  const payload = value.payload
  if (!isRecord(manifest) || !isRecord(payload)) {
    return { ok: false, error: 'The backup is incomplete: its manifest or data is missing.' }
  }
  if (manifest.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'This file is not an Auralis backup.' }
  }
  if (!isInt(manifest.formatVersion) || manifest.formatVersion < 1) {
    return { ok: false, error: 'The backup manifest is incomplete: the format version is missing.' }
  }
  if (!BACKUP_SUPPORTED_FORMAT_VERSIONS.includes(manifest.formatVersion)) {
    return {
      ok: false,
      unsupportedVersion: true,
      error: `This backup uses format version ${manifest.formatVersion}, which this version of Auralis cannot open. Update Auralis and try again.`
    }
  }
  if (!isStr(manifest.appVersion) || !manifest.appVersion.trim()) {
    return { ok: false, error: 'The backup manifest is incomplete: the Auralis version is missing.' }
  }
  if (!isInt(manifest.schemaVersion) || manifest.schemaVersion < 1) {
    return { ok: false, error: 'The backup manifest is incomplete: the library schema version is missing.' }
  }
  if (options.maxSchemaVersion !== undefined && manifest.schemaVersion > options.maxSchemaVersion) {
    return {
      ok: false,
      unsupportedVersion: true,
      error: `This backup was made by a newer version of Auralis (library schema ${manifest.schemaVersion}). Update Auralis and try again.`
    }
  }
  if (!isStr(manifest.createdAt) || !Number.isFinite(Date.parse(manifest.createdAt))) {
    return { ok: false, error: 'The backup manifest is incomplete: the creation date is missing or invalid.' }
  }
  if (!Array.isArray(manifest.categories)) {
    return { ok: false, error: 'The backup manifest is incomplete: the data categories are missing.' }
  }
  const categories: BackupCategory[] = []
  for (const c of manifest.categories) {
    if (!isStr(c) || !(BACKUP_CATEGORIES as readonly string[]).includes(c) && c !== 'musicFiles') {
      return { ok: false, error: 'The backup manifest lists an unknown data category.' }
    }
    if (categories.includes(c as BackupCategory)) {
      return { ok: false, error: 'The backup manifest lists a data category twice.' }
    }
    categories.push(c as BackupCategory)
  }
  for (const req of REQUIRED_BACKUP_CATEGORIES) {
    if (!categories.includes(req)) {
      return { ok: false, error: `The backup is incomplete: the ${req} category is missing from its manifest.` }
    }
  }
  if (!isBool(manifest.includesMusicFiles)) {
    return { ok: false, error: 'The backup manifest is incomplete: the music file flag is missing.' }
  }
  const includesMusicFiles = manifest.includesMusicFiles
  if (includesMusicFiles !== categories.includes('musicFiles')) {
    return { ok: false, error: 'The backup manifest is inconsistent: the music file flag does not match its categories.' }
  }
  if (!isRecord(manifest.integrity)) {
    return { ok: false, error: 'The backup manifest is incomplete: its integrity information is missing.' }
  }
  const integrity = manifest.integrity
  if (integrity.algorithm !== 'sha256' || !isStr(integrity.payloadSha256) || !HEX64.test(integrity.payloadSha256) || !isInt(integrity.payloadBytes) || integrity.payloadBytes < 0) {
    return { ok: false, error: 'The backup integrity information is missing or invalid.' }
  }
  if (!isRecord(manifest.counts)) {
    return { ok: false, error: 'The backup manifest is incomplete: its item counts are missing.' }
  }

  if (!Array.isArray(payload.songs) || !Array.isArray(payload.playlists) || !Array.isArray(payload.playlistFolders)) {
    return { ok: false, error: 'The backup data is incomplete: library records are missing.' }
  }
  if (!Array.isArray(payload.history) || !Array.isArray(payload.smartPlaylists) || !Array.isArray(payload.covers)) {
    return { ok: false, error: 'The backup data is incomplete: history, smart playlist or artwork records are missing.' }
  }
  if (!isRecord(payload.settings)) {
    return { ok: false, error: 'The backup data is incomplete: settings are missing.' }
  }

  const songKeys = new Set<string>()
  const songByKey = new Map<string, BackupSong>()
  const songSourceIds = new Set<number>()
  const referencedCovers = new Set<string>()
  for (let i = 0; i < payload.songs.length; i++) {
    const song = payload.songs[i]
    if (!validSong(song)) return { ok: false, error: `The backup is incomplete or damaged: song ${i + 1} is invalid.` }
    const expectedKey = songSyncKey({ path: song.path, source: song.source, platform: song.platform, externalId: song.externalId })
    if (song.key !== expectedKey) return { ok: false, error: `The backup is damaged: song ${i + 1} has an invalid key.` }
    if (songKeys.has(song.key)) return { ok: false, error: 'The backup is damaged: it contains duplicate songs.' }
    if (songSourceIds.has(song.sourceId)) return { ok: false, error: 'The backup is damaged: it contains duplicate song ids.' }
    songKeys.add(song.key)
    songByKey.set(song.key, song)
    songSourceIds.add(song.sourceId)
    if (song.coverFile) referencedCovers.add(song.coverFile)
  }

  const folderIds = new Set<number>()
  for (let i = 0; i < payload.playlistFolders.length; i++) {
    const folder = payload.playlistFolders[i]
    if (!validFolder(folder)) return { ok: false, error: `The backup is incomplete or damaged: playlist folder ${i + 1} is invalid.` }
    if (folderIds.has(folder.id)) return { ok: false, error: 'The backup is damaged: it contains duplicate playlist folders.' }
    folderIds.add(folder.id)
  }

  const playlistSourceIds = new Set<number>()
  const playlistSyncIds = new Set<string>()
  for (let i = 0; i < payload.playlists.length; i++) {
    const playlist = payload.playlists[i]
    if (!validPlaylist(playlist)) return { ok: false, error: `The backup is incomplete or damaged: playlist ${i + 1} is invalid.` }
    if (playlistSourceIds.has(playlist.sourceId)) return { ok: false, error: 'The backup is damaged: it contains duplicate playlists.' }
    if (playlistSyncIds.has(playlist.syncId)) return { ok: false, error: 'The backup is damaged: it contains playlists with the same sync id.' }
    if (playlist.folderId !== null && !folderIds.has(playlist.folderId)) {
      return { ok: false, error: 'The backup is incomplete: a playlist refers to a folder that is not in the backup.' }
    }
    if (playlist.coverFile) referencedCovers.add(playlist.coverFile)
    const trackKeys = new Set<string>()
    for (const track of playlist.tracks) {
      if (!songKeys.has(track.songKey)) {
        return { ok: false, error: 'The backup is incomplete: a playlist refers to a song that is not in the backup.' }
      }
      if (trackKeys.has(track.songKey)) {
        return { ok: false, error: 'The backup is damaged: a playlist contains the same song twice.' }
      }
      trackKeys.add(track.songKey)
    }
    playlistSourceIds.add(playlist.sourceId)
    playlistSyncIds.add(playlist.syncId)
  }

  for (let i = 0; i < payload.history.length; i++) {
    const entry = payload.history[i]
    if (!validHistory(entry)) return { ok: false, error: `The backup is incomplete or damaged: history entry ${i + 1} is invalid.` }
    if (!songKeys.has(entry.songKey)) {
      return { ok: false, error: 'The backup is incomplete: a history entry refers to a song that is not in the backup.' }
    }
  }

  for (const sp of payload.smartPlaylists) {
    if (!isRecord(sp)) return { ok: false, error: 'The backup is incomplete or damaged: smart playlist data is invalid.' }
  }
  if (payload.smartPlaylists.length > 0) {
    return {
      ok: false,
      unsupportedVersion: true,
      error: 'This backup contains smart playlist data that this version of Auralis cannot restore.'
    }
  }

  const coverFiles = new Set<string>()
  for (let i = 0; i < payload.covers.length; i++) {
    const cover = payload.covers[i]
    if (!validCover(cover)) return { ok: false, error: `The backup is incomplete or damaged: artwork file ${i + 1} is invalid.` }
    if (coverFiles.has(cover.file)) return { ok: false, error: 'The backup is damaged: it contains duplicate artwork files.' }
    coverFiles.add(cover.file)
  }
  for (const file of referencedCovers) {
    if (!coverFiles.has(file)) {
      return { ok: false, error: 'The backup is incomplete: artwork referenced by the library is missing from the backup.' }
    }
  }

  if (includesMusicFiles) {
    if (!Array.isArray(payload.musicFiles)) {
      return { ok: false, error: 'The backup manifest says music files are included, but the file list is missing.' }
    }
    const musicFiles = new Set<string>()
    const musicKeys = new Set<string>()
    for (let i = 0; i < payload.musicFiles.length; i++) {
      const mf = payload.musicFiles[i]
      if (!validMusicFile(mf)) return { ok: false, error: `The backup is incomplete or damaged: music file ${i + 1} is invalid.` }
      const musicSong = songByKey.get(mf.songKey)
      if (!musicSong) return { ok: false, error: 'The backup is incomplete: a music file refers to a song that is not in the backup.' }
      // A music file may only be restored to the path of its own local library track.
      if (musicSong.source !== 'local' || mf.originalPath !== musicSong.path) {
        return { ok: false, error: 'The backup is damaged: a music file does not match its library track.' }
      }
      if (musicFiles.has(mf.file) || musicKeys.has(mf.songKey)) {
        return { ok: false, error: 'The backup is damaged: it contains duplicate music files.' }
      }
      musicFiles.add(mf.file)
      musicKeys.add(mf.songKey)
    }
  } else if (payload.musicFiles !== undefined) {
    if (!Array.isArray(payload.musicFiles) || payload.musicFiles.length > 0) {
      return { ok: false, error: 'The backup manifest says music files are not included, but music file records are present.' }
    }
  }

  const computed = countBackup(payload as unknown as BackupPayload)
  const declared = manifest.counts
  for (const key of Object.keys(computed) as Array<keyof BackupCounts>) {
    if (!isInt(declared[key]) || declared[key] !== computed[key]) {
      return { ok: false, error: 'The backup manifest does not match its contents. The file may be incomplete or damaged.' }
    }
  }

  return { ok: true, file: value as unknown as BackupFile }
}
