import initSqlJs, { type Database } from 'sql.js'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, unlinkSync, copyFileSync } from 'node:fs'
import { dirname } from 'node:path'

const nodeRequire = createRequire(import.meta.url)

export type Param = string | number | null | Uint8Array

/** Schema version written to PRAGMA user_version. v1 = 1.1.0 schema, v2 = 1.2.0 schema. */
export const SCHEMA_VERSION = 2

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  artist TEXT NOT NULL DEFAULT '',
  album TEXT NOT NULL DEFAULT '',
  album_artist TEXT NOT NULL DEFAULT '',
  genre TEXT NOT NULL DEFAULT '',
  year INTEGER,
  track_no INTEGER,
  disc_no INTEGER,
  duration REAL NOT NULL DEFAULT 0,
  bitrate INTEGER,
  sample_rate INTEGER,
  codec TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  cover_path TEXT,
  cover_url TEXT,
  lyrics TEXT,
  lyrics_synced INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  play_count INTEGER NOT NULL DEFAULT 0,
  last_played_at INTEGER,
  favorite INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'local',
  platform TEXT,
  external_id TEXT,
  external_url TEXT,
  stream_only INTEGER NOT NULL DEFAULT 0,
  missing INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_songs_path ON songs(path) WHERE path <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_songs_external ON songs(platform, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS playlists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_path TEXT,
  cover_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'local',
  platform TEXT,
  external_url TEXT,
  sync_id TEXT,
  deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS playlist_songs (
  playlist_id INTEGER NOT NULL,
  song_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, song_id)
);
CREATE INDEX IF NOT EXISTS idx_playlist_songs_pos ON playlist_songs(playlist_id, position);

CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id INTEGER NOT NULL,
  played_at INTEGER NOT NULL,
  duration_played REAL NOT NULL DEFAULT 0,
  sync_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_history_played ON history(played_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  username_lc TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  email_lc TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  avatar_path TEXT,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  recovery_hash TEXT NOT NULL,
  recovery_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL,
  device_name TEXT NOT NULL DEFAULT 'Windows PC',
  remember INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_accounts (
  platform TEXT PRIMARY KEY,
  account_id TEXT,
  display_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  access_token TEXT NOT NULL DEFAULT '',
  refresh_token TEXT NOT NULL DEFAULT '',
  expires_at INTEGER,
  scopes TEXT NOT NULL DEFAULT '',
  connected_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected'
);

CREATE TABLE IF NOT EXISTS downloads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL,
  filename TEXT NOT NULL,
  destination TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'direct',
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',
  total_bytes INTEGER NOT NULL DEFAULT 0,
  received_bytes INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  song_id INTEGER,
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

/**
 * Idempotent migrations that run after the base schema exists.
 * Every statement is safe to repeat and never deletes or rewrites user rows.
 * Index 0 produces schema version 1.
 */
const MIGRATIONS: Array<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: [
      'CREATE INDEX IF NOT EXISTS idx_history_song ON history(song_id)',
      'CREATE INDEX IF NOT EXISTS idx_songs_album ON songs(album)',
      'CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist)',
      'CREATE INDEX IF NOT EXISTS idx_songs_favorite ON songs(favorite) WHERE favorite = 1'
    ]
  },
  {
    version: 2,
    statements: [
      'CREATE TABLE IF NOT EXISTS playlist_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
      'CREATE INDEX IF NOT EXISTS idx_songs_added ON songs(added_at DESC)',
      'CREATE INDEX IF NOT EXISTS idx_songs_genre ON songs(genre)',
      'CREATE INDEX IF NOT EXISTS idx_songs_play ON songs(play_count DESC)',
      'CREATE INDEX IF NOT EXISTS idx_songs_last_played ON songs(last_played_at DESC)'
    ]
  }
]

function tableExists(db: Database, name: string): boolean {
  const res = db.exec(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='${name.replace(/'/g, "''")}'`)
  return !!res[0]?.values?.length
}

function columnExists(db: Database, table: string, column: string): boolean {
  const res = db.exec(`PRAGMA table_info(${table})`)
  if (!res[0]) return false
  const nameIndex = res[0].columns.indexOf('name')
  return res[0].values.some((row) => row[nameIndex] === column)
}

function userVersion(db: Database): number {
  const res = db.exec('PRAGMA user_version')
  return Number((res[0]?.values?.[0]?.[0] as number) ?? 0)
}

function integrityOk(db: Database): boolean {
  try {
    const res = db.exec('PRAGMA integrity_check')
    return res[0]?.values?.[0]?.[0] === 'ok'
  } catch {
    return false
  }
}

/**
 * Creates missing tables/columns/indexes without dropping or rewriting existing data.
 * Keeps databases created by 1.1.0 usable.
 */
function ensureSchema(db: Database): void {
  db.exec(SCHEMA_V1)
  if (tableExists(db, 'playlists') && !columnExists(db, 'playlists', 'sync_id')) db.exec('ALTER TABLE playlists ADD COLUMN sync_id TEXT')
  if (tableExists(db, 'history') && !columnExists(db, 'history', 'sync_id')) db.exec('ALTER TABLE history ADD COLUMN sync_id TEXT')
  if (tableExists(db, 'songs') && !columnExists(db, 'songs', 'missing')) db.exec('ALTER TABLE songs ADD COLUMN missing INTEGER NOT NULL DEFAULT 0')
  // v2 (1.2.0): playlist folders and manual playlist ordering. Existing rows get safe defaults.
  if (tableExists(db, 'playlists') && !columnExists(db, 'playlists', 'folder_id')) db.exec('ALTER TABLE playlists ADD COLUMN folder_id INTEGER')
  if (tableExists(db, 'playlists') && !columnExists(db, 'playlists', 'sort_order')) db.exec('ALTER TABLE playlists ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0')
  for (const migration of MIGRATIONS) {
    for (const statement of migration.statements) db.exec(statement)
  }
}

function backupFile(file: string, tag: string): string | null {
  if (!existsSync(file)) return null
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backup = `${file}.${tag}-${stamp}.bak`
  try {
    copyFileSync(file, backup)
    return backup
  } catch (err) {
    console.error('[db] could not create backup', err)
    return null
  }
}

export class Db {
  private saveTimer: NodeJS.Timeout | null = null
  private closed = false
  private txDepth = 0

  constructor(
    private db: Database,
    private file: string
  ) {}

  private requireOpen(): void {
    if (this.closed) throw new Error('Database is closed')
  }

  run(sql: string, params: Param[] = []): { changes: number; lastId: number } {
    this.requireOpen()
    this.db.run(sql, params)
    const changes = this.db.getRowsModified()
    const row = this.get<{ id: number }>('SELECT last_insert_rowid() AS id')
    this.scheduleSave()
    return { changes, lastId: Number(row?.id ?? 0) }
  }

  all<T = Record<string, unknown>>(sql: string, params: Param[] = []): T[] {
    const stmt = this.db.prepare(sql)
    try {
      stmt.bind(params)
      const out: T[] = []
      while (stmt.step()) out.push(stmt.getAsObject() as unknown as T)
      return out
    } finally {
      stmt.free()
    }
  }

  get<T = Record<string, unknown>>(sql: string, params: Param[] = []): T | undefined {
    return this.all<T>(sql, params)[0]
  }

  exec(sql: string): void {
    this.requireOpen()
    this.db.exec(sql)
    this.scheduleSave()
  }

  /**
   * Runs work inside a SQLite transaction. Nested calls join the outer transaction.
   * If the callback throws, every change made inside the transaction is rolled back.
   */
  transaction<T>(fn: () => T): T {
    this.requireOpen()
    if (this.txDepth > 0) return fn()
    this.db.run('BEGIN IMMEDIATE')
    this.txDepth++
    try {
      const result = fn()
      this.db.run('COMMIT')
      this.txDepth--
      this.scheduleSave()
      return result
    } catch (err) {
      this.txDepth = Math.max(0, this.txDepth - 1)
      try {
        this.db.run('ROLLBACK')
      } catch (rollbackErr) {
        console.error('[db] rollback failed', rollbackErr)
      }
      throw err
    }
  }

  integrityCheck(): boolean {
    if (this.closed) return false
    return integrityOk(this.db)
  }

  private scheduleSave(): void {
    if (this.saveTimer || this.txDepth > 0) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.flush()
    }, 350)
  }

  flush(): void {
    if (this.closed || this.txDepth > 0) return
    try {
      const data = Buffer.from(this.db.export())
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, data)
      try {
        renameSync(tmp, this.file)
      } catch {
        // Windows can briefly lock the destination (indexers, antivirus); fall back to a direct write.
        writeFileSync(this.file, data)
        try {
          unlinkSync(tmp)
        } catch {}
      }
    } catch (err) {
      console.error('[db] save failed', err)
    }
  }

  close(): void {
    if (this.closed) return
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    this.flush()
    this.closed = true
    try {
      this.db.close()
    } catch (err) {
      console.warn('[db] close failed', err)
    }
  }
}

export interface OpenDbResult {
  db: Db
  /** Backup created before a schema change or repair, if any. */
  backupPath: string | null
  /** True when the existing file could not be read and a fresh database was started. */
  recoveredFromCorrupt: boolean
}

/**
 * Opens (and if needed creates, repairs or upgrades) the database file.
 * - A readable database that needs a schema change or migration is backed up first.
 * - An unreadable file is kept under a .corrupt-*.bak name and a fresh database is created.
 * - Existing rows are never deleted or rewritten by migrations.
 */
export async function openDb(file: string): Promise<Db> {
  const result = await openDbDetailed(file)
  return result.db
}

export async function openDbDetailed(file: string): Promise<OpenDbResult> {
  const wasmPath = nodeRequire.resolve('sql.js/dist/sql-wasm.wasm')
  const SQL = await initSqlJs({ wasmBinary: readFileSync(wasmPath) as unknown as ArrayBuffer })
  mkdirSync(dirname(file), { recursive: true })

  let db: Database
  let recoveredFromCorrupt = false
  let backupPath: string | null = null
  const existed = existsSync(file)
  let needsMigrationBackup = false
  if (existed) {
    // sql.js accepts invalid bytes at construct time, so prove the file is readable right now.
    // On any failure the original bytes stay on disk and a fresh database is used for this run.
    try {
      db = new SQL.Database(readFileSync(file))
      // Compare the file with the published schema BEFORE ensureSchema() changes it.
      // A different shape (unknown version, missing table or column) is backed up first.
      if (!integrityOk(db) || !tableExists(db, 'songs')) needsMigrationBackup = true
      if (tableExists(db, 'playlists') && !columnExists(db, 'playlists', 'sync_id')) needsMigrationBackup = true
      if (tableExists(db, 'history') && !columnExists(db, 'history', 'sync_id')) needsMigrationBackup = true
      if (tableExists(db, 'songs') && !columnExists(db, 'songs', 'missing')) needsMigrationBackup = true
      if (tableExists(db, 'playlists') && !columnExists(db, 'playlists', 'folder_id')) needsMigrationBackup = true
      if (tableExists(db, 'playlists') && !columnExists(db, 'playlists', 'sort_order')) needsMigrationBackup = true
      if (!tableExists(db, 'playlist_folders')) needsMigrationBackup = true
      if (userVersion(db) !== SCHEMA_VERSION) needsMigrationBackup = true
    } catch (err) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      try {
        copyFileSync(file, `${file}.corrupt-${stamp}.bak`)
      } catch {}
      console.error('[db] could not read database, starting fresh (original kept as .corrupt backup)', err)
      db = new SQL.Database()
      recoveredFromCorrupt = true
    }
  } else {
    db = new SQL.Database()
  }

  let hasSongs: boolean
  let before: number
  let healthy: boolean
  try {
    hasSongs = tableExists(db, 'songs')
    before = userVersion(db)
    healthy = integrityOk(db)
  } catch (err) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    if (existed) {
      try {
        copyFileSync(file, `${file}.corrupt-${stamp}.bak`)
      } catch {}
    }
    console.error('[db] database header is not readable, starting fresh (original kept as .corrupt backup)', err)
    db = new SQL.Database()
    recoveredFromCorrupt = true
    needsMigrationBackup = false
    hasSongs = false
    before = 0
    healthy = true
  }
  if (existed && !recoveredFromCorrupt && (!healthy || !hasSongs || needsMigrationBackup)) {
    backupPath = backupFile(file, healthy ? 'pre-migration' : 'pre-repair')
  }

  ensureSchema(db)
  const changedSchema = before !== SCHEMA_VERSION || !hasSongs
  if (changedSchema) {
    if (existed && hasSongs && !recoveredFromCorrupt && !backupPath) backupPath = backupFile(file, 'pre-migration')
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }

  if (!integrityOk(db)) console.error('[db] integrity check failed after migration')

  const wrapper = new Db(db, file)
  wrapper.flush()
  return { db: wrapper, backupPath, recoveredFromCorrupt }
}

