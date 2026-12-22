import type { ExternalContent, ExternalTrack } from '../../shared/types'
import type { UrlDetection } from '../../shared/url-detect'
import { baseContent, fetchJson, streamOnlyNote, type PlatformAdapter } from './types'

function developerToken(): string {
  return (process.env.AURALIS_APPLE_MUSIC_DEVELOPER_TOKEN || '').trim()
}
function storefront(): string {
  return (process.env.AURALIS_APPLE_MUSIC_STOREFRONT || 'us').trim().toLowerCase()
}
function art(artwork: any): string | null {
  if (!artwork?.url) return null
  return artwork.url.replace('{w}', '600').replace('{h}', '600').replace('{c}', 'bb').replace('{f}', 'jpg')
}

function mapSong(s: any): ExternalTrack {
  return {
    title: s.attributes?.name || 'Unknown title',
    artist: s.attributes?.artistName || 'Unknown Artist',
    album: s.attributes?.albumName || '',
    duration: Number(s.attributes?.durationInMillis || 0) / 1000,
    artworkUrl: art(s.attributes?.artwork),
    externalId: s.id || '',
    externalUrl: s.attributes?.url || '',
    streamOnly: true
  }
}

export const appleMusicAdapter: PlatformAdapter = {
  id: 'applemusic',
  name: 'Apple Music',
  description: 'Read-only catalog lookup with an Apple Music API developer token.',
  requiredEnv: ['AURALIS_APPLE_MUSIC_DEVELOPER_TOKEN'],
  notes:
    'Apple Music does not provide OAuth for third-party apps. Auralis uses a MusicKit developer token for catalog metadata only. Playback and offline listening stay inside Apple Music. No downloads.',
  capabilities: { auth: false, metadata: true, search: true, playlists: true, playbackHandoff: true, playback: false, downloads: false },
  staticAuth: true,
  isConfigured: () => !!developerToken(),
  async resolveAuthenticated(detection, tokens) {
    const token = tokens.accessToken || developerToken()
    const headers = { Authorization: `Bearer ${token}` }
    const sf = storefront()
    const { type, id, normalizedUrl } = detection
    if (!id) return null
    if (type === 'track') {
      const res = await fetchJson<any>(`https://api.music.apple.com/v1/catalog/${sf}/songs/${encodeURIComponent(id)}`, { headers })
      const item = res.data?.[0]
      if (!item) return null
      const track = mapSong(item)
      return baseContent({
        platform: 'applemusic',
        type: 'track',
        url: normalizedUrl,
        title: `${track.title} — ${track.artist}`,
        authorName: track.artist,
        artworkUrl: track.artworkUrl,
        tracks: [track],
        importable: true,
        notes: streamOnlyNote('Apple Music')
      })
    }
    if (type === 'album') {
      const res = await fetchJson<any>(`https://api.music.apple.com/v1/catalog/${sf}/albums/${encodeURIComponent(id)}?include=tracks`, { headers })
      const album = res.data?.[0]
      if (!album) return null
      const tracks: ExternalTrack[] = (album.relationships?.tracks?.data || []).map(mapSong)
      return baseContent({
        platform: 'applemusic',
        type: 'album',
        url: normalizedUrl,
        title: album.attributes?.name || 'Apple Music album',
        description: `${album.attributes?.artistName || ''} · ${tracks.length} tracks`,
        authorName: album.attributes?.artistName || '',
        artworkUrl: art(album.attributes?.artwork),
        tracks,
        importable: tracks.length > 0,
        notes: streamOnlyNote('Apple Music')
      })
    }
    if (type === 'playlist') {
      const res = await fetchJson<any>(`https://api.music.apple.com/v1/catalog/${sf}/playlists/${encodeURIComponent(id)}?include=tracks`, { headers })
      const pl = res.data?.[0]
      if (!pl) return null
      const tracks: ExternalTrack[] = (pl.relationships?.tracks?.data || []).map(mapSong)
      return baseContent({
        platform: 'applemusic',
        type: 'playlist',
        url: normalizedUrl,
        title: pl.attributes?.name || 'Apple Music playlist',
        description: `${pl.attributes?.curatorName || 'Apple Music'} · ${tracks.length} tracks`,
        authorName: pl.attributes?.curatorName || '',
        artworkUrl: art(pl.attributes?.artwork),
        tracks,
        importable: tracks.length > 0,
        notes: streamOnlyNote('Apple Music')
      })
    }
    return null
  },
  async resolvePublic(detection): Promise<ExternalContent | null> {
    // Apple Music links do not expose public metadata without a developer token.
    return baseContent({
      platform: 'applemusic',
      type: detection.type,
      url: detection.normalizedUrl,
      title: 'Apple Music link',
      notes:
        'Apple Music metadata needs a MusicKit developer token (AURALIS_APPLE_MUSIC_DEVELOPER_TOKEN). You can still open this link in Apple Music. ' +
        streamOnlyNote('Apple Music')
    })
  },
  async search(query, tokens) {
    const res = await fetchJson<any>(
      `https://api.music.apple.com/v1/catalog/${storefront()}/search?term=${encodeURIComponent(query)}&types=songs&limit=20`,
      { headers: { Authorization: `Bearer ${tokens.accessToken || developerToken()}` } }
    )
    return (res.results?.songs?.data || []).map(mapSong)
  }
}
