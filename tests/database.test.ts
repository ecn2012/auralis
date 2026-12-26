import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SCHEMA_VERSION, openDb, openDbDetailed, type Db } from '../src/main/db'
import { HistoryManager } from '../src/main/history'

let dir = ''
let db: Db | null = null

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'auralis-db-test-'))
})

afterAll(() => {
  db?.close()
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {}
})

function insertSong(d: Db, name: string): number {
  return d.run(
    "INSERT INTO songs (path, title, artist, album, duration, added_at, updated_at, source) VALUES (?,?,?,?,?,?,?, 'local')",
    [join(dir, name), name, 'Artist', 'Album', 100, Date.now(), Date.now()]
  ).lastId
}

describe('database reliability', () => {
  it('creates a new database with the current schema version', async () => {
    const file = join(dir, 'new.db')
    db = await openDb(file)
    expect(existsSync(file)).toBe(true)
    expect(db.integrityCheck()).toBe(true)
    expect(db.get<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(SCHEMA_VERSION)
    // indexes from the idempotent migration exist
    const indexes = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='index'").map((r) => r.name)
    expect(indexes).toContain('idx_history_song')
    expect(indexes).toContain('idx_songs_album')
  })

  it('keeps rows when a 1.1.0 database is reopened and does not make a needless backup', async () => {
    const file = join(dir, 'v1.db')
    const first = await openDb(file)
    const id = insertSong(first, 'Keep Me')
    first.run('INSERT INTO history (song_id, played_at, duration_played) VALUES (?,?,?)', [id, Date.now(), 12])
    first.run("INSERT INTO settings (key, value) VALUES ('app', ?)", [JSON.stringify({ theme: 'ember', volume: 0.3 })])
    first.close()
    const before = readdirSync(dir).filter((f) => f.startsWith('v1.db')).length

    const second = await openDbDetailed(file)
    expect(second.backupPath).toBeNull()
    expect(second.recoveredFromCorrupt).toBe(false)
    expect(second.db.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [id])?.title).toBe('Keep Me')
    expect(second.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM history')?.n).toBe(1)
    expect(second.db.get<{ value: string }>("SELECT value FROM settings WHERE key='app'")?.value).toContain('ember')
    expect(second.db.integrityCheck()).toBe(true)
    second.db.close()
    // the old file is not overwritten with extra backups on a clean reopen
    expect(readdirSync(dir).filter((f) => f.startsWith('v1.db')).length).toBe(before)
  })

  it('adds missing columns without losing data (pre-sync_id database)', async () => {
    const file = join(dir, 'old.db')
    const base = await openDb(file)
    insertSong(base, 'Old Song')
    base.run("INSERT INTO playlists (name, created_at, updated_at) VALUES ('Old PLAYLIST', 1, 1)")
    base.close()
    // Simulate an older file whose playlists table has no sync_id column.
    const { default: initSqlJs } = await import('sql.js')
    const { createRequire } = await import('node:module')
    const { readFileSync } = await import('node:fs')
    const req = createRequire(import.meta.url)
    const SQL = await initSqlJs({ wasmBinary: readFileSync(req.resolve('sql.js/dist/sql-wasm.wasm')) as unknown as ArrayBuffer })
    const raw = new SQL.Database(readFileSync(file))
    raw.exec('CREATE TABLE playlists_old AS SELECT id, name, description, cover_path, cover_url, created_at, updated_at, source, platform, external_url, deleted FROM playlists')
    raw.exec('DROP TABLE playlists')
    raw.exec('ALTER TABLE playlists_old RENAME TO playlists')
    raw.exec('PRAGMA user_version = 1')
    writeFileSync(file, Buffer.from(raw.export()))
    raw.close()

    const reopened = await openDbDetailed(file)
    expect(reopened.backupPath).not.toBeNull()
    expect(reopened.backupPath && existsSync(reopened.backupPath)).toBe(true)
    const cols = reopened.db.all<{ name: string }>('PRAGMA table_info(playlists)').map((c) => c.name)
    expect(cols).toContain('sync_id')
    expect(reopened.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM playlists')?.n).toBe(1)
    expect(reopened.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM songs')?.n).toBe(1)
    reopened.db.close()
  })

  it('upgrades a 1.1.0 (v1) database to schema v2 after a backup and keeps playlists, history and settings', async () => {
    const file = join(dir, 'legacy-v1.db')
    const d = await openDb(file)
    const songId = insertSong(d, 'Legacy Song')
    d.run("INSERT INTO playlists (name, created_at, updated_at) VALUES ('Legacy List', 10, 10)")
    d.run('INSERT INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (1, ?, 0, 10)', [songId])
    d.run('INSERT INTO history (song_id, played_at, duration_played) VALUES (?, ?, 30)', [songId, 20])
    d.run("UPDATE songs SET play_count = 3 WHERE id = ?", [songId])
    d.close()
    // Force the file back to the v1 shape: no folder columns and no folder table.
    const { default: initSqlJs } = await import('sql.js')
    const { createRequire } = await import('node:module')
    const { readFileSync } = await import('node:fs')
    const req = createRequire(import.meta.url)
    const SQL = await initSqlJs({ wasmBinary: readFileSync(req.resolve('sql.js/dist/sql-wasm.wasm')) as unknown as ArrayBuffer })
    const raw = new SQL.Database(readFileSync(file))
    raw.exec('DROP TABLE playlist_folders')
    raw.exec('CREATE TABLE playlists_v1 AS SELECT id, name, description, cover_path, cover_url, created_at, updated_at, source, platform, external_url, sync_id, deleted FROM playlists')
    raw.exec('DROP TABLE playlists')
    raw.exec('ALTER TABLE playlists_v1 RENAME TO playlists')
    raw.exec('PRAGMA user_version = 1')
    writeFileSync(file, Buffer.from(raw.export()))
    raw.close()

    const upgraded = await openDbDetailed(file)
    expect(upgraded.backupPath).not.toBeNull()
    expect(upgraded.backupPath && existsSync(upgraded.backupPath)).toBe(true)
    expect(upgraded.db.get<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(SCHEMA_VERSION)
    expect(SCHEMA_VERSION).toBe(2)
    const cols = upgraded.db.all<{ name: string }>('PRAGMA table_info(playlists)').map((c) => c.name)
    expect(cols).toContain('folder_id')
    expect(cols).toContain('sort_order')
    const tables = upgraded.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'").map((t) => t.name)
    expect(tables).toContain('playlist_folders')
    const indexes = upgraded.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='index'").map((r) => r.name)
    expect(indexes).toContain('idx_songs_play')
    expect(indexes).toContain('idx_songs_last_played')
    expect(indexes).toContain('idx_songs_genre')
    expect(indexes).toContain('idx_songs_added')
    expect(upgraded.db.get<{ name: string }>('SELECT name FROM playlists WHERE id = 1')?.name).toBe('Legacy List')
    expect(upgraded.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM playlist_songs WHERE playlist_id = 1')?.n).toBe(1)
    expect(upgraded.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM history')?.n).toBe(1)
    expect(upgraded.db.get<{ play_count: number }>('SELECT play_count FROM songs WHERE id = ?', [songId])?.play_count).toBe(3)
    expect(upgraded.db.integrityCheck()).toBe(true)
    upgraded.db.close()

    // A second open of the same v2 file does not create another backup.
    const before = readdirSync(dir).filter((f) => f.startsWith('legacy-v1.db')).length
    const again = await openDbDetailed(file)
    expect(again.backupPath).toBeNull()
    expect(readdirSync(dir).filter((f) => f.startsWith('legacy-v1.db')).length).toBe(before)
    again.db.close()
  })

  it('keeps an unreadable database file as a .corrupt backup and starts fresh', async () => {
    const file = join(dir, 'broken.db')
    writeFileSync(file, 'this is not a sqlite file')
    const result = await openDbDetailed(file)
    expect(result.recoveredFromCorrupt).toBe(true)
    const backups = readdirSync(dir).filter((f) => f.startsWith('broken.db.corrupt-'))
    expect(backups.length).toBe(1)
    expect(result.db.integrityCheck()).toBe(true)
    result.db.close()
  })

  it('rolls back a failed transaction completely', async () => {
    const file = join(dir, 'tx.db')
    const tx = await openDb(file)
    const id = insertSong(tx, 'Atomic Song')
    expect(() =>
      tx.transaction(() => {
        tx.run('UPDATE songs SET title = ? WHERE id = ?', ['Changed', id])
        tx.run('INSERT INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (?,?,?,?)', [999, id, 0, 1])
        throw new Error('boom')
      })
    ).toThrow('boom')
    expect(tx.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [id])?.title).toBe('Atomic Song')
    expect(tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM playlist_songs')?.n).toBe(0)

    // a successful transaction commits
    tx.transaction(() => {
      tx.run('UPDATE songs SET title = ? WHERE id = ?', ['Committed', id])
    })
    expect(tx.get<{ title: string }>('SELECT title FROM songs WHERE id = ?', [id])?.title).toBe('Committed')
    tx.close()
  })

  it('records history in one transaction and keeps counts consistent', async () => {
    const file = join(dir, 'hist.db')
    const hist = await openDb(file)
    const hm = new HistoryManager(hist)
    const id = insertSong(hist, 'Counted')
    hm.record(id, 30)
    hm.record(id, 0)
    hm.record(99999, 30)
    expect(hm.list().length).toBe(1)
    expect(hm.list()[0].song?.title).toBe('Counted')
    expect(hist.get<{ play_count: number }>('SELECT play_count FROM songs WHERE id = ?', [id])?.play_count).toBe(1)
    expect(hm.stats().totalPlays).toBe(1)
    hm.clear()
    expect(hm.list().length).toBe(0)
    expect(hist.get<{ play_count: number }>('SELECT play_count FROM songs WHERE id = ?', [id])?.play_count).toBe(0)
    hist.close()
  })
})

describe('Phase 4 library copy', () => {
  it('opens a copy of a v2 library without a migration and keeps all data', async () => {
    const src = join(dir, 'phase4-source.db')
    const d = await openDb(src)
    const songId = insertSong(d, 'Lyric Song')
    d.run(
"UPDATE songs SET lyrics = ?, lyrics_synced = 1, play_count = 4, last_played_at = 123, favorite = 1 WHERE id = ?",
      ['[00:01.00] Hello', songId]
    )
    d.run("INSERT INTO playlists (name, created_at, updated_at) VALUES ('Copy List', 5, 5)")
    d.run('INSERT INTO playlist_songs (playlist_id, song_id, position, added_at) VALUES (1, ?, 0, 5)', [songId])
    d.run("INSERT INTO playlist_folders (name, position, created_at, updated_at) VALUES ('Copy Folder', 0, 5, 5)")
    d.run('INSERT INTO history (song_id, played_at, duration_played) VALUES (?, 100, 45)', [songId])
    d.run("INSERT INTO settings (key, value) VALUES ('app', ?)", [
      JSON.stringify({ theme: 'ocean', volume: 0.35, muted: true, visualizerStyle: 'mirror', showRemainingTime: true, audioOutput: 'default', shortcuts: { mute: 'Ctrl+Alt+M' }, recentQueues: [{ playlistId: 1, name: 'Copy List', songIds: [songId], at: 10 }] })
    ])
    d.close()
    const copy = join(dir, 'phase4-copy.db')
    copyFileSync(src, copy)
    const opened = await openDbDetailed(copy)
    expect(opened.backupPath).toBeNull()
    expect(opened.db.get<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(SCHEMA_VERSION)
    expect(opened.db.get<{ integrity_check: string }>('PRAGMA integrity_check')?.integrity_check).toBe('ok')
    const song = opened.db.get<any>('SELECT * FROM songs WHERE id = ?', [songId])
    expect(song?.lyrics).toBe('[00:01.00] Hello')
    expect(song?.lyrics_synced).toBe(1)
    expect(song?.play_count).toBe(4)
    expect(song?.favorite).toBe(1)
    expect(opened.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM playlist_songs WHERE playlist_id = 1')?.n).toBe(1)
    expect(opened.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM playlist_folders')?.n).toBe(1)
    expect(opened.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM history')?.n).toBe(1)
    const stored = JSON.parse(opened.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'app'")?.value || '{}')
    expect(stored.muted).toBe(true)
    expect(stored.visualizerStyle).toBe('mirror')
    expect(stored.showRemainingTime).toBe(true)
    expect(stored.recentQueues).toHaveLength(1)
    opened.db.close()
  })
})
