import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openDb, type Db } from '../src/main/db'
import { LibraryManager, groupDuplicateCandidates, missingFieldsFor } from '../src/main/library'
import type { Song } from '../src/shared/types'

let root = ''
let db: Db | null = null
let library: LibraryManager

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
  for (let i = 0; i < samples; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 8000), 44 + i * 2)
  return buf
}

beforeAll(async () => {
  const base = join(process.cwd(), 'node_modules', '.cache')
  mkdirSync(base, { recursive: true })
  root = mkdtempSync(join(base, 'auralis-metadata-test-'))
  db = await openDb(join(root, 'meta.db'))
  library = new LibraryManager(db, join(root, 'covers'), () => {})
})

afterAll(() => {
  library.close()
  db?.close()
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {}
})

describe('metadata management', () => {
  it('edits title, artist, album, genre, year, track number and artwork in the library only', async () => {
    const folder = join(root, 'music')
    mkdirSync(folder, { recursive: true })
    const file = join(folder, 'edit.wav')
    writeFileSync(file, makeWav())
    const before = readFileSync(file)
    await library.importFiles([file])
    const song = library.findSongByPath(file)!
    const updated = library.updateSong(song.id, {
      title: 'New Title',
      artist: 'New Artist',
      album: 'New Album',
      genre: 'Jazz',
      year: 2024,
      trackNo: 3,
      coverPath: join(root, 'cover.jpg')
    })!
    expect(updated.title).toBe('New Title')
    expect(updated.artist).toBe('New Artist')
    expect(updated.album).toBe('New Album')
    expect(updated.genre).toBe('Jazz')
    expect(updated.year).toBe(2024)
    expect(updated.trackNo).toBe(3)
    expect(updated.coverPath).toBe(join(root, 'cover.jpg'))
    // the original file bytes are not changed by a library edit
    expect(readFileSync(file).equals(before)).toBe(true)
  })

  it('detects missing metadata', () => {
    const base: Song = {
      id: 1, path: 'x.wav', title: 'T', artist: 'Unknown Artist', album: 'Unknown Album', albumArtist: '', genre: '', year: null, trackNo: null, discNo: null,
      duration: 0, bitrate: null, sampleRate: null, codec: '', format: '', size: 0, coverPath: null, coverUrl: null, lyrics: null, lyricsSynced: false,
      addedAt: 0, updatedAt: 0, playCount: 0, lastPlayedAt: null, favorite: false, source: 'local', platform: null, externalId: null, externalUrl: null, streamOnly: false, missing: false
    }
    const fields = missingFieldsFor(base)
    expect(fields).toContain('artist')
    expect(fields).toContain('album')
    expect(fields).toContain('genre')
    expect(fields).toContain('year')
    expect(fields).toContain('trackNo')
    expect(fields).toContain('artwork')
    const full: Song = { ...base, artist: 'A', album: 'B', albumArtist: 'A', genre: 'Pop', year: 2020, trackNo: 1, coverUrl: 'https://x/1.jpg' }
    expect(missingFieldsFor(full)).toEqual([])
  })

  it('lists library songs with missing metadata', () => {
    const folder = join(root, 'missing')
    mkdirSync(folder, { recursive: true })
    const file = join(folder, 'bare.wav')
    writeFileSync(file, makeWav(0.2, 520))
    return library.importFiles([file]).then(() => {
      const rows = library.findMissingMetadata()
      const row = rows.find((r) => r.song.path === file)
      expect(row).toBeTruthy()
      expect(row!.missing.length).toBeGreaterThan(0)
    })
  })
})

describe('library intelligence', () => {
  it('finds duplicates read-only and never deletes files', async () => {
    const folder = join(root, 'dupes')
    mkdirSync(folder, { recursive: true })
    const a = join(folder, 'one.wav')
    const b = join(folder, 'two.wav')
    writeFileSync(a, makeWav(0.2, 300))
    writeFileSync(b, makeWav(0.2, 300))
    await library.importFiles([a, b])
    const groups = library.findDuplicateSongs()
    const g = groups.find((x) => x.songs.some((s) => s.path === a))
    expect(g).toBeTruthy()
    expect(g!.songs.length).toBe(2)
    expect(readFileSync(a).length).toBeGreaterThan(0)
    expect(readFileSync(b).length).toBeGreaterThan(0)
    // pure candidate grouping: two local songs with the same size, title and artist
    const base: Song = {
      id: 1, path: 'p1.wav', title: 'Same', artist: 'A', album: 'B', albumArtist: 'A', genre: '', year: null, trackNo: null, discNo: null,
      duration: 0, bitrate: null, sampleRate: null, codec: '', format: '', size: 1234, coverPath: null, coverUrl: null, lyrics: null, lyricsSynced: false,
      addedAt: 0, updatedAt: 0, playCount: 0, lastPlayedAt: null, favorite: false, source: 'local', platform: null, externalId: null, externalUrl: null, streamOnly: false, missing: false
    }
    expect(groupDuplicateCandidates([base, { ...base, id: 2, path: 'p2.wav' }]).length).toBe(1)
    expect(groupDuplicateCandidates([base, { ...base, id: 2, path: 'p2.wav', size: 999 }]).length).toBe(0)
  })
})
