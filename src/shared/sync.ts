// Snapshot merge logic for cloud sync. Pure functions, unit tested.
import type { SyncFavorite, SyncHistory, SyncOverride, SyncPlaylist, SyncSnapshot } from './types'

export function emptySnapshot(): SyncSnapshot {
  return {
    version: 1,
    updatedAt: 0,
    settings: {
      theme: 'midnight',
      accent: '#8b5cf6',
      animations: true,
      volume: 0.8,
      eqEnabled: false,
      eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      eqPreset: 'Flat',
      customEqPresets: {},
      visualizerStyle: 'bars',
      updatedAt: 0
    },
    playlists: [],
    favorites: [],
    history: [],
    metadataOverrides: [],
    deletedPlaylists: []
  }
}

function mergePlaylists(local: SyncPlaylist[], remote: SyncPlaylist[]): SyncPlaylist[] {
  const map = new Map<string, SyncPlaylist>()
  for (const p of local) map.set(p.syncId, p)
  for (const p of remote) {
    const cur = map.get(p.syncId)
    if (!cur || p.updatedAt >= cur.updatedAt) map.set(p.syncId, p)
  }
  return [...map.values()]
}

function mergeFavorites(local: SyncFavorite[], remote: SyncFavorite[]): SyncFavorite[] {
  const map = new Map<string, SyncFavorite>()
  for (const f of local) map.set(f.key, f)
  for (const f of remote) {
    const cur = map.get(f.key)
    if (!cur || f.updatedAt >= cur.updatedAt) map.set(f.key, f)
  }
  return [...map.values()]
}

export function mergeSnapshots(local: SyncSnapshot, remote: SyncSnapshot | null): SyncSnapshot {
  if (!remote) return local
  const settings = (local.settings.updatedAt ?? 0) >= (remote.settings?.updatedAt ?? 0) ? local.settings : remote.settings

  // Union of history, deduplicated by id, capped at the newest 5000 entries.
  const historyMap = new Map<string, SyncHistory>()
  for (const h of [...local.history, ...remote.history]) historyMap.set(h.id, h)
  const history = [...historyMap.values()].sort((a, b) => a.playedAt - b.playedAt).slice(-5000)

  // Metadata overrides: last write wins per song key.
  const overrideMap = new Map<string, SyncOverride>()
  for (const o of local.metadataOverrides) overrideMap.set(o.key, o)
  for (const o of remote.metadataOverrides) {
    const cur = overrideMap.get(o.key)
    if (!cur || o.updatedAt >= cur.updatedAt) overrideMap.set(o.key, o)
  }

  // Deleted playlists: tombstones with latest timestamp win over older playlist records.
  const tombMap = new Map<string, number>()
  for (const d of [...local.deletedPlaylists, ...remote.deletedPlaylists]) {
    tombMap.set(d.syncId, Math.max(d.deletedAt, tombMap.get(d.syncId) ?? 0))
  }
  const playlists = mergePlaylists(local.playlists, remote.playlists).filter((p) => (tombMap.get(p.syncId) ?? 0) < p.updatedAt)
  const deletedPlaylists = [...tombMap.entries()].map(([syncId, deletedAt]) => ({ syncId, deletedAt }))

  return {
    version: 1,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
    settings,
    playlists,
    favorites: mergeFavorites(local.favorites, remote.favorites),
    history,
    metadataOverrides: [...overrideMap.values()],
    deletedPlaylists
  }
}

/** Deterministic song key used for sync across devices. */
export function songSyncKey(song: { path: string; source: string; platform: string | null; externalId: string | null }): string {
  if (song.source === 'platform' && song.platform && song.externalId) return `${song.platform}:${song.externalId}`
  return song.path.replace(/\\/g, '/').toLowerCase()
}
