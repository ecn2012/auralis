import initSqlJs, { type Database } from 'sql.js'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs'
import { dirname } from 'node:path'

const nodeRequire = createRequire(import.meta.url)

export type Param = string | number | null | Uint8Array

const SCHEMA_VERSION = 1

const SCHEMA = `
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

export class Db {
  private saveTimer: NodeJS.Timeout | null = null
  private closed = false

  constructor(
    private db: Database,
    private file: string
  ) {}

  run(sql: string, params: Param[] = []): { changes: number; lastId: number } {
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
    this.db.exec(sql)
    this.scheduleSave()
  }

  private scheduleSave(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.flush()
    }, 350)
  }

  flush(): void {
    if (this.closed) return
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
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    this.flush()
    this.closed = true
    this.db.close()
  }
}

export async function openDb(file: string): Promise<Db> {
  const wasmPath = nodeRequire.resolve('sql.js/dist/sql-wasm.wasm')
  const SQL = await initSqlJs({ wasmBinary: readFileSync(wasmPath) as unknown as ArrayBuffer })
  mkdirSync(dirname(file), { recursive: true })
  let db: Database
  if (existsSync(file)) {
    try {
      db = new SQL.Database(readFileSync(file))
    } catch (err) {
      console.error('[db] could not read database, starting fresh', err)
      db = new SQL.Database()
    }
  } else {
    db = new SQL.Database()
  }
  db.exec(SCHEMA)
  const version = Number((db.exec('PRAGMA user_version')[0]?.values?.[0]?.[0] as number) ?? 0)
  if (version < SCHEMA_VERSION) {
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }
  const wrapper = new Db(db, file)
  wrapper.flush()
  return wrapper
}
