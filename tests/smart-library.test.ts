import { describe, expect, it } from 'vitest'
import type { Song } from '../src/shared/types'
import { groupAlbums, groupArtists, recentlyAdded, recentlyPlayed, searchSongs, sortSongs } from '../src/renderer/src/lib/selectors'

function song(partial: Partial<Song> & { id: number }): Song {
  return {
    path: '',
    title: `Song ${partial.id}`,
    artist: 'Unknown Artist',
    album: 'Unknown Album',
    albumArtist: 'Unknown Artist',
    genre: '',
    year: null,
    trackNo: null,
    discNo: null,
    duration: 100,
    bitrate: null,
    sampleRate: null,
    codec: '',
    format: '',
    size: 0,
    coverPath: null,
    coverUrl: null,
    lyrics: null,
    lyricsSynced: false,
    addedAt: 0,
    updatedAt: 0,
    playCount: 0,
    lastPlayedAt: null,
    favorite: false,
    source: 'local',
    platform: null,
    externalId: null,
    externalUrl: null,
    streamOnly: false,
    missing: false,
    ...partial
  }
}

const library: Song[] = [
  song({ id: 1, title: 'Beta', artist: 'Dua', album: 'Alpha', genre: 'Pop', duration: 240, addedAt: 300, playCount: 5, lastPlayedAt: 50, trackNo: 2 }),
  song({ id: 2, title: 'Alpha', artist: 'Ada', album: 'Beta', genre: 'Rock', duration: 120, addedAt: 100, playCount: 9, lastPlayedAt: 90, trackNo: 1 }),
  song({ id: 3, title: 'Gamma', artist: 'Dua', album: 'Alpha', genre: 'Pop', duration: 200, addedAt: 200, playCount: 2, lastPlayedAt: 70, trackNo: 1 })
]

describe('smart library selectors', () => {
  it('groups songs by artist and album', () => {
    const artists = groupArtists(library)
    expect(artists.map((a) => a.name)).toEqual(['Dua', 'Ada'])
    expect(artists[0].songs.length).toBe(2)
    const albums = groupAlbums(library)
    const alpha = albums.find((a) => a.name === 'Alpha')!
    expect(alpha.songs.map((s) => s.id)).toEqual([3, 1])
    expect(alpha.duration).toBe(440)
  })

  it('sorts by title, artist, album, date added, duration and plays', () => {
    expect(sortSongs(library, 'title')[0].title).toBe('Alpha')
    expect(sortSongs(library, 'artist')[0].artist).toBe('Ada')
    expect(sortSongs(library, 'album')[0].album).toBe('Alpha')
    expect(sortSongs(library, 'added')[0].id).toBe(1)
    expect(sortSongs(library, 'duration')[0].id).toBe(1)
    expect(sortSongs(library, 'played')[0].id).toBe(2)
  })

  it('searches across title, artist, album and genre', () => {
    expect(searchSongs(library, 'pop').map((s) => s.id)).toEqual([1, 3])
    expect(searchSongs(library, 'ada').map((s) => s.id)).toEqual([2])
    expect(searchSongs(library, 'dua alpha').map((s) => s.id)).toEqual([1, 3])
    expect(searchSongs(library, 'rock').map((s) => s.id)).toEqual([2])
    expect(searchSongs(library, '').length).toBe(3)
  })

  it('builds recently added and recently played lists', () => {
    expect(recentlyAdded(library, 2).map((s) => s.id)).toEqual([1, 3])
    expect(recentlyPlayed(library, 2).map((s) => s.id)).toEqual([2, 3])
  })

  it('handles large libraries quickly', () => {
    const big: Song[] = Array.from({ length: 5000 }, (_, i) => song({ id: i, title: `Track ${i}`, artist: `Artist ${i % 50}`, album: `Album ${i % 200}` }))
    const start = Date.now()
    expect(searchSongs(big, 'track 499').length).toBeGreaterThan(0)
    expect(sortSongs(big, 'artist').length).toBe(5000)
    expect(groupArtists(big).length).toBe(50)
    expect(Date.now() - start).toBeLessThan(2000)
  })
})
