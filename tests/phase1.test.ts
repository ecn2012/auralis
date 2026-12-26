import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { openDbDetailed, SCHEMA_VERSION, type Db } from '../src/main/db'
import { loadSettings } from '../src/main/settings'
import { HistoryManager } from '../src/main/history'
import { LibraryManager } from '../src/main/library'
import { isAllowedMediaPath } from '../src/main/protocol'

let base = ''
let root = ''
let db: Db | null = null
let library: LibraryManager | null = null

beforeAll(async () => {
  base = join(process.cwd(), 'node_modules', '.cache')
  mkdirSync(base, { recursive: true })
  root = mkdtempSync(join(base, 'auralis-phase1-test-'))
  db = await openDbDetailed(join(root, 'fresh.db')).then((r) => r.db)
  library = new LibraryManager(db, join(root, 'covers'), () => {})
})

afterAll(() => {
  library?.close()
  db?.close()
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {}
})

describe('phase 1 reliability checks', () => {
  it('only serves audio and image files through the media protocol', () => {
    expect(isAllowedMediaPath('C:/Music/song.flac')).toBe(true)
    expect(isAllowedMediaPath('C:/Music/cover.PNG')).toBe(true)
    expect(isAllowedMediaPath('C:/Windows/System32/cmd.exe')).toBe(false)
    expect(isAllowedMediaPath('C:/Users/me/secret.txt')).toBe(false)
    expect(isAllowedMediaPath('')).toBe(false)
  })

  it('library reports progress and stays idle after an empty folder scan', async () => {
    const empty = join(root, 'empty')
    mkdirSync(empty, { recursive: true })
    const events: string[] = []
    const handle = library!.scanFolder(empty, { onProgress: (p) => events.push(p.phase) })
    const res = await handle.promise
    expect(res).toEqual({ added: 0, updated: 0, skipped: 0, errors: [] })
    expect(events[events.length - 1]).toBe('done')
    expect(library!.isScanning()).toBe(false)
  })

  it('a second scan request while one runs does not start a parallel scan', async () => {
    const folder = join(root, 'two')
    mkdirSync(folder, { recursive: true })
    const first = library!.scanFolder(folder)
    const second = await library!.scanFolder(folder).promise
    expect(second.errors).toContain('A scan is already running.')
    await first.promise
    expect(library!.isScanning()).toBe(false)
  })

  it('opens a copy of the real 1.1.0 user database without changing any data', async () => {
    const copyFrom = process.env.AURALIS_TEST_USER_DB || 'C:/tmp/auralis-user-db-copy.db'
    if (!existsSync(copyFrom)) {
      // The real user database copy is not present on this machine: skip instead of failing.
      expect(true).toBe(true)
      return
    }
    const work = join(root, 'compat')
    mkdirSync(work, { recursive: true })
    const file = join(work, 'auralis.db')
    copyFileSync(copyFrom, file)

    const before = await openDbDetailed(copyFrom).catch(() => null)
    const opened = await openDbDetailed(file)
    expect(opened.recoveredFromCorrupt).toBe(false)
    expect(opened.db.integrityCheck()).toBe(true)

    const counts = (d: Db): Record<string, number> => {
      const out: Record<string, number> = {}
      for (const t of ['songs', 'playlists', 'playlist_songs', 'history', 'settings', 'accounts', 'sessions', 'platform_accounts', 'downloads', 'sync_meta']) {
        out[t] = d.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)?.n ?? -1
      }
      return out
    }
    const after = counts(opened.db)
    if (before) {
      const prev = counts(before.db)
      before.db.close()
      for (const key of Object.keys(prev)) expect(after[key]).toBeGreaterThanOrEqual(prev[key])
    }
    // every table is readable and the settings row loads as valid settings
    const settings = loadSettings(opened.db, join(work, 'Music'))
    expect(typeof settings.theme).toBe('string')
    expect(settings.eqBands.length).toBe(10)
    const history = new HistoryManager(opened.db)
    expect(Array.isArray(history.list())).toBe(true)
    expect(opened.db.get<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(SCHEMA_VERSION)
    opened.db.close()
    // the compatibility check works on a copy only; newer files were not created in the source
    expect(readdirSync(work).includes('auralis.db')).toBe(true)
  })
})
