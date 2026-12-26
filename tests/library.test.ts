import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openDb, type Db } from '../src/main/db'
import { LibraryManager } from '../src/main/library'

let root = ''
let db: Db | null = null
let library: LibraryManager
let changes = 0

/** Minimal generated WAV (sine tone), no copyrighted audio. */
function makeWav(seconds = 0.2, frequency = 440): Buffer {
  const sampleRate = 8000
  const samples = Math.floor(seconds * sampleRate)
  const buf = Buffer.alloc(44 + samples * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + samples * 2, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 8000), 44 + i * 2)
  }
  return buf
}

beforeAll(async () => {
  const testBase = join(process.cwd(), 'node_modules', '.cache')
  mkdirSync(testBase, { recursive: true })
  root = mkdtempSync(join(testBase, 'auralis-library-test-'))
  db = await openDb(join(root, 'lib.db'))
  library = new LibraryManager(db, join(root, 'covers'), () => {
    changes++
  })
})

afterAll(() => {
  library.close()
  db?.close()
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {}
})

// Paths are computed inside each test: describe() runs before beforeAll(), so `root` is empty there.
const musicDir = (): string => join(root, 'music')

describe('library scanning', () => {
  it('scans a folder recursively and reports progress', async () => {
    const music = musicDir()
    const nested = join(music, 'artist', 'album')
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(music, 'one.wav'), makeWav(0.2, 440))
    writeFileSync(join(nested, 'two.wav'), makeWav(0.2, 660))
    writeFileSync(join(music, 'notes.txt'), 'not audio')
    const phases: string[] = []
    const handle = library.scanFolder(music, { onProgress: (p) => phases.push(p.phase) })
    const result = await handle.promise
    expect(result.added).toBe(2)
    expect(result.errors).toEqual([])
    expect(result.skipped).toBe(0)
    expect(phases).toContain('discovering')
    expect(phases[phases.length - 1]).toBe('done')
    expect(library.listSongs().length).toBe(2)
    expect(library.isScanning()).toBe(false)
  })

  it('skips unchanged files on a repeated scan without adding duplicates', async () => {
    const before = library.listSongs()
    const res = await library.scanFolder(musicDir()).promise
    expect(res.added).toBe(0)
    expect(res.updated).toBe(0)
    expect(res.skipped).toBe(2)
    expect(library.listSongs().length).toBe(before.length)
  })

  it('re-imports a file whose size changed', async () => {
    const music = musicDir()
    writeFileSync(join(music, 'one.wav'), makeWav(0.4, 440))
    const res = await library.scanFolder(music).promise
    expect(res.added).toBe(0)
    expect(res.updated).toBe(1)
    expect(library.listSongs().length).toBe(2)
  })

  it('imports a corrupted file with fallback metadata instead of failing', async () => {
    const music = musicDir()
    writeFileSync(join(music, 'corrupt.wav'), Buffer.from('RIFF this is not a real wav file at all'))
    const res = await library.importFiles([join(music, 'corrupt.wav')])
    expect(res.added).toBe(1)
    const song = library.findSongByPath(join(music, 'corrupt.wav'))
    expect(song?.title).toBe('corrupt')
    expect(song?.artist).toBe('Unknown Artist')
  })

  it('flags a deleted file as missing without removing the song or its playlist row', async () => {
    const music = musicDir()
    const nested = join(music, 'artist', 'album')
    const songs = library.listSongs()
    const gone = library.findSongByPath(join(nested, 'two.wav'))!
    const playlist = library.createPlaylist('Has Gone', [gone.id])
    unlinkSync(join(nested, 'two.wav'))
    const marked = library.markMissingInFolders([music])
    expect(marked).toBe(1)
    const after = library.getSong(gone.id)
    expect(after?.missing).toBe(true)
    expect(library.listSongs().length).toBe(songs.length)
    expect(library.getPlaylist(playlist.id)?.songs.some((s) => s.id === gone.id)).toBe(true)
  })

  it('does not flag songs when their folder is not scanned (drive unavailable)', async () => {
    const other = join(root, 'other-drive')
    mkdirSync(other, { recursive: true })
    writeFileSync(join(other, 'z.wav'), makeWav(0.1))
    await library.importFolder(other)
    const z = library.findSongByPath(join(other, 'z.wav'))!
    expect(z.missing).toBe(false)
    // scan only the first music folder; the other folder is not touched
    library.markMissingInFolders([musicDir()])
    expect(library.getSong(z.id)?.missing).toBe(false)
    // a scan of a folder that does not exist reports an error and flags nothing
    const res = await library.scanFolder(join(root, 'not-there')).promise
    expect(res.errors.length).toBe(1)
    expect(library.getSong(z.id)?.missing).toBe(false)
  })

  it('marks a previously missing song back to present when its file returns', async () => {
    const folder = join(root, 'returns')
    mkdirSync(folder, { recursive: true })
    const file = join(folder, 'back.wav')
    writeFileSync(file, makeWav(0.2))
    await library.importFolder(folder)
    const song = library.findSongByPath(file)!
    unlinkSync(file)
    expect(library.markMissingInFolders([folder])).toBe(1)
    expect(library.getSong(song.id)?.missing).toBe(true)
    writeFileSync(file, makeWav(0.2))
    await library.scanFolder(folder).promise
    expect(library.getSong(song.id)?.missing).toBe(false)
  })

  it('stops a scan safely when cancel is called', async () => {
    const big = join(root, 'big')
    mkdirSync(big, { recursive: true })
    for (let i = 0; i < 12; i++) writeFileSync(join(big, `t${i}.wav`), makeWav(0.05, 300 + i))
    const handle = library.scanFolder(big)
    handle.cancel()
    const res = await handle.promise
    // cancel before any import means nothing was added, and the manager is idle afterwards
    expect(res.added).toBe(0)
    expect(library.isScanning()).toBe(false)
    const after = await library.scanFolder(big).promise
    expect(after.added).toBe(12)
  })

  it('keeps playlist operations transactional and ordered', () => {
    const songs = library.listSongs().slice(0, 3)
    const pl = library.createPlaylist('Ordered', songs.map((s) => s.id))
    expect(library.getPlaylist(pl.id)?.songs.map((s) => s.id)).toEqual(songs.map((s) => s.id))
    library.reorderPlaylist(pl.id, [songs[2].id, songs[0].id, songs[1].id])
    expect(library.getPlaylist(pl.id)?.songs.map((s) => s.id)).toEqual([songs[2].id, songs[0].id, songs[1].id])
    library.addSongsToPlaylist(pl.id, [songs[0].id, songs[1].id])
    expect(library.getPlaylist(pl.id)?.songs.length).toBe(3)
    library.deletePlaylist(pl.id)
    expect(library.getPlaylist(pl.id)).toBeNull()
    expect(db!.get<{ n: number }>('SELECT COUNT(*) AS n FROM playlist_songs WHERE playlist_id = ?', [pl.id])?.n).toBe(0)
    expect(changes).toBeGreaterThan(0)
  })
})
