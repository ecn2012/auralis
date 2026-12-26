import { afterEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { openDb, openDbDetailed, SCHEMA_VERSION, type Db } from '../src/main/db'
import { SettingStore, loadSettings } from '../src/main/settings'
import { HistoryManager } from '../src/main/history'
import { BackupManager, isProtectedRestorePath } from '../src/main/backup'
import {
  BACKUP_CATEGORIES,
  BACKUP_EXTENSION,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  backupMusicDir,
  canonicalJson,
  categoriesFor,
  countBackup,
  emptyRestoreCounts,
  validateBackupFile,
  type BackupFile
} from '../src/shared/backup'
import { songSyncKey } from '../src/shared/sync'

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length) {
    const fn = cleanups.pop()!
    try {
      fn()
    } catch {}
  }
})

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

interface TestEnv {
  root: string
  db: Db
  dbFile: string
  settings: SettingStore
  covers: string
  recovery: string
  backupDir: string
  musicDir: string
  savedMusicDir: string
  manager: BackupManager
}

async function makeEnv(name = 'env', now?: () => number): Promise<TestEnv> {
  const root = mkdtempSync(join(tmpdir(), `auralis-backup-${name}-`))
  const covers = join(root, 'covers')
  const recovery = join(root, 'recovery')
  const backupDir = join(root, 'backups')
  const musicDir = join(root, 'music')
  const savedMusicDir = join(root, 'saved-music')
  mkdirSync(covers, { recursive: true })
  mkdirSync(musicDir, { recursive: true })
  mkdirSync(savedMusicDir, { recursive: true })
  const dbFile = join(root, 'auralis.db')
  const db = await openDb(dbFile)
  const settings = new SettingStore(db, savedMusicDir)
  settings.update({ backupDir })
  const manager = new BackupManager(db, settings, covers, recovery, '1.1.0', now ? { now } : {})
  cleanups.push(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return { root, db, dbFile, settings, covers, recovery, backupDir, musicDir, savedMusicDir, manager }
}

function writeTrack(env: TestEnv, name: string, content = 'RIFF-test-audio-data'): string {
  const file = join(env.musicDir, name)
  writeFileSync(file, content)
  return file
}

function makeCover(env: TestEnv, name = 'cover.png', data: Buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])): string {
  const file = join(env.covers, name)
  writeFileSync(file, data)
  return file
}

interface SeedSongOptions {
  path?: string
  title?: string
  artist?: string
  album?: string
  favorite?: boolean
  lyrics?: string | null
  lyricsSynced?: boolean
  coverPath?: string | null
  coverUrl?: string | null
  source?: 'local' | 'platform'
  platform?: string | null
  externalId?: string | null
  externalUrl?: string | null
  playCount?: number
  lastPlayedAt?: number | null
  addedAt?: number
  updatedAt?: number
  duration?: number
  missing?: boolean
  streamOnly?: boolean
}

function seedSong(db: Db, track: number, opts: SeedSongOptions = {}): number {
  const source = opts.source ?? 'local'
  const path = opts.path ?? ''
  const title = opts.title ?? `Track ${track}`
  const artist = opts.artist ?? 'Test Artist'
  const album = opts.album ?? 'Test Album'
  const addedAt = opts.addedAt ?? 1_700_000_000_000 + track * 1000
  const updatedAt = opts.updatedAt ?? addedAt
  const res = db.run(
    `INSERT INTO songs (path, title, artist, album, album_artist, genre, year, track_no, disc_no, duration, bitrate, sample_rate,
     codec, format, size, cover_path, cover_url, lyrics, lyrics_synced, added_at, updated_at, play_count, last_played_at, favorite,
     source, platform, external_id, external_url, stream_only, missing)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      path, title, artist, album, artist, 'Test Genre', 2024, track, 1, opts.duration ?? 180, 320000, 44100, 'MP3', 'MP3', 4096,
      opts.coverPath ?? null, opts.coverUrl ?? null, opts.lyrics ?? null, opts.lyricsSynced ? 1 : 0, addedAt, updatedAt,
      opts.playCount ?? 0, opts.lastPlayedAt ?? null, opts.favorite ? 1 : 0, source, opts.platform ?? null, opts.externalId ?? null,
      opts.externalUrl ?? null, opts.streamOnly ? 1 : 0, opts.missing ? 1 : 0
    ]
  )
  return res.lastId
}

function seedFolder(db: Db, name: string, position = 0): number {
  return db.run('INSERT INTO playlist_folders (name, position, created_at, updated_at) VALUES (?,?,?,?)', [name, position, 100, 100]).lastId
}

interface SeedPlaylistOptions {
  syncId?: string | null
  folderId?: number | null
  sortOrder?: number
  description?: string
  coverPath?: string | null
  createdAt?: number
  updatedAt?: number
}

function seedPlaylist(db: Db, name: string, songIds: number[] = [], opts: SeedPlaylistOptions = {}): number {
  const now = opts.createdAt ?? 1_700_000_000_000
  const res = db.run(
    'INSERT INTO playlists (name, description, cover_path, created_at, updated_at, source, sync_id, deleted, folder_id, sort_order) VALUES (?,?,?,?,?,?,?,0,?,?)',
    [name, opts.description ?? '', opts.coverPath ?? null, now, opts.updatedAt ?? now, 'local', opts.syncId ?? null, opts.folderId ?? null, opts.sortOrder ?? 0]
  )
  songIds.forEach((songId, i) => {
    db.run('INSERT INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?,?,?,?)', [res.lastId, songId, i, now + i])
  })
  return res.lastId
}

function seedHistory(db: Db, songId: number, playedAt: number, durationPlayed: number, syncId: string | null = null): void {
  db.run('INSERT INTO history (song_id, played_at, duration_played, sync_id) VALUES (?,?,?,?)', [songId, playedAt, durationPlayed, syncId])
}

function readBackup(file: string): BackupFile {
  return JSON.parse(readFileSync(file, 'utf8')) as BackupFile
}

function writeBackupFile(file: string, envelope: BackupFile): void {
  writeFileSync(file, JSON.stringify(envelope, null, 2), 'utf8')
}

function rehash(envelope: BackupFile): BackupFile {
  const canonical = canonicalJson(envelope.payload)
  envelope.manifest.integrity = {
    algorithm: 'sha256',
    payloadSha256: sha256(canonical),
    payloadBytes: Buffer.byteLength(canonical, 'utf8')
  }
  envelope.manifest.counts = countBackup(envelope.payload)
  envelope.manifest.includesMusicFiles = (envelope.payload.musicFiles?.length ?? 0) > 0
  envelope.manifest.categories = categoriesFor(envelope.manifest.includesMusicFiles)
  return envelope
}

function cloneBackup(envelope: BackupFile): BackupFile {
  return JSON.parse(JSON.stringify(envelope)) as BackupFile
}

function keyForPath(path: string): string {
  return songSyncKey({ path, source: 'local', platform: null, externalId: null })
}

function activePlaylists(db: Db): Array<{ id: number; name: string; description: string; folder_id: number | null; sync_id: string | null }> {
  return db.all<{ id: number; name: string; description: string; folder_id: number | null; sync_id: string | null }>(
    'SELECT id, name, description, folder_id, sync_id FROM playlists WHERE deleted = 0 ORDER BY sort_order ASC, id ASC'
  )
}

function playlistSongIds(db: Db, playlistId: number): number[] {
  return db.all<{ song_id: number }>('SELECT song_id FROM playlist_songs WHERE playlist_id = ? ORDER BY position ASC', [playlistId]).map((r) => r.song_id)
}

describe('Phase 5 backup creation and format', () => {
  it('creates a complete versioned backup with manifest, categories, counts and integrity', async () => {
    const env = await makeEnv('full')
    const fileA = writeTrack(env, 'Aurora.wav', 'RIFF-A')
    const fileB = writeTrack(env, 'Beta.wav', 'RIFF-B')
    const cover = makeCover(env)
    const songA = seedSong(env.db, 1, { path: fileA, title: 'Aurora', favorite: true, lyrics: '[00:01.00] Hello', lyricsSynced: true, coverPath: cover, playCount: 2, lastPlayedAt: 111 })
    const songB = seedSong(env.db, 2, { path: fileB, title: 'Beta' })
    const songP = seedSong(env.db, 3, { source: 'platform', platform: 'spotify', externalId: 'sp-1', externalUrl: 'https://open.spotify.com/track/sp-1', title: 'Stream Only', streamOnly: true })
    const folder = seedFolder(env.db, 'Favourites')
    const pl1 = seedPlaylist(env.db, 'Road Trip', [songB, songA], { syncId: 'sync-road', folderId: folder, description: 'Drive music', coverPath: cover })
    const pl2 = seedPlaylist(env.db, 'Later', [songP], { syncId: 'sync-later', sortOrder: 1 })
    seedHistory(env.db, songA, 1000, 30, 'hist-a')
    seedHistory(env.db, songP, 2000, 12, null)
    env.settings.update({
      theme: 'ocean',
      accent: '#22d3ee',
      volume: 0.35,
      muted: true,
      visualizerStyle: 'particles',
      showRemainingTime: true,
      shortcuts: { mute: 'Ctrl+Alt+M' },
      recentQueues: [{ playlistId: pl1, name: 'Road Trip', songIds: [songB, songA], at: 555 }],
      libraryFolders: [env.musicDir],
      eqEnabled: true,
      eqBands: [3, 2, 1, 0, 0, 0, 0, 0, 0, 0],
      eqPreset: 'Custom'
    })

    const res = env.manager.createBackup()
    expect(res.ok, res.error).toBe(true)
    expect(res.warnings).toEqual([])
    expect(res.path && res.path.endsWith(BACKUP_EXTENSION)).toBe(true)
    expect(existsSync(res.path!)).toBe(true)
    expect(res.summary?.valid).toBe(true)
    expect(res.summary?.includesMusicFiles).toBe(false)

    const envelope = readBackup(res.path!)
    const validation = validateBackupFile(envelope, { maxSchemaVersion: SCHEMA_VERSION })
    expect(validation.ok, validation.ok ? '' : validation.error).toBe(true)
    const m = envelope.manifest
    expect(m.format).toBe(BACKUP_FORMAT)
    expect(m.formatVersion).toBe(BACKUP_FORMAT_VERSION)
    expect(m.appVersion).toBe('1.1.0')
    expect(m.schemaVersion).toBe(SCHEMA_VERSION)
    expect(Number.isFinite(Date.parse(m.createdAt))).toBe(true)
    expect(m.categories).toEqual(BACKUP_CATEGORIES)
    expect(m.includesMusicFiles).toBe(false)
    expect(m.counts).toEqual({
      songs: 3,
      playlists: 2,
      playlistTracks: 3,
      playlistFolders: 1,
      favourites: 1,
      history: 2,
      lyrics: 1,
      covers: 1,
      smartPlaylists: 0,
      musicFiles: 0
    })
    expect(m.integrity.algorithm).toBe('sha256')
    expect(m.integrity.payloadSha256).toBe(sha256(canonicalJson(envelope.payload)))
    expect(m.integrity.payloadBytes).toBe(Buffer.byteLength(canonicalJson(envelope.payload), 'utf8'))

    const p = envelope.payload
    expect(p.musicFiles).toBeUndefined()
    expect(p.smartPlaylists).toEqual([])
    expect(p.songs).toHaveLength(3)
    const bSongA = p.songs.find((s) => s.title === 'Aurora')!
    expect(bSongA.sourceId).toBe(songA)
    expect(bSongA.key).toBe(keyForPath(fileA))
    expect(bSongA.favorite).toBe(true)
    expect(bSongA.lyrics).toBe('[00:01.00] Hello')
    expect(bSongA.lyricsSynced).toBe(true)
    expect(bSongA.playCount).toBe(2)
    expect(bSongA.lastPlayedAt).toBe(111)
    expect(bSongA.coverFile).toBe(basename(cover))
    expect(p.covers).toHaveLength(1)
    expect(p.covers[0].file).toBe(basename(cover))
    expect(p.covers[0].sha256).toBe(sha256(readFileSync(cover)))
    expect(Buffer.from(p.covers[0].data, 'base64').equals(readFileSync(cover))).toBe(true)
    const bSongP = p.songs.find((s) => s.title === 'Stream Only')!
    expect(bSongP.source).toBe('platform')
    expect(bSongP.platform).toBe('spotify')
    expect(bSongP.externalId).toBe('sp-1')
    expect(bSongP.streamOnly).toBe(true)

    const bRoad = p.playlists.find((x) => x.name === 'Road Trip')!
    expect(bRoad.syncId).toBe('sync-road')
    expect(bRoad.folderId).toBe(folder)
    expect(bRoad.description).toBe('Drive music')
    expect(bRoad.coverFile).toBe(basename(cover))
    expect(bRoad.tracks.map((t) => t.songKey)).toEqual([keyForPath(fileB), keyForPath(fileA)])
    expect(p.playlists.find((x) => x.name === 'Later')!.tracks[0].songKey).toBe('spotify:sp-1')
    expect(p.playlistFolders).toEqual([{ id: folder, name: 'Favourites', position: 0, createdAt: 100, updatedAt: 100 }])
    expect(p.history).toHaveLength(2)
    expect(p.history[0]).toMatchObject({ songKey: keyForPath(fileA), playedAt: 1000, durationPlayed: 30, syncId: 'hist-a' })
    expect(p.history[1]).toMatchObject({ songKey: 'spotify:sp-1', playedAt: 2000, syncId: null })
    expect(p.settings.theme).toBe('ocean')
    expect(p.settings.accent).toBe('#22d3ee')
    expect(p.settings.muted).toBe(true)
    expect(p.settings.visualizerStyle).toBe('particles')
    expect(p.settings.showRemainingTime).toBe(true)
    expect((p.settings.shortcuts as Record<string, string>).mute).toBe('Ctrl+Alt+M')
    expect(p.settings.libraryFolders).toEqual([env.musicDir])
    expect((p.settings.recentQueues as Array<{ playlistId: number }>)[0].playlistId).toBe(pl1)
    expect(pl2).toBeGreaterThan(0)
  })

  it('lists backups with validation details, newest first, and flags invalid files', async () => {
    const clock = { value: 10_000 }
    const env = await makeEnv('list', () => clock.value)
    const b1 = env.manager.createBackup()
    clock.value = 20_000
    const b2 = env.manager.createBackup()
    expect(b1.ok && b2.ok).toBe(true)
    writeFileSync(join(env.backupDir, 'Broken.auralis-backup'), 'not a backup', 'utf8')
    const list = env.manager.listBackups()
    expect(list).toHaveLength(3)
    expect(list[0].fileName).toBe(b2.summary!.fileName)
    expect(list[0].createdAt).toBe(20_000)
    expect(list[1].fileName).toBe(b1.summary!.fileName)
    expect(list[1].createdAt).toBe(10_000)
    expect(list[0].valid).toBe(true)
    expect(list[0].manifest?.counts.songs).toBe(0)
    expect(list[0].appVersion).toBe('1.1.0')
    expect(list[0].sizeBytes).toBeGreaterThan(10)
    expect(list[2].valid).toBe(false)
    expect(list[2].error).toContain('JSON')
    expect(list[2].createdAt).toBeNull()
    const inspected = env.manager.inspectBackup(b1.path!)
    expect(inspected.ok).toBe(true)
    expect(inspected.manifest?.formatVersion).toBe(1)
    expect(env.manager.inspectBackup(join(env.backupDir, 'Broken.auralis-backup')).ok).toBe(false)
    expect(env.manager.inspectBackup(join(env.backupDir, 'missing.auralis-backup')).ok).toBe(false)
    expect(env.manager.inspectBackup(join(env.backupDir, 'notes.txt')).ok).toBe(false)
  })

  it('manifest validation rejects missing, inconsistent and invalid fields', async () => {
    const env = await makeEnv('manifest')
    const fileA = writeTrack(env, 'A.wav')
    const cover = makeCover(env)
    const song = seedSong(env.db, 1, { path: fileA, coverPath: cover })
    const folder = seedFolder(env.db, 'Folder')
    seedPlaylist(env.db, 'List', [song], { syncId: 'sync-list', folderId: folder })
    seedHistory(env.db, song, 100, 10, 'h1')
    const created = env.manager.createBackup()
    expect(created.ok).toBe(true)
    const base = readBackup(created.path!)
    expect(validateBackupFile(base).ok).toBe(true)

    const mutate = (fn: (b: BackupFile) => void): string => {
      const b = cloneBackup(base)
      fn(b)
      const res = validateBackupFile(b)
      return res.ok ? '' : res.error
    }

    expect(mutate((b) => { delete (b as unknown as Record<string, unknown>).manifest })).toContain('incomplete')
    expect(mutate((b) => { delete (b as unknown as Record<string, unknown>).payload })).toContain('incomplete')
    expect(mutate((b) => { (b.manifest as unknown as Record<string, unknown>).format = 'zip' })).toContain('not an Auralis backup')
    expect(mutate((b) => { (b.manifest as unknown as Record<string, unknown>).appVersion = '' })).toContain('Auralis version')
    expect(mutate((b) => { (b.manifest as unknown as Record<string, unknown>).schemaVersion = 0 })).toContain('schema version')
    expect(mutate((b) => { (b.manifest as unknown as Record<string, unknown>).createdAt = 'yesterday' })).toContain('creation date')
    expect(mutate((b) => { b.manifest.categories = b.manifest.categories.filter((c) => c !== 'lyrics') })).toContain('lyrics')
    expect(mutate((b) => { b.manifest.categories = [...b.manifest.categories, 'musicFiles'] })).toContain('inconsistent')
    expect(mutate((b) => { (b.manifest.integrity as unknown as Record<string, unknown>).algorithm = 'md5' })).toContain('integrity information')
    expect(mutate((b) => { b.manifest.integrity.payloadSha256 = 'abc' })).toContain('integrity information')
    expect(mutate((b) => { b.manifest.counts.songs = 99 })).toContain('does not match')
    expect(mutate((b) => { (b.payload as unknown as Record<string, unknown>).songs = null })).toContain('incomplete')
    expect(mutate((b) => { (b.payload as unknown as Record<string, unknown>).settings = null })).toContain('settings')
    expect(mutate((b) => { (b.payload.songs[0] as unknown as Record<string, unknown>).title = 7 })).toContain('song 1')
    expect(mutate((b) => { b.payload.songs[0].key = 'wrong-key' })).toContain('invalid key')
    expect(mutate((b) => { b.payload.playlists[0].tracks = [{ songKey: 'missing-song', addedAt: 1 }] })).toContain('not in the backup')
    expect(mutate((b) => { b.payload.playlists[0].tracks = [] })).toContain('does not match')
    expect(mutate((b) => { b.payload.playlists[0].folderId = 999 })).toContain('folder')
    expect(mutate((b) => { b.payload.history[0].songKey = 'nope' })).toContain('history entry')
    expect(mutate((b) => { b.payload.covers = [] })).toContain('artwork')
    expect(mutate((b) => {
      b.payload.songs.push({ ...b.payload.songs[0] })
    })).toContain('duplicate')
    expect(mutate((b) => {
      b.payload.smartPlaylists = [{ name: 'Smart', rules: {} }]
    })).toContain('smart playlist')
    expect(mutate((b) => {
      b.manifest.includesMusicFiles = true
      b.manifest.categories = categoriesFor(true)
    })).toContain('music file')
    expect(mutate((b) => {
      b.payload.musicFiles = []
      b.manifest.includesMusicFiles = false
    })).toEqual('')
  })
})

describe('Phase 5 integrity, versions and corrupted archives', () => {
  it('verifies integrity and rejects corrupted or tampered archive files safely', async () => {
    const env = await makeEnv('corrupt')
    const fileA = writeTrack(env, 'A.wav')
    const cover = makeCover(env)
    const song = seedSong(env.db, 1, { path: fileA, title: 'Original Title', coverPath: cover, lyrics: 'hello', favorite: true })
    seedPlaylist(env.db, 'List', [song], { syncId: 'sync-list' })
    const created = env.manager.createBackup()
    expect(created.ok).toBe(true)
    const goodFile = created.path!
    const before = readBackup(goodFile)
    const beforeCounts = { songs: env.db.all('SELECT * FROM songs').length, playlists: activePlaylists(env.db).length }

    // 1. Tampered payload without updating the hash.
    const tampered = cloneBackup(before)
    tampered.payload.songs[0].title = 'Tampered'
    const tamperedFile = join(env.backupDir, 'Tampered.auralis-backup')
    writeBackupFile(tamperedFile, tampered)
    const inspectTampered = env.manager.inspectBackup(tamperedFile)
    expect(inspectTampered.ok).toBe(false)
    expect(inspectTampered.error).toMatch(/integrity check/i)
    const restoreTampered = await env.manager.restoreBackup(tamperedFile, 'merge')
    expect(restoreTampered.ok).toBe(false)
    expect(restoreTampered.recoveryPath).toBeNull()
    expect(restoreTampered.rolledBack).toBe(false)

    // 2. Wrong manifest hash.
    const badHash = cloneBackup(before)
    badHash.manifest.integrity.payloadSha256 = '0'.repeat(64)
    const badHashFile = join(env.backupDir, 'BadHash.auralis-backup')
    writeBackupFile(badHashFile, badHash)
    expect(env.manager.inspectBackup(badHashFile).error).toMatch(/integrity check/i)

    // 3. Not JSON.
    const garbageFile = join(env.backupDir, 'Garbage.auralis-backup')
    writeFileSync(garbageFile, 'this is not json at all', 'utf8')
    expect(env.manager.inspectBackup(garbageFile).error).toMatch(/JSON/i)

    // 4. Truncated file.
    const fullText = readFileSync(goodFile, 'utf8')
    const truncatedFile = join(env.backupDir, 'Truncated.auralis-backup')
    writeFileSync(truncatedFile, fullText.slice(0, Math.floor(fullText.length / 2)), 'utf8')
    expect(env.manager.inspectBackup(truncatedFile).error).toBeTruthy()
    expect((await env.manager.restoreBackup(truncatedFile, 'replace')).ok).toBe(false)

    // 5. Tampered artwork data with a recomputed payload hash: artwork checksum catches it.
    const badCover = cloneBackup(before)
    const coverBytes = Buffer.from(badCover.payload.covers[0].data, 'base64')
    coverBytes[0] = coverBytes[0] ^ 0xff
    badCover.payload.covers[0].data = coverBytes.toString('base64')
    rehash(badCover)
    const badCoverFile = join(env.backupDir, 'BadCover.auralis-backup')
    writeBackupFile(badCoverFile, badCover)
    const inspectCover = env.manager.inspectBackup(badCoverFile)
    expect(inspectCover.ok).toBe(false)
    expect(inspectCover.error).toMatch(/artwork file/i)

    // No recovery backup was made for rejected archives and the database is untouched.
    expect(existsSync(env.recovery)).toBe(false)
    expect(env.manager.listBackups().filter((b) => b.valid)).toHaveLength(1)
    expect(env.db.all('SELECT * FROM songs')).toHaveLength(beforeCounts.songs)
    expect(env.db.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [song])?.title).toBe('Original Title')
    expect(activePlaylists(env.db)).toHaveLength(beforeCounts.playlists)
  })

  it('rejects unsupported backup versions and newer schemas without changing data', async () => {
    const env = await makeEnv('versions')
    const song = seedSong(env.db, 1, { path: writeTrack(env, 'A.wav'), title: 'Keep' })
    seedPlaylist(env.db, 'List', [song], { syncId: 's1' })
    const created = env.manager.createBackup()
    expect(created.ok).toBe(true)
    const base = readBackup(created.path!)

    const future = cloneBackup(base)
    future.manifest.formatVersion = 2
    const futureValidation = validateBackupFile(future)
    expect(futureValidation.ok).toBe(false)
    if (!futureValidation.ok) {
      expect(futureValidation.unsupportedVersion).toBe(true)
      expect(futureValidation.error).toContain('format version 2')
    }

    const legacyZero = cloneBackup(base)
    legacyZero.manifest.formatVersion = 0
    expect(validateBackupFile(legacyZero).ok).toBe(false)

    const newerSchema = cloneBackup(base)
    newerSchema.manifest.schemaVersion = SCHEMA_VERSION + 5
    const newerValidation = validateBackupFile(newerSchema, { maxSchemaVersion: SCHEMA_VERSION })
    expect(newerValidation.ok).toBe(false)
    if (!newerValidation.ok) {
      expect(newerValidation.unsupportedVersion).toBe(true)
      expect(newerValidation.error).toContain('newer version')
    }

    const futureFile = join(env.backupDir, 'Future.auralis-backup')
    rehash(future)
    writeBackupFile(futureFile, future)
    const restoreFuture = await env.manager.restoreBackup(futureFile, 'replace')
    expect(restoreFuture.ok).toBe(false)
    expect(restoreFuture.error).toContain('format version 2')
    expect(restoreFuture.recoveryPath).toBeNull()
    expect(env.db.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [song])?.title).toBe('Keep')
    expect(activePlaylists(env.db).map((p) => p.name)).toEqual(['List'])
    expect(existsSync(env.recovery)).toBe(false)
  })
})

describe('Phase 5 restore round trips', () => {
  it('round-trips a full backup with Replace, remaps references and keeps extra local tracks', async () => {
    const envA = await makeEnv('source')
    const fileA = writeTrack(envA, 'Alpha.wav', 'RIFF-ALPHA')
    const fileB = writeTrack(envA, 'Beta.wav', 'RIFF-BETA')
    const cover = makeCover(envA)
    const songA = seedSong(envA.db, 1, {
      path: fileA,
      title: 'Alpha',
      favorite: true,
      lyrics: '[00:01.00] Alpha line',
      lyricsSynced: true,
      coverPath: cover,
      playCount: 2,
      lastPlayedAt: 111,
      duration: 210
    })
    const songB = seedSong(envA.db, 2, { path: fileB, title: 'Beta', duration: 190 })
    const songP = seedSong(envA.db, 3, { source: 'platform', platform: 'spotify', externalId: 'sp-9', title: 'Online Song', streamOnly: true })
    const folder = seedFolder(envA.db, 'Drive Folder')
    const plRoad = seedPlaylist(envA.db, 'Road Trip', [songB, songA], { syncId: 'sync-road', folderId: folder, description: 'Road', coverPath: cover })
    const plLater = seedPlaylist(envA.db, 'Later', [songP], { syncId: 'sync-later', sortOrder: 1 })
    seedHistory(envA.db, songA, 1000, 30, 'hist-a')
    seedHistory(envA.db, songP, 2000, 12, 'hist-p')
    envA.settings.update({
      theme: 'ocean',
      accent: '#22d3ee',
      volume: 0.35,
      muted: true,
      visualizerStyle: 'particles',
      showRemainingTime: true,
      shortcuts: { mute: 'Ctrl+Alt+M' },
      libraryFolders: [envA.musicDir],
      lastTrackId: songA,
      lastPosition: 12,
      recentQueues: [{ playlistId: plRoad, name: 'Road Trip', songIds: [songB, songA], at: 555 }]
    })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)
    const backupFile = created.path!

    const envB = await makeEnv('target')
    const extraFile = writeTrack(envB, 'LocalOnly.wav', 'RIFF-LOCAL')
    const extraSong = seedSong(envB.db, 50, { path: extraFile, title: 'Local Only', favorite: true, playCount: 5 })
    const localList = seedPlaylist(envB.db, 'Local Only List', [extraSong], { syncId: 'sync-local-only' })
    seedHistory(envB.db, extraSong, 500, 20, 'hist-local')
    envB.settings.update({ theme: 'ember', accent: '#f97316', volume: 0.6 })

    const preview = envB.manager.previewRestore(backupFile, 'replace')
    expect(preview.ok, preview.error).toBe(true)
    expect(preview.mode).toBe('replace')
    expect(preview.manifest?.formatVersion).toBe(1)
    expect(preview.counts.settingsReplaced).toBe(true)
    expect(preview.counts.songsAdded).toBe(3)
    expect(preview.counts.songsUpdated).toBe(0)
    expect(preview.counts.favouritesAdded).toBe(1)
    expect(preview.counts.favouritesRemoved).toBe(0)
    expect(preview.counts.lyricsAdded).toBe(1)
    expect(preview.counts.playlistsAdded).toBe(2)
    expect(preview.counts.playlistsRemoved).toBe(1)
    expect(preview.counts.playlistTracksAdded).toBe(3)
    expect(preview.counts.foldersAdded).toBe(1)
    expect(preview.counts.foldersRemoved).toBe(0)
    expect(preview.counts.historyAdded).toBe(2)
    expect(preview.counts.historyReplaced).toBe(1)
    expect(preview.counts.coversRestored).toBe(1)
    expect(preview.counts.missingFiles).toBe(0)
    // Preview does not change anything.
    expect(envB.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'app'")?.value).toContain('ember')
    expect(activePlaylists(envB.db).map((p) => p.name)).toEqual(['Local Only List'])
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(1)

    const res = await envB.manager.restoreBackup(backupFile, 'replace')
    expect(res.ok, res.error).toBe(true)
    expect(res.rolledBack).toBe(false)
    expect(res.counts).toEqual(preview.counts)
    expect(res.recoveryPath && existsSync(res.recoveryPath)).toBe(true)
    expect(envB.manager.inspectBackup(res.recoveryPath!).ok).toBe(true)
    const recovery = readBackup(res.recoveryPath!)
    expect(recovery.payload.playlists.some((p) => p.name === 'Local Only List')).toBe(true)
    expect(recovery.payload.settings.theme).toBe('ember')
    expect(recovery.payload.songs.some((s) => s.key === keyForPath(extraFile))).toBe(true)

    // Songs: backup songs restored, extra library track kept and not deleted.
    const allSongs = envB.db.all<Record<string, unknown>>('SELECT * FROM songs')
    expect(allSongs).toHaveLength(4)
    const restoredA = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE path = ?', [fileA])!
    expect(restoredA.title).toBe('Alpha')
    expect(restoredA.favorite).toBe(1)
    expect(restoredA.lyrics).toBe('[00:01.00] Alpha line')
    expect(restoredA.lyrics_synced).toBe(1)
    expect(restoredA.play_count).toBe(2)
    expect(restoredA.last_played_at).toBe(111)
    expect(restoredA.duration).toBe(210)
    expect(restoredA.missing).toBe(0)
    expect(restoredA.cover_path).toBe(join(envB.covers, basename(cover)))
    expect(existsSync(String(restoredA.cover_path))).toBe(true)
    const restoredB = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE path = ?', [fileB])!
    const restoredP = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE platform = ? AND external_id = ?', ['spotify', 'sp-9'])!
    expect(restoredP.source).toBe('platform')
    expect(restoredP.missing).toBe(0)
    const extraAfter = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE id = ?', [extraSong])!
    expect(extraAfter.title).toBe('Local Only')
    expect(extraAfter.favorite).toBe(1)
    expect(extraAfter.play_count).toBe(0)
    expect(extraAfter.last_played_at).toBeNull()

    // Playlists and folders: rebuilt from backup with new ids.
    const playlists = activePlaylists(envB.db)
    expect(playlists.map((p) => p.name).sort()).toEqual(['Later', 'Road Trip'])
    expect(playlists.some((p) => p.id === localList)).toBe(false)
    const road = playlists.find((p) => p.name === 'Road Trip')!
    expect(road.description).toBe('Road')
    expect(road.sync_id).toBe('sync-road')
    const folders = envB.db.all<{ id: number; name: string }>('SELECT id, name FROM playlist_folders')
    expect(folders.map((f) => f.name)).toEqual(['Drive Folder'])
    expect(road.folder_id).toBe(folders[0].id)
    expect(playlistSongIds(envB.db, road.id).map((id) => envB.db.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [id])?.title)).toEqual(['Beta', 'Alpha'])
    const roadRow = envB.db.get<{ cover_path: string | null }>('SELECT cover_path FROM playlists WHERE id = ?', [road.id])!
    expect(roadRow.cover_path).toBe(join(envB.covers, basename(cover)))
    expect(existsSync(String(roadRow.cover_path))).toBe(true)
    const later = playlists.find((p) => p.name === 'Later')!
    expect(playlistSongIds(envB.db, later.id)).toEqual([Number(restoredP.id)])
    expect(plLater).toBeGreaterThan(0)

    // History is replaced globally; backup entries point at restored songs.
    const historyRows = envB.db.all<{ song_id: number; played_at: number; sync_id: string | null }>('SELECT song_id, played_at, sync_id FROM history ORDER BY played_at ASC')
    expect(historyRows).toHaveLength(2)
    expect(historyRows[0].song_id).toBe(Number(restoredA.id))
    expect(historyRows[0].played_at).toBe(1000)
    expect(historyRows[0].sync_id).toBe('hist-a')
    expect(historyRows[1].song_id).toBe(Number(restoredP.id))
    expect(envB.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM history WHERE song_id = ?', [extraSong])?.n).toBe(0)

    // Settings are replaced and references remapped; the local backup folder is kept.
    const fresh = loadSettings(envB.db, envB.savedMusicDir)
    expect(fresh.theme).toBe('ocean')
    expect(fresh.accent).toBe('#22d3ee')
    expect(fresh.volume).toBeCloseTo(0.35)
    expect(fresh.muted).toBe(true)
    expect(fresh.visualizerStyle).toBe('particles')
    expect(fresh.showRemainingTime).toBe(true)
    expect(fresh.shortcuts.mute).toBe('Ctrl+Alt+M')
    expect(fresh.libraryFolders).toEqual([envA.musicDir])
    expect(fresh.backupDir).toBe(envB.backupDir)
    expect(fresh.lastTrackId).toBe(Number(restoredA.id))
    expect(fresh.lastPosition).toBe(12)
    expect(fresh.recentQueues).toHaveLength(1)
    expect(fresh.recentQueues[0].playlistId).toBe(road.id)
    expect(fresh.recentQueues[0].songIds).toEqual([Number(restoredB.id), Number(restoredA.id)])
    expect(fresh.recentQueues[0].name).toBe('Road Trip')
    expect(fresh.recentQueues[0].at).toBe(555)
    expect(envB.settings.current.theme).toBe('ocean')
  })

  it('merges backup data with existing data without duplicates and keeps current preferences', async () => {
    const envA = await makeEnv('merge-src')
    const fileA = writeTrack(envA, 'shared.wav', 'RIFF-SHARED')
    const fileB = writeTrack(envA, 'beta.wav', 'RIFF-BETA')
    const coverA = makeCover(envA)
    const a = seedSong(envA.db, 1, {
      path: fileA,
      title: 'Alpha New',
      favorite: true,
      lyrics: '[00:01.00] Backup lyric',
      lyricsSynced: true,
      coverPath: coverA,
      playCount: 3,
      lastPlayedAt: 5000,
      updatedAt: 6000,
      addedAt: 1000
    })
    const b = seedSong(envA.db, 2, { path: fileB, title: 'Beta Backup', updatedAt: 5000, addedAt: 1000, playCount: 4, lyrics: 'Backup beta lyric' })
    const p = seedSong(envA.db, 3, { source: 'platform', platform: 'soundcloud', externalId: 'sc-1', title: 'Cloud Track' })
    const folder = seedFolder(envA.db, 'Road')
    seedPlaylist(envA.db, 'Shared', [a, b], { syncId: 'sync-shared', folderId: folder, description: 'Backup description' })
    seedPlaylist(envA.db, 'Backup Only', [p], { syncId: 'sync-backup-only', folderId: folder })
    seedHistory(envA.db, a, 1000, 30, 'hist-1')
    seedHistory(envA.db, b, 2000, 40, 'hist-2')
    envA.settings.update({ theme: 'ocean', volume: 0.3 })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)
    const backupFile = created.path!

    const envB = await makeEnv('merge-dst')
    const fileX = writeTrack(envB, 'extra.wav', 'RIFF-EXTRA')
    const x = seedSong(envB.db, 10, { path: fileX, title: 'Local Extra', favorite: true, playCount: 2, addedAt: 500 })
    const aLocal = seedSong(envB.db, 11, {
      path: fileA,
      title: 'Alpha Old',
      favorite: false,
      lyrics: 'Local old lyric',
      playCount: 7,
      lastPlayedAt: 4000,
      addedAt: 900,
      updatedAt: 1500
    })
    const bLocal = seedSong(envB.db, 12, {
      path: fileB,
      title: 'Beta Local Newer',
      favorite: true,
      lyrics: 'Local beta lyric',
      playCount: 1,
      updatedAt: 9000,
      addedAt: 800
    })
    const plShared = seedPlaylist(envB.db, 'Shared', [aLocal, x], { syncId: 'sync-other', description: 'Local description', updatedAt: 1000 })
    const plLocalOnly = seedPlaylist(envB.db, 'Local Only', [x], { syncId: 'sync-local-only' })
    seedHistory(envB.db, aLocal, 1000, 30, 'hist-1')
    seedHistory(envB.db, x, 1500, 25, 'hist-x')
    envB.settings.update({ theme: 'ember', volume: 0.6, shortcuts: { mute: 'Ctrl+Alt+B' } })

    const preview = envB.manager.previewRestore(backupFile, 'merge')
    expect(preview.ok, preview.error).toBe(true)
    expect(preview.counts.settingsReplaced).toBe(false)
    expect(preview.counts.songsAdded).toBe(1)
    expect(preview.counts.songsUpdated).toBe(2)
    expect(preview.counts.songsUnchanged).toBe(0)
    expect(preview.counts.favouritesAdded).toBe(1)
    expect(preview.counts.favouritesRemoved).toBe(0)
    expect(preview.counts.lyricsAdded).toBe(1)
    expect(preview.counts.metadataUpdated).toBe(1)
    expect(preview.counts.playlistsAdded).toBe(1)
    expect(preview.counts.playlistsUpdated).toBe(1)
    expect(preview.counts.playlistsRemoved).toBe(0)
    expect(preview.counts.playlistTracksAdded).toBe(2)
    expect(preview.counts.foldersAdded).toBe(1)
    expect(preview.counts.foldersRemoved).toBe(0)
    expect(preview.counts.historyAdded).toBe(1)
    expect(preview.counts.historyReplaced).toBe(0)
    expect(preview.counts.coversRestored).toBe(1)
    expect(preview.counts.missingFiles).toBe(0)

    const res = await envB.manager.restoreBackup(backupFile, 'merge')
    expect(res.ok, res.error).toBe(true)
    expect(res.counts).toEqual(preview.counts)
    expect(res.recoveryPath && existsSync(res.recoveryPath)).toBe(true)

    const songs = envB.db.all<Record<string, unknown>>('SELECT * FROM songs')
    expect(songs).toHaveLength(4)
    expect(envB.db.all('SELECT * FROM songs WHERE path = ?', [fileA])).toHaveLength(1)
    const alpha = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE id = ?', [aLocal])!
    expect(alpha.title).toBe('Alpha New')
    expect(alpha.favorite).toBe(1)
    expect(alpha.lyrics).toBe('[00:01.00] Backup lyric')
    expect(alpha.lyrics_synced).toBe(1)
    expect(alpha.play_count).toBe(7)
    expect(alpha.last_played_at).toBe(5000)
    expect(alpha.added_at).toBe(900)
    expect(alpha.updated_at).toBe(6000)
    expect(alpha.cover_path).toBe(join(envB.covers, basename(coverA)))
    expect(existsSync(String(alpha.cover_path))).toBe(true)
    const beta = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE id = ?', [bLocal])!
    expect(beta.title).toBe('Beta Local Newer')
    expect(beta.lyrics).toBe('Local beta lyric')
    expect(beta.lyrics_synced).toBe(0)
    expect(beta.play_count).toBe(4)
    expect(beta.favorite).toBe(1)
    expect(beta.added_at).toBe(800)
    expect(beta.updated_at).toBe(9000)
    const cloud = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE source = ? AND external_id = ?', ['platform', 'sc-1'])!
    expect(cloud.title).toBe('Cloud Track')
    expect(cloud.missing).toBe(0)
    expect(envB.db.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [x])?.title).toBe('Local Extra')

    const playlists = activePlaylists(envB.db)
    expect(playlists.map((pl) => pl.name).sort()).toEqual(['Backup Only', 'Local Only', 'Shared'])
    expect(playlists.filter((pl) => pl.name === 'Shared')).toHaveLength(1)
    const shared = playlists.find((pl) => pl.name === 'Shared')!
    expect(shared.id).toBe(plShared)
    expect(shared.description).toBe('Local description')
    expect(playlistSongIds(envB.db, shared.id)).toEqual([aLocal, x, bLocal])
    const backupOnly = playlists.find((pl) => pl.name === 'Backup Only')!
    expect(playlistSongIds(envB.db, backupOnly.id)).toEqual([Number(cloud.id)])
    const folders = envB.db.all<{ id: number; name: string }>('SELECT id, name FROM playlist_folders')
    expect(folders.map((f) => f.name)).toEqual(['Road'])
    expect(backupOnly.folder_id).toBe(folders[0].id)
    expect(playlistSongIds(envB.db, plLocalOnly)).toEqual([x])
    expect(p).toBeGreaterThan(0)

    const historyRows = envB.db.all<{ sync_id: string | null; song_id: number; played_at: number }>('SELECT sync_id, song_id, played_at FROM history ORDER BY played_at ASC')
    expect(historyRows).toHaveLength(3)
    expect(historyRows.map((h) => h.sync_id).sort()).toEqual(['hist-1', 'hist-2', 'hist-x'])
    expect(historyRows.filter((h) => h.sync_id === 'hist-1')).toHaveLength(1)
    expect(historyRows.find((h) => h.sync_id === 'hist-2')!.song_id).toBe(bLocal)
    expect(new HistoryManager(envB.db).stats().totalPlays).toBe(3)

    const current = envB.settings.current
    expect(current.theme).toBe('ember')
    expect(current.volume).toBeCloseTo(0.6)
    expect(current.shortcuts.mute).toBe('Ctrl+Alt+B')
    expect(current.backupDir).toBe(envB.backupDir)

    // A second merge changes nothing and does not duplicate anything.
    const preview2 = envB.manager.previewRestore(backupFile, 'merge')
    expect(preview2.ok).toBe(true)
    expect(preview2.counts.songsAdded).toBe(0)
    expect(preview2.counts.songsUpdated).toBe(0)
    expect(preview2.counts.songsUnchanged).toBe(3)
    expect(preview2.counts.favouritesAdded).toBe(0)
    expect(preview2.counts.lyricsAdded).toBe(0)
    expect(preview2.counts.metadataUpdated).toBe(0)
    expect(preview2.counts.playlistsAdded).toBe(0)
    expect(preview2.counts.playlistsUpdated).toBe(0)
    expect(preview2.counts.playlistTracksAdded).toBe(0)
    expect(preview2.counts.foldersAdded).toBe(0)
    expect(preview2.counts.historyAdded).toBe(0)
    expect(preview2.counts.coversRestored).toBe(0)
    expect(preview2.counts.missingFiles).toBe(0)
    const res2 = await envB.manager.restoreBackup(backupFile, 'merge')
    expect(res2.ok, res2.error).toBe(true)
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(4)
    expect(activePlaylists(envB.db)).toHaveLength(3)
    expect(envB.db.all('SELECT * FROM playlist_songs')).toHaveLength(5)
    expect(envB.db.all('SELECT * FROM history')).toHaveLength(3)
    expect(playlistSongIds(envB.db, shared.id)).toEqual([aLocal, x, bLocal])
  })

  it('replace restores conflicts exactly and removes data that is not in the backup', async () => {
    const envA = await makeEnv('replace-src')
    const fileA = writeTrack(envA, 'A.wav', 'RIFF-A')
    const a = seedSong(envA.db, 1, { path: fileA, title: 'Backup Title', favorite: false, lyrics: null, playCount: 2, updatedAt: 5000, addedAt: 1000 })
    const pl = seedPlaylist(envA.db, 'Backup List', [a], { syncId: 'sync-backup-list' })
    seedHistory(envA.db, a, 1000, 20, 'hist-b')
    envA.settings.update({
      theme: 'ocean',
      lastTrackId: a,
      lastPosition: 5,
      recentQueues: [{ playlistId: pl, name: 'Backup List', songIds: [a], at: 77 }]
    })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)
    const backupFile = created.path!

    const envB = await makeEnv('replace-dst')
    const fileX = writeTrack(envB, 'extra.wav', 'RIFF-X')
    const aLocal = seedSong(envB.db, 11, {
      path: fileA,
      title: 'Local Newer Title',
      favorite: true,
      lyrics: 'Local lyrics',
      lyricsSynced: true,
      playCount: 9,
      updatedAt: 8000,
      addedAt: 500
    })
    const x = seedSong(envB.db, 12, { path: fileX, title: 'Local Extra', favorite: true, playCount: 3 })
    seedPlaylist(envB.db, 'Local List', [aLocal, x], { syncId: 'sync-local' })
    seedHistory(envB.db, aLocal, 4000, 50, 'hist-local-1')
    seedHistory(envB.db, x, 4500, 25, 'hist-local-2')
    envB.settings.update({ theme: 'ember', volume: 0.9 })

    const preview = envB.manager.previewRestore(backupFile, 'replace')
    expect(preview.ok).toBe(true)
    expect(preview.counts.songsAdded).toBe(0)
    expect(preview.counts.songsUpdated).toBe(1)
    expect(preview.counts.favouritesRemoved).toBe(1)
    expect(preview.counts.favouritesAdded).toBe(0)
    expect(preview.counts.lyricsAdded).toBe(0)
    expect(preview.counts.metadataUpdated).toBe(1)
    expect(preview.counts.playlistsAdded).toBe(1)
    expect(preview.counts.playlistsRemoved).toBe(1)
    expect(preview.counts.historyAdded).toBe(1)
    expect(preview.counts.historyReplaced).toBe(2)
    expect(preview.counts.settingsReplaced).toBe(true)

    const res = await envB.manager.restoreBackup(backupFile, 'replace')
    expect(res.ok, res.error).toBe(true)
    expect(res.counts).toEqual(preview.counts)
    const after = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE id = ?', [aLocal])!
    expect(after.title).toBe('Backup Title')
    expect(after.favorite).toBe(0)
    expect(after.lyrics).toBeNull()
    expect(after.lyrics_synced).toBe(0)
    expect(after.play_count).toBe(2)
    expect(after.updated_at).toBe(5000)
    expect(after.added_at).toBe(1000)
    const extra = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE id = ?', [x])!
    expect(extra.title).toBe('Local Extra')
    expect(extra.favorite).toBe(1)
    expect(extra.play_count).toBe(0)
    expect(extra.last_played_at).toBeNull()
    expect(activePlaylists(envB.db).map((p) => p.name)).toEqual(['Backup List'])
    const historyRows = envB.db.all<{ sync_id: string | null; song_id: number }>('SELECT sync_id, song_id FROM history')
    expect(historyRows).toEqual([{ sync_id: 'hist-b', song_id: aLocal }])
    const fresh = envB.settings.current
    expect(fresh.theme).toBe('ocean')
    expect(fresh.backupDir).toBe(envB.backupDir)
    expect(fresh.lastTrackId).toBe(aLocal)
    expect(fresh.lastPosition).toBe(5)
    const backupList = activePlaylists(envB.db)[0]
    expect(fresh.recentQueues).toEqual([{ playlistId: backupList.id, name: 'Backup List', songIds: [aLocal], at: 77 }])
    expect(envB.db.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [x])?.title).toBe('Local Extra')
  })
})

describe('Phase 5 missing files and optional music files', () => {
  it('keeps library entries for missing music files and marks them as missing', async () => {
    const envA = await makeEnv('missing-src')
    const fileA = writeTrack(envA, 'Gone.wav', 'RIFF-GONE')
    const a = seedSong(envA.db, 1, { path: fileA, title: 'Gone Song', favorite: true, lyrics: 'still here' })
    const p = seedSong(envA.db, 2, { source: 'platform', platform: 'spotify', externalId: 'sp-missing', title: 'Online Only', streamOnly: true })
    const folder = seedFolder(envA.db, 'Folder')
    const pl = seedPlaylist(envA.db, 'Has Missing', [a, p], { syncId: 'sync-missing', folderId: folder })
    seedHistory(envA.db, a, 1000, 30, 'hist-gone')
    envA.settings.update({ recentQueues: [{ playlistId: pl, name: 'Has Missing', songIds: [a, p], at: 10 }] })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)
    const backupFile = created.path!

    // The file disappears (another PC or a removed drive).
    rmSync(fileA)

    const envB = await makeEnv('missing-dst')
    const preview = envB.manager.previewRestore(backupFile, 'replace')
    expect(preview.ok).toBe(true)
    expect(preview.counts.songsAdded).toBe(2)
    expect(preview.counts.missingFiles).toBe(1)
    expect(preview.warnings.join(' ')).toMatch(/not on this PC/i)

    const res = await envB.manager.restoreBackup(backupFile, 'replace')
    expect(res.ok, res.error).toBe(true)
    expect(res.counts.missingFiles).toBe(1)
    expect(res.warnings.join(' ')).toMatch(/marked as missing/i)
    expect(res.recoveryPath && existsSync(res.recoveryPath)).toBe(true)

    const restoredA = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE path = ?', [fileA])!
    expect(restoredA.title).toBe('Gone Song')
    expect(restoredA.missing).toBe(1)
    expect(restoredA.favorite).toBe(1)
    expect(restoredA.lyrics).toBe('still here')
    const restoredP = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE platform = ?', ['spotify'])!
    expect(restoredP.missing).toBe(0)
    const playlist = activePlaylists(envB.db)[0]
    expect(playlist.name).toBe('Has Missing')
    expect(playlistSongIds(envB.db, playlist.id)).toEqual([Number(restoredA.id), Number(restoredP.id)])
    expect(envB.db.all('SELECT * FROM history')).toHaveLength(1)
    expect(envB.settings.current.recentQueues[0]).toMatchObject({ playlistId: playlist.id, name: 'Has Missing' })
    expect(envB.settings.current.recentQueues[0].songIds).toEqual([Number(restoredA.id), Number(restoredP.id)])

    // A merge into the source database also flags an existing song whose file vanished.
    const envC = await makeEnv('missing-merge')
    const fileC = writeTrack(envC, 'C.wav', 'RIFF-C')
    const c = seedSong(envC.db, 1, { path: fileC, title: 'C Song' })
    seedPlaylist(envC.db, 'C List', [c], { syncId: 'sync-c' })
    const made = envC.manager.createBackup()
    expect(made.ok).toBe(true)
    rmSync(fileC)
    const mergePreview = envC.manager.previewRestore(made.path!, 'merge')
    expect(mergePreview.counts.songsUpdated).toBe(1)
    expect(mergePreview.counts.missingFiles).toBe(1)
    const merged = await envC.manager.restoreBackup(made.path!, 'merge')
    expect(merged.ok).toBe(true)
    expect(envC.db.get<{ missing: number; title: string }>('SELECT missing, title FROM songs WHERE id = ?', [c])).toEqual({ missing: 1, title: 'C Song' })
    expect(envC.db.all('SELECT * FROM songs')).toHaveLength(1)
  })

  it('offers optional music file backup (off by default) and restores missing files safely', async () => {
    const envA = await makeEnv('music-src')
    const fileA = writeTrack(envA, 'A.wav', 'RIFF-ALPHA-MUSIC-BYTES')
    const fileB = writeTrack(envA, 'B.wav', 'RIFF-BETA-MUSIC-BYTES')
    const a = seedSong(envA.db, 1, { path: fileA, title: 'Alpha' })
    seedSong(envA.db, 2, { path: fileB, title: 'Beta' })
    seedPlaylist(envA.db, 'Songs', [a], { syncId: 'sync-songs' })

    const plain = envA.manager.createBackup()
    expect(plain.ok).toBe(true)
    const plainEnvelope = readBackup(plain.path!)
    expect(plainEnvelope.manifest.includesMusicFiles).toBe(false)
    expect(plainEnvelope.manifest.categories).not.toContain('musicFiles')
    expect(plainEnvelope.manifest.counts.musicFiles).toBe(0)
    expect(plainEnvelope.payload.musicFiles).toBeUndefined()
    expect(existsSync(backupMusicDir(plain.path!))).toBe(false)

    const withMusic = envA.manager.createBackup({ includeMusic: true })
    expect(withMusic.ok, withMusic.error).toBe(true)
    const musicFile = withMusic.path!
    const sidecar = backupMusicDir(musicFile)
    expect(existsSync(sidecar)).toBe(true)
    expect(withMusic.summary?.includesMusicFiles).toBe(true)
    const envelope = readBackup(musicFile)
    expect(envelope.manifest.includesMusicFiles).toBe(true)
    expect(envelope.manifest.categories).toContain('musicFiles')
    expect(envelope.manifest.counts.musicFiles).toBe(2)
    expect(envelope.payload.musicFiles).toHaveLength(2)
    const mfA = envelope.payload.musicFiles!.find((m) => m.songKey === keyForPath(fileA))!
    expect(mfA.originalPath).toBe(fileA)
    expect(mfA.sha256).toBe(sha256('RIFF-ALPHA-MUSIC-BYTES'))
    expect(mfA.size).toBe(Buffer.byteLength('RIFF-ALPHA-MUSIC-BYTES'))
    expect(readFileSync(join(sidecar, mfA.file), 'utf8')).toBe('RIFF-ALPHA-MUSIC-BYTES')
    expect(envA.manager.inspectBackup(musicFile)).toMatchObject({ ok: true, musicFilesAvailable: 2, musicFilesMissing: 0 })

    // Delete one music file, then restore: the backup puts it back at its original path.
    rmSync(fileA)
    const envB = await makeEnv('music-dst')
    const preview = envB.manager.previewRestore(musicFile, 'replace')
    expect(preview.ok).toBe(true)
    expect(preview.counts.musicFilesRestored).toBe(1)
    expect(preview.counts.missingFiles).toBe(0)
    const res = await envB.manager.restoreBackup(musicFile, 'replace')
    expect(res.ok, res.error).toBe(true)
    expect(res.counts.musicFilesRestored).toBe(1)
    expect(res.counts.missingFiles).toBe(0)
    expect(readFileSync(fileA, 'utf8')).toBe('RIFF-ALPHA-MUSIC-BYTES')
    const restoredA = envB.db.get<Record<string, unknown>>('SELECT * FROM songs WHERE path = ?', [fileA])!
    expect(restoredA.missing).toBe(0)
    // Existing files are never overwritten.
    expect(readFileSync(fileB, 'utf8')).toBe('RIFF-BETA-MUSIC-BYTES')

    // Tampered music file: checksum mismatch is reported and the file is not restored.
    rmSync(fileA)
    const tamperedPath = join(envA.backupDir, 'Tampered-Music.auralis-backup')
    copyFileSync(musicFile, tamperedPath)
    cpSync(sidecar, backupMusicDir(tamperedPath), { recursive: true })
    const tamperedSidecar = backupMusicDir(tamperedPath)
    const tamperedFile = join(tamperedSidecar, mfA.file)
    const bytes = readFileSync(tamperedFile)
    bytes[0] = bytes[0] ^ 0xff
    writeFileSync(tamperedFile, bytes)
    const envC = await makeEnv('music-tampered')
    mkdirSync(envC.backupDir, { recursive: true })
    const tamperedCopy = join(envC.backupDir, 'Tampered-Music.auralis-backup')
    copyFileSync(tamperedPath, tamperedCopy)
    cpSync(tamperedSidecar, backupMusicDir(tamperedCopy), { recursive: true })
    // The list and the preview already report the damaged music file, like the restore does.
    const tamperedList = envC.manager.listBackups()
    expect(tamperedList).toHaveLength(1)
    expect(tamperedList[0].musicFilesAvailable).toBe(1)
    expect(tamperedList[0].musicFilesMissing).toBe(1)
    expect(tamperedList[0].warnings.join(' ')).toMatch(/checksum/i)
    const tamperedPreview = envC.manager.previewRestore(tamperedCopy, 'replace')
    expect(tamperedPreview.ok).toBe(true)
    expect(tamperedPreview.counts.musicFilesRestored).toBe(0)
    expect(tamperedPreview.counts.missingFiles).toBe(1)
    expect(tamperedPreview.warnings.join(' ')).toMatch(/checksum/i)
    const tamperedRes = await envC.manager.restoreBackup(tamperedCopy, 'replace')
    expect(tamperedRes.ok, tamperedRes.error).toBe(true)
    expect(tamperedRes.warnings.join(' ')).toMatch(/checksum/i)
    expect(tamperedRes.counts.musicFilesRestored).toBe(0)
    expect(existsSync(fileA)).toBe(false)
    expect(tamperedRes.counts.missingFiles).toBe(1)
    expect(envC.db.get<{ missing: number }>('SELECT missing FROM songs WHERE path = ?', [fileA])?.missing).toBe(1)

    // Missing sidecar folder: library data still restores, with a clear warning.
    const noMusicPath = join(envA.backupDir, 'No-Music-Folder.auralis-backup')
    copyFileSync(musicFile, noMusicPath)
    const inspectedNoMusic = envA.manager.inspectBackup(noMusicPath)
    expect(inspectedNoMusic.ok).toBe(true)
    expect(inspectedNoMusic.musicFilesAvailable).toBe(0)
    expect(inspectedNoMusic.musicFilesMissing).toBe(2)
    expect(inspectedNoMusic.warnings.join(' ')).toMatch(/not in its music folder/i)
    const envD = await makeEnv('music-nofolder')
    const resD = await envD.manager.restoreBackup(noMusicPath, 'replace')
    expect(resD.ok, resD.error).toBe(true)
    expect(resD.warnings.join(' ')).toMatch(/music folder/i)
    expect(envD.db.all('SELECT * FROM songs')).toHaveLength(2)
    expect(envD.db.get<{ missing: number }>('SELECT missing FROM songs WHERE path = ?', [fileA])?.missing).toBe(1)
    void fileB
  })

  it('delete removes the backup and its music folder but refuses files outside the backup folder', async () => {
    const env = await makeEnv('delete')
    const fileA = writeTrack(env, 'A.wav', 'RIFF-A')
    seedSong(env.db, 1, { path: fileA })
    const withMusic = env.manager.createBackup({ includeMusic: true })
    const plain = env.manager.createBackup()
    expect(withMusic.ok && plain.ok).toBe(true)
    expect(existsSync(backupMusicDir(withMusic.path!))).toBe(true)
    const notes = join(env.backupDir, 'notes.txt')
    writeFileSync(notes, 'keep me', 'utf8')
    const outside = join(env.root, 'outside.auralis-backup')
    writeFileSync(outside, 'keep me too', 'utf8')

    const del = env.manager.deleteBackup(withMusic.path!)
    expect(del.ok, del.error).toBe(true)
    expect(existsSync(withMusic.path!)).toBe(false)
    expect(existsSync(backupMusicDir(withMusic.path!))).toBe(false)
    expect(existsSync(notes)).toBe(true)
    expect(existsSync(plain.path!)).toBe(true)
    expect(env.manager.listBackups().map((b) => b.path)).toEqual([plain.path!])

    const delOutside = env.manager.deleteBackup(outside)
    expect(delOutside.ok).toBe(false)
    expect(delOutside.error).toContain('inside the backup folder')
    expect(existsSync(outside)).toBe(true)
    expect(env.manager.deleteBackup(notes).ok).toBe(false)
    expect(env.manager.deleteBackup(join(env.backupDir, 'nope.auralis-backup')).ok).toBe(false)
    expect(env.manager.deleteBackup(plain.path!).ok).toBe(true)
    expect(env.manager.listBackups()).toHaveLength(0)
  })
})

describe('Phase 5 recovery, rollback and safety', () => {
  it('refuses to restore when the recovery backup cannot be created', async () => {
    const envA = await makeEnv('recovery-fail-src')
    seedSong(envA.db, 1, { path: writeTrack(envA, 'A.wav'), title: 'Backup Song' })
    seedPlaylist(envA.db, 'Backup List', [1], { syncId: 'sync-backup' })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)

    const envB = await makeEnv('recovery-fail-dst')
    const song = seedSong(envB.db, 1, { path: writeTrack(envB, 'Local.wav'), title: 'Local Song' })
    seedPlaylist(envB.db, 'Local List', [song], { syncId: 'sync-local' })
    envB.settings.update({ theme: 'ember' })
    // A file where the recovery folder should be makes the recovery backup fail.
    writeFileSync(envB.recovery, 'blocked', 'utf8')

    const res = await envB.manager.restoreBackup(created.path!, 'replace')
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/recovery backup/i)
    expect(res.recoveryPath).toBeNull()
    expect(res.rolledBack).toBe(false)
    expect(readFileSync(envB.recovery, 'utf8')).toBe('blocked')
    expect(envB.settings.current.theme).toBe('ember')
    expect(activePlaylists(envB.db).map((p) => p.name)).toEqual(['Local List'])
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(1)
    expect(envB.db.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [song])?.title).toBe('Local Song')
  })

  it('creates a verified recovery backup before restore, rolls back a failed restore, and the recovery file is restorable', async () => {
    const envA = await makeEnv('rollback-src')
    const fileA = writeTrack(envA, 'A.wav', 'RIFF-A')
    const a = seedSong(envA.db, 1, { path: fileA, title: 'Backup Song', favorite: true })
    const b = seedSong(envA.db, 2, { path: writeTrack(envA, 'B.wav'), title: 'Backup Song 2' })
    const folder = seedFolder(envA.db, 'Backup Folder')
    seedPlaylist(envA.db, 'Backup List', [a, b], { syncId: 'sync-backup', folderId: folder })
    seedHistory(envA.db, a, 1000, 30, 'hist-a')
    seedHistory(envA.db, b, 2000, 40, 'hist-b')
    envA.settings.update({ theme: 'ocean', volume: 0.3 })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)

    const envB = await makeEnv('rollback-dst')
    const fileX = writeTrack(envB, 'X.wav', 'RIFF-X')
    const x = seedSong(envB.db, 1, { path: fileX, title: 'Local Song', favorite: false, playCount: 4 })
    seedPlaylist(envB.db, 'Local List', [x], { syncId: 'sync-local' })
    seedHistory(envB.db, x, 500, 15, 'hist-local')
    envB.settings.update({ theme: 'ember', volume: 0.75, muted: true })

    // Force a SQLite failure halfway through the restore transaction.
    envB.db.exec("CREATE TRIGGER fail_restore BEFORE INSERT ON playlist_songs BEGIN SELECT RAISE(ABORT, 'forced restore failure'); END")
    const failed = await envB.manager.restoreBackup(created.path!, 'replace')
    expect(failed.ok).toBe(false)
    expect(failed.rolledBack).toBe(true)
    expect(failed.error).toMatch(/rolled back/i)
    expect(failed.error).toMatch(/forced restore failure/i)
    expect(failed.recoveryPath && existsSync(failed.recoveryPath)).toBe(true)
    expect(envB.manager.inspectBackup(failed.recoveryPath!).ok).toBe(true)

    // Nothing changed in the database or in memory.
    expect(activePlaylists(envB.db).map((p) => p.name)).toEqual(['Local List'])
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(1)
    expect(envB.db.get<{ title: string; favorite: number; play_count: number }>('SELECT title, favorite, play_count FROM songs WHERE id = ?', [x])).toEqual({ title: 'Local Song', favorite: 0, play_count: 4 })
    expect(envB.db.all('SELECT * FROM history')).toHaveLength(1)
    expect(envB.db.all('SELECT * FROM playlist_songs')).toHaveLength(1)
    expect(envB.db.all('SELECT * FROM playlist_folders')).toHaveLength(0)
    expect(envB.settings.current.theme).toBe('ember')
    expect(envB.settings.current.volume).toBeCloseTo(0.75)
    expect(loadSettings(envB.db, envB.savedMusicDir).theme).toBe('ember')

    // The recovery backup holds the pre-restore state.
    const recovery = readBackup(failed.recoveryPath!)
    expect(recovery.payload.playlists.map((p) => p.name)).toEqual(['Local List'])
    expect(recovery.payload.settings.theme).toBe('ember')
    expect(recovery.payload.songs[0].title).toBe('Local Song')

    // Remove the fault and retry: the restore now succeeds.
    envB.db.exec('DROP TRIGGER fail_restore')
    const ok = await envB.manager.restoreBackup(created.path!, 'replace')
    expect(ok.ok, ok.error).toBe(true)
    expect(activePlaylists(envB.db).map((p) => p.name)).toEqual(['Backup List'])
    expect(envB.settings.current.theme).toBe('ocean')
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(3)

    // The recovery backup is a normal, restorable backup: it brings the old state back.
    const recovered = await envB.manager.restoreBackup(failed.recoveryPath!, 'replace')
    expect(recovered.ok, recovered.error).toBe(true)
    expect(recovered.recoveryPath && existsSync(recovered.recoveryPath)).toBe(true)
    expect(activePlaylists(envB.db).map((p) => p.name)).toEqual(['Local List'])
    expect(envB.settings.current.theme).toBe('ember')
    expect(envB.db.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [x])?.title).toBe('Local Song')
    expect(envB.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM history')?.n).toBe(1)
  })
})

describe('Phase 5 compatibility and settings safety', () => {
  it('works with legacy settings rows and sanitizes invalid settings in a restore', async () => {
    // Legacy settings row without backup keys or Phase 4 keys.
    const root = mkdtempSync(join(tmpdir(), 'auralis-backup-legacy-'))
    const covers = join(root, 'covers')
    const musicDir = join(root, 'music')
    const savedMusicDir = join(root, 'saved-music')
    mkdirSync(covers, { recursive: true })
    mkdirSync(musicDir, { recursive: true })
    mkdirSync(savedMusicDir, { recursive: true })
    const db = await openDb(join(root, 'auralis.db'))
    cleanups.push(() => {
      db.close()
      rmSync(root, { recursive: true, force: true })
    })
    const fileA = join(musicDir, 'Legacy.wav')
    writeFileSync(fileA, 'RIFF-LEGACY')
    const song = seedSong(db, 1, { path: fileA, title: 'Legacy Song' })
    seedPlaylist(db, 'Legacy List', [song], { syncId: 'sync-legacy' })
    db.run("INSERT INTO settings (key, value) VALUES ('app', ?)", [
      JSON.stringify({ theme: 'ember', volume: 0.3, eqBands: [2, 1, 0, 0, 0, 0, 0, 0, 0, 0], eqPreset: 'Custom' })
    ])
    const settings = new SettingStore(db, savedMusicDir)
    expect(settings.current.theme).toBe('ember')
    expect(settings.current.backupIncludeMusic).toBe(false)
    expect(settings.current.backupDir).toBe(join(savedMusicDir, '..', 'Auralis Backups'))
    expect(settings.current.shortcuts.toggle).toBe('Space')
    const backupDir = join(root, 'backups')
    settings.update({ backupDir })
    const manager = new BackupManager(db, settings, covers, join(root, 'recovery'), '1.1.0')
    const created = manager.createBackup()
    expect(created.ok, created.error).toBe(true)
    const envelope = readBackup(created.path!)
    expect(envelope.payload.settings.theme).toBe('ember')
    expect(envelope.payload.settings.backupIncludeMusic).toBe(false)
    expect(typeof envelope.payload.settings.shortcuts).toBe('object')

    const envB = await makeEnv('legacy-dst')
    const res = await envB.manager.restoreBackup(created.path!, 'replace')
    expect(res.ok, res.error).toBe(true)
    const fresh = envB.settings.current
    expect(fresh.theme).toBe('ember')
    expect(fresh.volume).toBeCloseTo(0.3)
    expect(fresh.eqBands).toEqual([2, 1, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(fresh.eqPreset).toBe('Custom')
    expect(fresh.backupIncludeMusic).toBe(false)
    expect(fresh.backupDir).toBe(envB.backupDir)
    expect(fresh.shortcuts.toggle).toBe('Space')
    expect(envB.db.get<{ title: string }>('SELECT title FROM songs WHERE path = ?', [fileA])?.title).toBe('Legacy Song')
    expect(activePlaylists(envB.db).map((p) => p.name)).toEqual(['Legacy List'])

    // A valid backup with invalid settings values is sanitized on restore, never stored raw.
    const bad = cloneBackup(envelope)
    bad.payload.settings = {
      theme: 'neon',
      accent: 'not-a-colour',
      volume: 99,
      muted: 'yes',
      shortcuts: { mute: 'not-a-combo' },
      libraryFolders: ['C:/Music', 5, ''],
      visualizerStyle: 'spiral',
      audioOutput: ''
    }
    rehash(bad)
    mkdirSync(envB.backupDir, { recursive: true })
    const badFile = join(envB.backupDir, 'Bad-Settings.auralis-backup')
    writeBackupFile(badFile, bad)
    expect(envB.manager.inspectBackup(badFile).ok).toBe(true)
    const badRes = await envB.manager.restoreBackup(badFile, 'replace')
    expect(badRes.ok, badRes.error).toBe(true)
    const clean = envB.settings.current
    expect(clean.theme).toBe('midnight')
    expect(clean.accent).toBe('#8b5cf6')
    expect(clean.volume).toBe(1)
    expect(clean.muted).toBe(false)
    expect(clean.shortcuts.mute).toBe('M')
    expect(clean.libraryFolders).toEqual(['C:/Music'])
    expect(clean.visualizerStyle).toBe('bars')
    expect(clean.audioOutput).toBe('default')
    expect(clean.backupDir).toBe(envB.backupDir)
  })

  it('opens, backs up and restores a migrated 1.1.0 (v1) database without losing data', async () => {
    const root = mkdtempSync(join(tmpdir(), 'auralis-backup-v1-'))
    const covers = join(root, 'covers')
    const musicDir = join(root, 'music')
    mkdirSync(covers, { recursive: true })
    mkdirSync(musicDir, { recursive: true })
    const dbFile = join(root, 'legacy-v1.db')
    const first = await openDb(dbFile)
    const fileA = join(musicDir, 'V1.wav')
    writeFileSync(fileA, 'RIFF-V1')
    const song = seedSong(first, 1, { path: fileA, title: 'V1 Song', favorite: true, lyrics: '[00:01.00] Old lyric', lyricsSynced: true })
    seedPlaylist(first, 'V1 List', [song])
    seedHistory(first, song, 100, 30, 'hist-v1')
    first.close()

    // Rewrite the file into the v1 shape: no playlist_folders table, no folder columns.
    const { default: initSqlJs } = await import('sql.js')
    const { createRequire } = await import('node:module')
    const req = createRequire(import.meta.url)
    const SQL = await initSqlJs({ wasmBinary: readFileSync(req.resolve('sql.js/dist/sql-wasm.wasm')) as unknown as ArrayBuffer })
    const raw = new SQL.Database(readFileSync(dbFile))
    raw.exec('DROP TABLE playlist_folders')
    raw.exec('CREATE TABLE playlists_v1 AS SELECT id, name, description, cover_path, cover_url, created_at, updated_at, source, platform, external_url, sync_id, deleted FROM playlists')
    raw.exec('DROP TABLE playlists')
    raw.exec('ALTER TABLE playlists_v1 RENAME TO playlists')
    raw.exec('PRAGMA user_version = 1')
    writeFileSync(dbFile, Buffer.from(raw.export()))
    raw.close()

    const opened = await openDbDetailed(dbFile)
    expect(opened.backupPath && existsSync(opened.backupPath)).toBe(true)
    const db = opened.db
    cleanups.push(() => {
      db.close()
      rmSync(root, { recursive: true, force: true })
    })
    const settings = new SettingStore(db, join(root, 'saved-music'))
    settings.update({ backupDir: join(root, 'backups') })
    const manager = new BackupManager(db, settings, covers, join(root, 'recovery'), '1.1.0')
    const created = manager.createBackup()
    expect(created.ok, created.error).toBe(true)
    expect(created.summary?.valid).toBe(true)
    const envelope = readBackup(created.path!)
    expect(envelope.manifest.schemaVersion).toBe(SCHEMA_VERSION)
    expect(envelope.payload.songs).toHaveLength(1)
    expect(envelope.payload.songs[0]).toMatchObject({ title: 'V1 Song', favorite: true, lyrics: '[00:01.00] Old lyric', lyricsSynced: true })
    expect(envelope.payload.playlists[0].name).toBe('V1 List')
    expect(envelope.payload.playlists[0].tracks).toHaveLength(1)
    expect(envelope.payload.history).toHaveLength(1)

    const envB = await makeEnv('v1-dst')
    const restored = await envB.manager.restoreBackup(created.path!, 'replace')
    expect(restored.ok, restored.error).toBe(true)
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(1)
    expect(envB.db.get<{ title: string; favorite: number }>('SELECT title, favorite FROM songs WHERE path = ?', [fileA])).toEqual({ title: 'V1 Song', favorite: 1 })
    expect(activePlaylists(envB.db).map((p) => p.name)).toEqual(['V1 List'])
    expect(envB.db.all('SELECT * FROM history')).toHaveLength(1)
  })

  it('returns a clear error for invalid restore modes and non-backup paths', async () => {
    const env = await makeEnv('bad-input')
    const file = join(env.root, 'not-a-backup.txt')
    writeFileSync(file, 'hello', 'utf8')
    const badPath = await env.manager.restoreBackup(file, 'merge')
    expect(badPath.ok).toBe(false)
    expect(badPath.error).toContain('.auralis-backup')
    expect(badPath.recoveryPath).toBeNull()
    const badMode = await env.manager.restoreBackup(file, 'overwrite' as never)
    expect(badMode.ok).toBe(false)
    expect(badMode.error).toContain('mode')
    const previewBadMode = env.manager.previewRestore(file, 'overwrite' as never)
    expect(previewBadMode.ok).toBe(false)
    expect(previewBadMode.counts).toEqual(emptyRestoreCounts())
    const missingFile = await env.manager.restoreBackup(join(env.backupDir, 'missing.auralis-backup'), 'replace')
    expect(missingFile.ok).toBe(false)
    expect(missingFile.error).toContain('not found')
    expect(statSync(file).size).toBe(5)
  })
})

describe('Phase 5 hardening and safety', () => {
  it('rejects a backup whose music file path does not match its track', async () => {
    const envA = await makeEnv('bind-src')
    const fileA = writeTrack(envA, 'Bound.wav', 'RIFF-BOUND')
    seedSong(envA.db, 1, { path: fileA, title: 'Bound' })
    const withMusic = envA.manager.createBackup({ includeMusic: true })
    expect(withMusic.ok, withMusic.error).toBe(true)
    const evil = cloneBackup(readBackup(withMusic.path!))
    const outside = join(envA.root, 'outside', 'escaped.wav')
    evil.payload.musicFiles![0].originalPath = outside
    rehash(evil)
    expect(validateBackupFile(evil).ok).toBe(false)
    expect(validateBackupFile(evil).error).toMatch(/does not match its library track/i)
    const evilPath = join(envA.backupDir, 'Evil-Path.auralis-backup')
    writeBackupFile(evilPath, evil)
    cpSync(backupMusicDir(withMusic.path!), backupMusicDir(evilPath), { recursive: true })

    const envB = await makeEnv('bind-dst')
    expect(envB.manager.inspectBackup(evilPath).ok).toBe(false)
    const res = await envB.manager.restoreBackup(evilPath, 'replace')
    expect(res.ok).toBe(false)
    expect(res.recoveryPath).toBeNull()
    expect(existsSync(outside)).toBe(false)
    expect(existsSync(join(envA.root, 'outside'))).toBe(false)
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(0)
  })

  it('fails backup creation cleanly when the library cannot make a valid backup', async () => {
    const env = await makeEnv('invalid-create')
    // Two paths that normalise to the same portable song key make the payload invalid.
    seedSong(env.db, 1, { path: 'D:/Lib/Dup.wav', title: 'Duplicate One' })
    seedSong(env.db, 2, { path: 'd:\\lib\\dup.wav', title: 'Duplicate Two' })
    const res = env.manager.createBackup({ includeMusic: true })
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/could not create a valid backup/i)
    expect(env.manager.listBackups()).toHaveLength(0)
    expect(readdirSync(env.backupDir)).toEqual([])
  })

  it('revives tombstoned playlists on merge and replace so sync ids stay unique', async () => {
    const envA = await makeEnv('tomb-src')
    const fileA = writeTrack(envA, 'A.wav')
    const a = seedSong(envA.db, 1, { path: fileA, title: 'Alpha' })
    seedPlaylist(envA.db, 'Keep Me', [a], { syncId: 'sync-keep' })
    seedPlaylist(envA.db, 'Drop Me', [a], { syncId: 'sync-drop' })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)

    // Merge into a library where both playlists were deleted (tombstones remain).
    const envB = await makeEnv('tomb-merge')
    const aB = seedSong(envB.db, 1, { path: fileA, title: 'Alpha' })
    const oldKeep = seedPlaylist(envB.db, 'Keep Me', [aB], { syncId: 'sync-keep' })
    const oldDrop = seedPlaylist(envB.db, 'Drop Me', [aB], { syncId: 'sync-drop' })
    envB.db.run('UPDATE playlists SET deleted = 1, updated_at = ? WHERE id IN (?, ?)', [9_000_000, oldKeep, oldDrop])
    envB.db.run('DELETE FROM playlist_songs WHERE playlist_id IN (?, ?)', [oldKeep, oldDrop])
    const merged = await envB.manager.restoreBackup(created.path!, 'merge')
    expect(merged.ok, merged.error).toBe(true)
    expect(activePlaylists(envB.db).map((p) => p.name).sort()).toEqual(['Drop Me', 'Keep Me'])
    expect(activePlaylists(envB.db).find((p) => p.name === 'Keep Me')?.id).toBe(oldKeep)
    const rowsB = envB.db.all<{ sync_id: string | null; deleted: number; updated_at: number }>('SELECT sync_id, deleted, updated_at FROM playlists')
    expect(rowsB).toHaveLength(2)
    expect(rowsB.find((p) => p.sync_id === 'sync-keep')?.updated_at).toBeGreaterThan(9_000_000)
    expect(playlistSongIds(envB.db, oldKeep)).toEqual([aB])
    expect(playlistSongIds(envB.db, oldDrop)).toEqual([aB])

    // Replace: local-only playlists become tombstones instead of vanishing, and restore
    // revives the row that already owns the backup playlist's sync id.
    const envC = await makeEnv('tomb-replace')
    const c = seedSong(envC.db, 1, { path: fileA, title: 'Alpha' })
    seedPlaylist(envC.db, 'Local Only', [c], { syncId: 'sync-local-only' })
    const cKeep = seedPlaylist(envC.db, 'Keep Me', [c], { syncId: 'sync-keep' })
    const replaced = await envC.manager.restoreBackup(created.path!, 'replace')
    expect(replaced.ok, replaced.error).toBe(true)
    expect(activePlaylists(envC.db).map((p) => p.name).sort()).toEqual(['Drop Me', 'Keep Me'])
    expect(activePlaylists(envC.db).find((p) => p.name === 'Keep Me')?.id).toBe(cKeep)
    const rowsC = envC.db.all<{ sync_id: string | null; deleted: number }>('SELECT sync_id, deleted FROM playlists')
    expect(rowsC.filter((p) => p.sync_id === 'sync-local-only')).toEqual([{ sync_id: 'sync-local-only', deleted: 1 }])
    expect(rowsC).toHaveLength(3)
    expect(envC.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM playlist_songs')?.n).toBe(2)

    // A second replace revives the rows again without duplicate sync ids.
    const again = await envC.manager.restoreBackup(created.path!, 'replace')
    expect(again.ok, again.error).toBe(true)
    expect(activePlaylists(envC.db).map((p) => p.name).sort()).toEqual(['Drop Me', 'Keep Me'])
    expect(envC.db.all<{ sync_id: string | null }>('SELECT sync_id FROM playlists').map((p) => p.sync_id).sort()).toEqual(['sync-drop', 'sync-keep', 'sync-local-only'])
    expect(envC.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM playlist_songs')?.n).toBe(2)
  })

  it('removes newly written covers and music files when the restore transaction rolls back', async () => {
    const envA = await makeEnv('rollback-files-src')
    const fileA = writeTrack(envA, 'A.wav', 'RIFF-ROLLBACK-FILE')
    const cover = makeCover(envA, 'art.png')
    const a = seedSong(envA.db, 1, { path: fileA, coverPath: cover, title: 'With Art' })
    seedPlaylist(envA.db, 'List', [a], { syncId: 'sync-list' })
    const created = envA.manager.createBackup({ includeMusic: true })
    expect(created.ok, created.error).toBe(true)
    // The original music file is gone, so the restore writes it back before the database step.
    rmSync(fileA)

    const envB = await makeEnv('rollback-files-dst')
    envB.settings.update({ theme: 'ember' })
    envB.db.exec("CREATE TRIGGER fail_restore BEFORE INSERT ON playlist_songs BEGIN SELECT RAISE(ABORT, 'forced restore failure'); END")
    const failed = await envB.manager.restoreBackup(created.path!, 'replace')
    expect(failed.ok).toBe(false)
    expect(failed.rolledBack).toBe(true)
    expect(failed.error).toMatch(/forced restore failure/i)
    expect(existsSync(join(envB.covers, 'art.png'))).toBe(false)
    expect(existsSync(fileA)).toBe(false)
    expect(envB.settings.current.theme).toBe('ember')
    expect(activePlaylists(envB.db)).toHaveLength(0)
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(0)
    expect(failed.recoveryPath && envB.manager.inspectBackup(failed.recoveryPath).ok).toBe(true)
  })

  it('keeps the local signed-in profile when settings are replaced', async () => {
    const envA = await makeEnv('profile-src')
    envA.settings.update({ theme: 'ocean' })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)
    const envB = await makeEnv('profile-dst')
    envB.settings.update({ activeProfileId: 77, theme: 'ember' })
    const res = await envB.manager.restoreBackup(created.path!, 'replace')
    expect(res.ok, res.error).toBe(true)
    expect(envB.settings.current.activeProfileId).toBe(77)
    expect(envB.settings.current.theme).toBe('ocean')
    expect(loadSettings(envB.db, envB.savedMusicDir).activeProfileId).toBe(77)
  })

  it('does not offer a recovery backup that fails verification', async () => {
    const envA = await makeEnv('recovery-verify-src')
    seedSong(envA.db, 1, { path: writeTrack(envA, 'A.wav'), title: 'Backup Song' })
    const created = envA.manager.createBackup()
    expect(created.ok).toBe(true)
    const envB = await makeEnv('recovery-verify-dst')
    // Duplicate portable keys make the current state impossible to save as a valid recovery backup.
    seedSong(envB.db, 1, { path: 'D:/Lib/Same.wav', title: 'One' })
    seedSong(envB.db, 2, { path: 'd:\\lib\\same.wav', title: 'Two' })
    envB.settings.update({ theme: 'ember' })
    const res = await envB.manager.restoreBackup(created.path!, 'replace')
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/recovery backup/i)
    expect(res.recoveryPath).toBeNull()
    expect(res.rolledBack).toBe(false)
    expect(envB.settings.current.theme).toBe('ember')
    expect(envB.db.all('SELECT * FROM songs')).toHaveLength(2)
    expect(readdirSync(envB.recovery)).toEqual([])
  })
})

describe('Phase 6 restore path protection', () => {
  const roots = {
    windows: 'C:\\Windows',
    programFiles: 'C:\\Program Files',
    programFilesX86: 'C:\\Program Files (x86)',
    programData: 'C:\\ProgramData',
    appData: 'C:\\Users\\Me\\AppData\\Roaming',
    localAppData: 'C:\\Users\\Me\\AppData\\Local'
  }

  it('marks system folders, startup folders and relative paths as protected', () => {
    expect(isProtectedRestorePath('C:\\Windows\\System32\\evil.wav', roots)).toBe(true)
    expect(isProtectedRestorePath('C:\\Windows\\Media\\tone.wav', roots)).toBe(true)
    expect(isProtectedRestorePath('C:\\Program Files\\Auralis\\evil.wav', roots)).toBe(true)
    expect(isProtectedRestorePath('C:\\Program Files (x86)\\Vendor\\evil.wav', roots)).toBe(true)
    expect(isProtectedRestorePath('C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\StartUp\\evil.wav', roots)).toBe(true)
    expect(isProtectedRestorePath('C:\\Users\\Me\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\evil.wav', roots)).toBe(true)
    expect(isProtectedRestorePath('C:\\Users\\Me\\AppData\\Local\\Microsoft\\Windows\\evil.wav', roots)).toBe(true)
    expect(isProtectedRestorePath('Music\\Song.wav', roots)).toBe(true)
    expect(isProtectedRestorePath('', roots)).toBe(true)
    expect(isProtectedRestorePath('C:\\Users\\Me\\Music\\Song.wav', roots)).toBe(false)
    expect(isProtectedRestorePath('D:\\Library\\Song.flac', roots)).toBe(false)
    expect(isProtectedRestorePath('C:\\Windows10\\Song.wav', roots)).toBe(false)
  })

  it('skips restoring a music file that targets a system folder and warns instead', async () => {
    const envA = await makeEnv('protect-src')
    const fakeWindows = join(envA.root, 'FakeWindows')
    const systemDir = join(fakeWindows, 'System32')
    const systemTarget = join(systemDir, 'evil.wav')
    mkdirSync(systemDir, { recursive: true })
    writeFileSync(systemTarget, 'RIFF-PROTECTED')
    seedSong(envA.db, 1, { path: systemTarget, title: 'Protected' })
    const created = envA.manager.createBackup({ includeMusic: true })
    expect(created.ok, created.error).toBe(true)
    rmSync(systemTarget)

    const envB = await makeEnv('protect-dst')
    const previous = process.env.SystemRoot
    process.env.SystemRoot = fakeWindows
    try {
      const res = await envB.manager.restoreBackup(created.path!, 'replace')
      expect(res.ok, res.error).toBe(true)
      expect(res.counts.musicFilesRestored).toBe(0)
      expect(res.warnings.some((w) => /protected system location/i.test(w))).toBe(true)
      expect(existsSync(systemTarget)).toBe(false)
      const row = envB.db.get<{ path: string }>('SELECT path FROM songs WHERE title = ?', ['Protected'])
      expect(row?.path).toBe(systemTarget)
    } finally {
      if (previous === undefined) delete process.env.SystemRoot
      else process.env.SystemRoot = previous
    }
  })
})
