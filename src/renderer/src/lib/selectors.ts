import type { Song } from '@shared/types'

export interface AlbumGroup {
  key: string
  name: string
  artist: string
  coverPath: string | null
  coverUrl: string | null
  year: number | null
  songs: Song[]
  duration: number
}

export interface ArtistGroup {
  name: string
  coverPath: string | null
  coverUrl: string | null
  songs: Song[]
  albums: string[]
  duration: number
}

export function groupAlbums(songs: Song[]): AlbumGroup[] {
  const map = new Map<string, AlbumGroup>()
  for (const song of songs) {
    const album = song.album || 'Unknown Album'
    const artist = song.albumArtist || song.artist || 'Unknown Artist'
    const key = `${album.toLowerCase()}::${artist.toLowerCase()}`
    let group = map.get(key)
    if (!group) {
      group = {
        key,
        name: album,
        artist,
        coverPath: song.coverPath,
        coverUrl: song.coverUrl,
        year: song.year,
        songs: [],
        duration: 0
      }
      map.set(key, group)
    }
    group.songs.push(song)
    group.duration += song.duration || 0
    if (!group.coverPath && song.coverPath) group.coverPath = song.coverPath
    if (!group.coverUrl && song.coverUrl) group.coverUrl = song.coverUrl
    if (!group.year && song.year) group.year = song.year
  }
  return [...map.values()]
    .map((g) => ({
      ...g,
      songs: [...g.songs].sort((a, b) => (a.discNo || 0) - (b.discNo || 0) || (a.trackNo || 0) - (b.trackNo || 0) || a.title.localeCompare(b.title))
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function groupArtists(songs: Song[]): ArtistGroup[] {
  const map = new Map<string, ArtistGroup>()
  for (const song of songs) {
    const name = song.artist || 'Unknown Artist'
    let group = map.get(name)
    if (!group) {
      group = { name, coverPath: null, coverUrl: null, songs: [], albums: [], duration: 0 }
      map.set(name, group)
    }
    group.songs.push(song)
    group.duration += song.duration || 0
    if (!group.coverPath && song.coverPath) group.coverPath = song.coverPath
    if (!group.coverUrl && song.coverUrl) group.coverUrl = song.coverUrl
    if (song.album && !group.albums.includes(song.album)) group.albums.push(song.album)
  }
  return [...map.values()].sort((a, b) => b.songs.length - a.songs.length || a.name.localeCompare(b.name))
}

export function recentlyPlayed(songs: Song[], limit = 12): Song[] {
  return songs
    .filter((s) => s.lastPlayedAt)
    .sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0))
    .slice(0, limit)
}

export function recentlyAdded(songs: Song[], limit = 12): Song[] {
  return [...songs].sort((a, b) => b.addedAt - a.addedAt).slice(0, limit)
}

export function searchSongs(songs: Song[], query: string): Song[] {
  const q = query.trim().toLowerCase()
  if (!q) return songs
  const terms = q.split(/\s+/)
  return songs.filter((s) => {
    const hay = `${s.title} ${s.artist} ${s.album} ${s.albumArtist} ${s.genre} ${s.year ?? ''}`.toLowerCase()
    return terms.every((t) => hay.includes(t))
  })
}

export type SortKey = 'title' | 'artist' | 'album' | 'added' | 'duration' | 'played'

export function sortSongs(songs: Song[], key: SortKey): Song[] {
  const copy = [...songs]
  switch (key) {
    case 'title':
      return copy.sort((a, b) => a.title.localeCompare(b.title))
    case 'artist':
      return copy.sort((a, b) => a.artist.localeCompare(b.artist) || a.album.localeCompare(b.album) || (a.trackNo || 0) - (b.trackNo || 0))
    case 'album':
      return copy.sort((a, b) => a.album.localeCompare(b.album) || (a.trackNo || 0) - (b.trackNo || 0))
    case 'added':
      return copy.sort((a, b) => b.addedAt - a.addedAt)
    case 'duration':
      return copy.sort((a, b) => b.duration - a.duration)
    case 'played':
      return copy.sort((a, b) => b.playCount - a.playCount)
    default:
      return copy
  }
}
