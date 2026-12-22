import type { ExternalContent, ExternalTrack } from '../../shared/types'
import type { UrlDetection } from '../../shared/url-detect'
import { baseContent, fetchJson, parseIsoDuration, streamOnlyNote, type AuthContext, type PlatformAdapter } from './types'

const API = 'https://www.googleapis.com/youtube/v3'

function clientId(): string {
  return (process.env.AURALIS_GOOGLE_CLIENT_ID || '').trim()
}
function clientSecret(): string {
  return (process.env.AURALIS_GOOGLE_CLIENT_SECRET || '').trim()
}
function redirectUriEnv(): string {
  return process.env.AURALIS_GOOGLE_REDIRECT_URI || 'http://127.0.0.1:8888/callback'
}

function bestThumb(thumbs: any): string | null {
  return thumbs?.maxres?.url || thumbs?.high?.url || thumbs?.medium?.url || thumbs?.default?.url || null
}

function mapVideo(item: any): ExternalTrack {
  const id = typeof item.id === 'string' ? item.id : item.id?.videoId
  const sn = item.snippet || {}
  return {
    title: sn.title || 'Unknown title',
    artist: sn.videoOwnerChannelTitle || sn.channelTitle || 'Unknown Artist',
    album: '',
    duration: 0,
    artworkUrl: bestThumb(sn.thumbnails),
    externalId: id,
    externalUrl: `https://music.youtube.com/watch?v=${id}`,
    streamOnly: true
  }
}

async function publicLookup(detection: UrlDetection): Promise<ExternalContent> {
  const notes =
    'YouTube Music has no public music-only API. Connect Google (YouTube Data API v3) in Settings for metadata and playlist import. ' + streamOnlyNote('YouTube Music')
  if ((detection.type === 'video' || detection.type === 'track') && detection.id) {
    let oembed: any = null
    try {
      oembed = await fetchJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${detection.id}`)}&format=json`)
    } catch {
      oembed = null
    }
    const title = oembed?.title || 'YouTube video'
    const track: ExternalTrack = {
      title,
      artist: oembed?.author_name || 'YouTube',
      album: '',
      duration: 0,
      artworkUrl: oembed?.thumbnail_url || null,
      externalId: detection.id,
      externalUrl: detection.normalizedUrl,
      streamOnly: true
    }
    return baseContent({
      platform: 'youtube',
      type: 'video',
      url: detection.normalizedUrl,
      title,
      artworkUrl: oembed?.thumbnail_url || null,
      authorName: oembed?.author_name || '',
      tracks: [track],
      importable: true,
      notes
    })
  }
  return baseContent({
    platform: 'youtube',
    type: detection.type,
    url: detection.normalizedUrl,
    title: detection.label,
    notes
  })
}

export const youtubeAdapter: PlatformAdapter = {
  id: 'youtube',
  name: 'YouTube Music',
  description: 'Look up tracks and playlists with the official YouTube Data API v3.',
  requiredEnv: ['AURALIS_GOOGLE_CLIENT_ID'],
  notes:
    'Uses Google OAuth 2.0 (PKCE) and YouTube Data API v3. Google does not offer a separate YouTube Music API. Streams are protected: Auralis imports metadata as links and opens playback in YouTube Music. Downloading YouTube content is not supported.',
  capabilities: { auth: true, metadata: true, search: true, playlists: true, playbackHandoff: true, playback: false, downloads: false },
  isConfigured: () => !!clientId(),
  buildAuthUrl({ state, codeChallenge }: AuthContext) {
    const params = new URLSearchParams({
      client_id: clientId(),
      redirect_uri: redirectUriEnv(),
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email',
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256'
    })
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  },
  async exchangeCode({ code, redirectUri, codeVerifier }) {
    const body = new URLSearchParams({
      client_id: clientId(),
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier
    })
    if (clientSecret()) body.set('client_secret', clientSecret())
    const res = await fetchJson<any>('https://oauth2.googleapis.com/token', {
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
  async refreshTokens(tokens) {
    if (!tokens.refreshToken) throw new Error('Google session expired. Please reconnect.')
    const body = new URLSearchParams({
      client_id: clientId(),
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken
    })
    if (clientSecret()) body.set('client_secret', clientSecret())
    const res = await fetchJson<any>('https://oauth2.googleapis.com/token', {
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
    const me = await fetchJson<any>('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.accessToken}` }
    })
    return { displayName: me.name || me.email || 'Google user', email: me.email || '', avatarUrl: me.picture || null }
  },
  async resolveAuthenticated(detection, tokens) {
    const headers = { Authorization: `Bearer ${tokens.accessToken}` }
    const { type, id, normalizedUrl } = detection
    if (!id) return null
    if (type === 'video' || type === 'track') {
      const res = await fetchJson<any>(`${API}/videos?part=snippet,contentDetails&id=${encodeURIComponent(id)}`, { headers })
      const item = res.items?.[0]
      if (!item) return null
      const track = mapVideo(item)
      track.duration = parseIsoDuration(item.contentDetails?.duration)
      return baseContent({
        platform: 'youtube',
        type: 'video',
        url: normalizedUrl,
        title: track.title,
        authorName: track.artist,
        artworkUrl: track.artworkUrl,
        tracks: [track],
        importable: true,
        notes: streamOnlyNote('YouTube Music')
      })
    }
    if (type === 'playlist') {
      const [plRes, itemsRes] = await Promise.all([
        fetchJson<any>(`${API}/playlists?part=snippet&id=${encodeURIComponent(id)}`, { headers }),
        fetchJson<any>(`${API}/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${encodeURIComponent(id)}`, { headers })
      ])
      const pl = plRes.items?.[0]
      const tracks: ExternalTrack[] = (itemsRes.items || []).map((it: any) => {
        const t = mapVideo(it)
        t.duration = parseIsoDuration(it.contentDetails?.duration)
        return t
      })
      return baseContent({
        platform: 'youtube',
        type: 'playlist',
        url: normalizedUrl,
        title: pl?.snippet?.title || 'YouTube Music playlist',
        description: `${pl?.snippet?.channelTitle || 'YouTube'} · ${pl?.contentDetails?.itemCount ?? tracks.length} items`,
        artworkUrl: tracks[0]?.artworkUrl || bestThumb(pl?.snippet?.thumbnails),
        authorName: pl?.snippet?.channelTitle || '',
        tracks,
        importable: tracks.length > 0,
        notes: streamOnlyNote('YouTube Music')
      })
    }
    return null
  },
  resolvePublic: publicLookup,
  async search(query, tokens) {
    const res = await fetchJson<any>(`${API}/search?part=snippet&type=video&maxResults=20&q=${encodeURIComponent(query)}`, {
      headers: { Authorization: `Bearer ${tokens.accessToken}` }
    })
    return (res.items || []).map(mapVideo)
  }
}
