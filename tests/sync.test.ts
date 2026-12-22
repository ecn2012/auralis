import { describe, expect, it } from 'vitest'
import { emptySnapshot, mergeSnapshots, songSyncKey } from '../src/shared/sync'
import type { SyncSnapshot } from '../src/shared/types'

function snapshot(partial: Partial<SyncSnapshot>): SyncSnapshot {
  return { ...emptySnapshot(), ...partial }
}

describe('songSyncKey', () => {
  it('uses a normalised path for local songs and platform:id for online songs', () => {
    expect(songSyncKey({ path: 'C:\\Music\\Song.mp3', source: 'local', platform: null, externalId: null })).toBe('c:/music/song.mp3')
    expect(songSyncKey({ path: '', source: 'platform', platform: 'spotify', externalId: 'abc' })).toBe('spotify:abc')
  })
})

describe('mergeSnapshots', () => {
  it('returns the local snapshot when there is no remote', () => {
    const local = snapshot({ updatedAt: 5 })
    expect(mergeSnapshots(local, null)).toBe(local)
  })

  it('merges playlists with last-write-wins and keeps unique playlists from both sides', () => {
    const local = snapshot({
      playlists: [
        { syncId: 'a', name: 'Local A', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 100, tracks: [] },
        { syncId: 'c', name: 'Local C', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 10, tracks: [] }
      ]
    })
    const remote = snapshot({
      playlists: [
        { syncId: 'a', name: 'Remote A newer', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 200, tracks: [] },
        { syncId: 'b', name: 'Remote B', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 50, tracks: [] }
      ]
    })
    const merged = mergeSnapshots(local, remote)
    expect(merged.playlists.map((p) => p.name).sort()).toEqual(['Local C', 'Remote A newer', 'Remote B'])
  })

  it('keeps the local playlist when it is newer', () => {
    const local = snapshot({ playlists: [{ syncId: 'a', name: 'Local wins', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 300, tracks: [] }] })
    const remote = snapshot({ playlists: [{ syncId: 'a', name: 'Remote old', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 100, tracks: [] }] })
    expect(mergeSnapshots(local, remote).playlists[0].name).toBe('Local wins')
  })

  it('removes playlists deleted on either side using tombstones', () => {
    const local = snapshot({
      playlists: [{ syncId: 'a', name: 'Alive', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 300, tracks: [] }],
      deletedPlaylists: [{ syncId: 'b', deletedAt: 400 }]
    })
    const remote = snapshot({
      playlists: [
        { syncId: 'a', name: 'Alive', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 300, tracks: [] },
        { syncId: 'b', name: 'Deleted on local', description: '', coverUrl: null, platform: null, externalUrl: null, createdAt: 1, updatedAt: 100, tracks: [] }
      ]
    })
    const merged = mergeSnapshots(local, remote)
    expect(merged.playlists.map((p) => p.syncId)).toEqual(['a'])
    expect(merged.deletedPlaylists).toEqual([{ syncId: 'b', deletedAt: 400 }])
  })

  it('merges favourites and history as unions with last-write-wins', () => {
    const local = snapshot({
      favorites: [
        { key: 'k1', favorite: true, updatedAt: 10 },
        { key: 'k2', favorite: true, updatedAt: 20 }
      ],
      history: [
        { id: 'h1', key: 'k1', playedAt: 100, durationPlayed: 30 },
        { id: 'h2', key: 'k2', playedAt: 200, durationPlayed: 40 }
      ]
    })
    const remote = snapshot({
      favorites: [
        { key: 'k1', favorite: false, updatedAt: 50 },
        { key: 'k3', favorite: true, updatedAt: 5 }
      ],
      history: [
        { id: 'h2', key: 'k2', playedAt: 200, durationPlayed: 40 },
        { id: 'h3', key: 'k3', playedAt: 300, durationPlayed: 50 }
      ]
    })
    const merged = mergeSnapshots(local, remote)
    const favs = Object.fromEntries(merged.favorites.map((f) => [f.key, f.favorite]))
    expect(favs).toEqual({ k1: false, k2: true, k3: true })
    expect(merged.history.map((h) => h.id).sort()).toEqual(['h1', 'h2', 'h3'])
  })

  it('uses the newer settings object', () => {
    const local = snapshot({ settings: { ...emptySnapshot().settings, theme: 'ocean', updatedAt: 10 } })
    const remote = snapshot({ settings: { ...emptySnapshot().settings, theme: 'ember', updatedAt: 20 } })
    expect(mergeSnapshots(local, remote).settings.theme).toBe('ember')
    expect(mergeSnapshots(remote, local).settings.theme).toBe('ember')
  })

  it('merges metadata overrides by song key with last-write-wins', () => {
    const local = snapshot({ metadataOverrides: [{ key: 'k', fields: { title: 'Old' }, updatedAt: 10 }] })
    const remote = snapshot({ metadataOverrides: [{ key: 'k', fields: { title: 'New' }, updatedAt: 20 }] })
    expect(mergeSnapshots(local, remote).metadataOverrides[0].fields.title).toBe('New')
  })
})
