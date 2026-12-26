import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { openDb, type Db } from '../src/main/db'
import { LibraryManager, sortPlaylistList } from '../src/main/library'

let root = ''
let db: Db | null = null
let library: LibraryManager

beforeAll(async () => {
  const base = join(process.cwd(), 'node_modules', '.cache')
  mkdirSync(base, { recursive: true })
  root = mkdtempSync(join(base, 'auralis-playlists-test-'))
  db = await openDb(join(root, 'pl.db'))
  library = new LibraryManager(db, join(root, 'covers'), () => {})
})

afterAll(() => {
  library.close()
  db?.close()
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {}
})

function addSong(name: string): number {
  return db!.run("INSERT INTO songs (path, title, artist, album, added_at, updated_at) VALUES (?,?,?,?,?,?)", [join(root, name), name, 'Artist', 'Album', 1, 1]).lastId
}

describe('advanced playlists', () => {
  it('creates, renames and deletes a folder without deleting its playlists', () => {
    const folder = library.createPlaylistFolder('Road')
    const pl = library.createPlaylist('Trip', [addSong('a.wav')])
    library.movePlaylistToFolder(pl.id, folder.id)
    expect(library.listPlaylists().find((p) => p.id === pl.id)?.folderId).toBe(folder.id)
    library.renamePlaylistFolder(folder.id, 'Road Songs')
    expect(library.listPlaylistFolders()[0].name).toBe('Road Songs')
    library.deletePlaylistFolder(folder.id)
    const after = library.listPlaylists().find((p) => p.id === pl.id)!
    expect(after).toBeTruthy()
    expect(after.folderId).toBeNull()
    expect(library.listPlaylistFolders().length).toBe(0)
  })

  it('duplicates a playlist with its folder and cover', () => {
    const folder = library.createPlaylistFolder('CopyMe')
    const pl = library.createPlaylist('Original', [addSong('b.wav'), addSong('c.wav')])
    library.movePlaylistToFolder(pl.id, folder.id)
    library.setPlaylistCover(pl.id, join(root, 'cover.jpg'))
    const copy = library.duplicatePlaylist(pl.id)!
    expect(copy.id).not.toBe(pl.id)
    expect(copy.name).toBe('Original (Copy)')
    expect(copy.songs.length).toBe(2)
    expect(copy.folderId).toBe(folder.id)
    expect(copy.coverPath).toBe(join(root, 'cover.jpg'))
  })

  it('adds and removes songs in bulk and keeps the order', () => {
    const a = addSong('d.wav')
    const b = addSong('e.wav')
    const c = addSong('f.wav')
    const pl = library.createPlaylist('Bulk', [a])
    library.addSongsToPlaylist(pl.id, [a, b, c])
    expect(library.getPlaylist(pl.id)!.songs.map((s) => s.id)).toEqual([a, b, c])
    const removed = library.removeSongsFromPlaylist(pl.id, [a, c])
    expect(removed).toBe(2)
    expect(library.getPlaylist(pl.id)!.songs.map((s) => s.id)).toEqual([b])
    library.removeSongsFromPlaylist(pl.id, [b])
    expect(library.getPlaylist(pl.id)!.songs.length).toBe(0)
  })

  it('reorders songs and keeps missing ids from being dropped', () => {
    const a = addSong('g.wav')
    const b = addSong('h.wav')
    const c = addSong('i.wav')
    const pl = library.createPlaylist('Order', [a, b, c])
    library.reorderPlaylist(pl.id, [c, a])
    expect(library.getPlaylist(pl.id)!.songs.map((s) => s.id)).toEqual([c, a, b])
  })

  it('persists manual playlist order and sorts by key', () => {
    const p1 = library.createPlaylist('Zeta', [])
    const p2 = library.createPlaylist('Alpha', [])
    const p3 = library.createPlaylist('Middle', [])
    library.setPlaylistSortOrder([p3.id, p1.id, p2.id])
    const listed = library.listPlaylists().map((p) => p.id)
    expect(listed.indexOf(p3.id)).toBeLessThan(listed.indexOf(p1.id))
    expect(listed.indexOf(p1.id)).toBeLessThan(listed.indexOf(p2.id))
    const all = library.listPlaylists().filter((p) => [p1.id, p2.id, p3.id].includes(p.id))
    expect(sortPlaylistList(all, 'name').map((p) => p.name)).toEqual(['Alpha', 'Middle', 'Zeta'])
  })

  it('reports playlist track counts', () => {
    const s1 = addSong('j.wav')
    const pl = library.createPlaylist('Counted', [s1, s1, addSong('k.wav')])
    expect(library.listPlaylists().find((p) => p.id === pl.id)?.trackCount).toBe(2)
    expect(library.getPlaylist(pl.id)!.trackCount).toBe(2)
  })

  it('lists every playlist with its songs and counts in one batched call', () => {
    const a = addSong('batch-a.wav')
    const b = addSong('batch-b.wav')
    const p1 = library.createPlaylist('Batch One', [a, b])
    const p2 = library.createPlaylist('Batch Two', [b])
    library.renamePlaylist(p2.id, 'Batch Two', 'Has a description')
    const listed = library.listPlaylistsWithSongs()
    expect(listed.map((p) => p.id)).toEqual(library.listPlaylists().map((p) => p.id))
    for (const id of [p1.id, p2.id]) {
      const full = library.getPlaylist(id)!
      const fromList = listed.find((p) => p.id === id)!
      expect(fromList.songs.map((s) => s.id)).toEqual(full.songs.map((s) => s.id))
      expect(fromList.trackCount).toBe(full.trackCount)
      expect(fromList.name).toBe(full.name)
      expect(fromList.description).toBe(full.description)
    }
  })
})
