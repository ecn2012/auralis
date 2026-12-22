import type { ExternalContent, ExternalTrack } from '../../shared/types'
import type { UrlDetection } from '../../shared/url-detect'
import { baseContent, fetchJson, HttpError, streamOnlyNote, type AuthContext, type OAuthTokens, type PlatformAdapter } from './types'
import { redirectUri } from './oauth'

const AUTH_URL = 'https://accounts.spotify.com/authorize'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const API = 'https://api.spotify.com/v1'
const SCOPES = ['user-read-private', 'user-read-email', 'playlist-read-private']

function clientId(): string {
  return (process.env.AURALIS_SPOTIFY_CLIENT_ID || '').trim()
}

function mapTrack(t: any): ExternalTrack | null {
  if (!t || !t.id) return null
  const artists = (t.artists || []).map((a: any) => a.name).filter(Boolean).join(', ')
  return {
    title: t.name || 'Unknown title',
    artist: artists || 'Unknown Artist',
    album: t.album?.name || '',
    duration: Number(t.duration_ms || 0) / 1000,
    artworkUrl: t.album?.images?.[0]?.url || null,
    externalId: t.id,
    externalUrl: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`,
    streamOnly: true
  }
}

async function publicLookup(detection: UrlDetection): Promise<ExternalContent> {
  let oembed: any = null
  try {
    oembed = await fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(detection.normalizedUrl)}`)
  } catch {
    oembed = null
  }
  const title = oembed?.title || `${detection.label}`
  const artwork = oembed?.thumbnail_url || null
  const base = baseContent({
    platform: 'spotify',
    type: detection.type,
    url: detection.normalizedUrl,
    title,
    artworkUrl: artwork,
    authorName: oembed?.provider_name || 'Spotify',
    importable: detection.type === 'track' && !!detection.id,
    playable: false,
    downloadable: false,
    notes:
      'Spotify does not offer public metadata for this link type without an account. Connect Spotify in Settings to import full track and playlist information. ' +
      streamOnlyNote('Spotify')
  })
  const looksLikeId = /^[a-zA-Z0-9]{22}$/.test(detection.id)
  if (detection.type === 'track' && looksLikeId) {
    base.tracks = [
      {
        title,
        artist: 'Spotify',
        album: '',
        duration: 0,
        artworkUrl: artwork,
        externalId: detection.id,
        externalUrl: detection.normalizedUrl,
        streamOnly: true
      }
    ]
  }
  return base
}

export const spotifyAdapter: PlatformAdapter = {
  id: 'spotify',
  name: 'Spotify',
  description: 'Import track, album and playlist information from your Spotify account.',
  requiredEnv: ['AURALIS_SPOTIFY_CLIENT_ID'],
  notes:
    'Uses the official Spotify Web API with OAuth 2.0 PKCE. Spotify streams are protected: imported items open in Spotify for playback. Offline listening uses Spotify’s own offline feature.',
  capabilities: { auth: true, metadata: true, search: true, playlists: true, playbackHandoff: true, playback: false, downloads: false },
  isConfigured: () => !!clientId(),
  buildAuthUrl({ redirectUri: redirect, state, codeChallenge }: AuthContext) {
    const params = new URLSearchParams({
      client_id: clientId(),
      response_type: 'code',
      redirect_uri: redirect,
      scope: SCOPES.join(' '),
      code_challenge_method: 'S256',
      code_challenge: codeChallenge,
      state
    })
    return `${AUTH_URL}?${params.toString()}`
  },
  async exchangeCode({ code, redirectUri: redirect, codeVerifier }) {
    const body = new URLSearchParams({
      client_id: clientId(),
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirect,
      code_verifier: codeVerifier
    })
    const res = await fetchJson<any>(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    })
    return {
      accessToken: res.access_token,
      refreshToken: res.refresh_token || '',
      expiresAt: res.expires_in ? Date.now() + Number(res.expires_in) * 1000 : null,
      scopes: String(res.scope || '').split(' ').filter(Boolean)
    }
  },
  async refreshTokens(tokens: OAuthTokens) {
    if (!tokens.refreshToken) throw new Error('Spotify session expired. Please reconnect.')
    const body = new URLSearchParams({
      client_id: clientId(),
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken
    })
    const res = await fetchJson<any>(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    })
    return {
      accessToken: res.access_token,
      refreshToken: res.refresh_token || tokens.refreshToken,
      expiresAt: res.expires_in ? Date.now() + Number(res.expires_in) * 1000 : null,
      scopes: tokens.scopes
    }
  },
  async fetchProfile(tokens) {
    const me = await fetchJson<any>(`${API}/me`, { headers: { Authorization: `Bearer ${tokens.accessToken}` } })
    return {
      displayName: me.display_name || me.id || 'Spotify user',
      email: me.email || '',
      avatarUrl: me.images?.[0]?.url || null,
      plan: me.product ? `Spotify ${me.product}` : undefined
    }
  },
  async resolveAuthenticated(detection, tokens) {
    const headers = { Authorization: `Bearer ${tokens.accessToken}` }
    const { type, id, normalizedUrl } = detection
    if (!id) return null
    if (type === 'track') {
      const t = await fetchJson<any>(`${API}/tracks/${id}`, { headers })
      const mapped = mapTrack(t)
      if (!mapped) return null
      return baseContent({
        platform: 'spotify',
        type: 'track',
        url: normalizedUrl,
        title: `${mapped.title} — ${mapped.artist}`,
        artworkUrl: mapped.artworkUrl,
        authorName: mapped.artist,
        tracks: [mapped],
        importable: true,
        notes: streamOnlyNote('Spotify')
      })
    }
    if (type === 'album') {
      const album = await fetchJson<any>(`${API}/albums/${id}`, { headers })
      const tracks: ExternalTrack[] = (album.tracks?.items || [])
        .map((t: any) =>
          t?.id
            ? {
                title: t.name,
                artist: (t.artists || album.artists || []).map((a: any) => a.name).join(', ') || 'Unknown Artist',
                album: album.name,
                duration: Number(t.duration_ms || 0) / 1000,
                artworkUrl: album.images?.[0]?.url || null,
                externalId: t.id,
                externalUrl: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`,
                streamOnly: true
              }
            : null
        )
        .filter(Boolean)
      return baseContent({
        platform: 'spotify',
        type: 'album',
        url: normalizedUrl,
        title: album.name,
        description: `${(album.artists || []).map((a: any) => a.name).join(', ')} · ${tracks.length} tracks · ${album.release_date || ''}`.trim(),
        artworkUrl: album.images?.[0]?.url || null,
        authorName: (album.artists || []).map((a: any) => a.name).join(', '),
        tracks,
        importable: tracks.length > 0,
        notes: streamOnlyNote('Spotify')
      })
    }
    if (type === 'playlist') {
      const pl = await fetchJson<any>(`${API}/playlists/${id}`, { headers })
      const items: any[] = pl.tracks?.items || []
      const tracks = items.map((it) => mapTrack(it?.track)).filter((t): t is ExternalTrack => !!t)
      return baseContent({
        platform: 'spotify',
        type: 'playlist',
        url: normalizedUrl,
        title: pl.name || 'Spotify playlist',
        description: `${pl.owner?.display_name || 'Spotify'} · ${pl.tracks?.total ?? tracks.length} tracks`,
        artworkUrl: pl.images?.[0]?.url || null,
        authorName: pl.owner?.display_name || '',
        tracks,
        importable: tracks.length > 0,
        notes: streamOnlyNote('Spotify')
      })
    }
    if (type === 'artist') {
      const artist = await fetchJson<any>(`${API}/artists/${id}`, { headers })
      return baseContent({
        platform: 'spotify',
        type: 'artist',
        url: normalizedUrl,
        title: artist.name,
        description: `${Number(artist.followers?.total || 0).toLocaleString()} followers · ${(artist.genres || []).slice(0, 3).join(', ')}`,
        artworkUrl: artist.images?.[0]?.url || null,
        authorName: artist.name,
        importable: false,
        notes: 'Open the artist in Spotify to browse their music.'
      })
    }
    return null
  },
  resolvePublic: publicLookup,
  async search(query, tokens) {
    const res = await fetchJson<any>(`${API}/search?q=${encodeURIComponent(query)}&type=track&limit=20`, {
      headers: { Authorization: `Bearer ${tokens.accessToken}` }
    })
    return (res.tracks?.items || []).map(mapTrack).filter((t: ExternalTrack | null): t is ExternalTrack => !!t)
  }
}

export { HttpError }
