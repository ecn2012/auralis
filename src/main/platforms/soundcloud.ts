import type { ExternalContent, ExternalTrack } from '../../shared/types'
import type { UrlDetection } from '../../shared/url-detect'
import { baseContent, fetchJson, streamOnlyNote, type AuthContext, type PlatformAdapter } from './types'
import { toBasicAuth } from './oauth'

function clientId(): string {
  return (process.env.AURALIS_SOUNDCLOUD_CLIENT_ID || '').trim()
}
function clientSecret(): string {
  return (process.env.AURALIS_SOUNDCLOUD_CLIENT_SECRET || '').trim()
}
function redirectUriEnv(): string {
  return process.env.AURALIS_SOUNDCLOUD_REDIRECT_URI || 'http://127.0.0.1:8888/callback'
}

function upgradeArtwork(url: string | null | undefined): string | null {
  if (!url) return null
  return url.replace('-large', '-t500x500')
}

function mapTrack(t: any): ExternalTrack {
  return {
    title: t.title || 'Unknown title',
    artist: t.user?.username || t.user?.full_name || 'Unknown Artist',
    album: '',
    duration: Number(t.duration || 0) / 1000,
    artworkUrl: upgradeArtwork(t.artwork_url || t.user?.avatar_url),
    externalId: String(t.id),
    externalUrl: t.permalink_url || '',
    streamOnly: true
  }
}

async function publicLookup(detection: UrlDetection): Promise<ExternalContent> {
  let oembed: any = null
  try {
    oembed = await fetchJson(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(detection.normalizedUrl)}`)
  } catch {
    oembed = null
  }
  const title = oembed?.title || detection.label
  const base = baseContent({
    platform: 'soundcloud',
    type: detection.type,
    url: detection.normalizedUrl,
    title,
    artworkUrl: oembed?.thumbnail_url || null,
    authorName: oembed?.author_name || '',
    notes:
      'Public SoundCloud metadata is read from SoundCloud’s oEmbed endpoint. Connect SoundCloud for playlist import and search. ' +
      streamOnlyNote('SoundCloud')
  })
  if (detection.type === 'track' && oembed) {
    base.tracks = [
      {
        title,
        artist: oembed.author_name || 'SoundCloud',
        album: '',
        duration: 0,
        artworkUrl: oembed.thumbnail_url || null,
        externalId: detection.id,
        externalUrl: detection.normalizedUrl,
        streamOnly: true
      }
    ]
    base.importable = true
  }
  return base
}

export const soundcloudAdapter: PlatformAdapter = {
  id: 'soundcloud',
  name: 'SoundCloud',
  description: 'Resolve SoundCloud tracks and playlists with your account.',
  requiredEnv: ['AURALIS_SOUNDCLOUD_CLIENT_ID', 'AURALIS_SOUNDCLOUD_CLIENT_SECRET'],
  notes:
    'Uses SoundCloud OAuth 2.1 (PKCE) and the SoundCloud API. Protected streams are not downloaded. Imported items open in SoundCloud for authorised playback.',
  capabilities: { auth: true, metadata: true, search: true, playlists: true, playbackHandoff: true, playback: false, downloads: false },
  isConfigured: () => !!clientId() && !!clientSecret(),
  buildAuthUrl({ state, codeChallenge }: AuthContext) {
    const params = new URLSearchParams({
      client_id: clientId(),
      redirect_uri: redirectUriEnv(),
      response_type: 'code',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state
    })
    return `https://secure.soundcloud.com/authorize?${params.toString()}`
  },
  async exchangeCode({ code, redirectUri, codeVerifier }) {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier
    })
    const res = await fetchJson<any>('https://secure.soundcloud.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: toBasicAuth(clientId(), clientSecret()) },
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
    if (!tokens.refreshToken) throw new Error('SoundCloud session expired. Please reconnect.')
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken })
    const res = await fetchJson<any>('https://secure.soundcloud.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: toBasicAuth(clientId(), clientSecret()) },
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
    const me = await fetchJson<any>('https://api.soundcloud.com/me', { headers: { Authorization: `OAuth ${tokens.accessToken}` } })
    return {
      displayName: me.username || me.full_name || 'SoundCloud user',
      email: me.email || '',
      avatarUrl: upgradeArtwork(me.avatar_url)
    }
  },
  async resolveAuthenticated(detection, tokens) {
    const headers = { Authorization: `OAuth ${tokens.accessToken}` }
    const type = detection.type === 'track' || detection.type === 'playlist' ? detection.type : 'track'
    const res = await fetchJson<any>(`https://api.soundcloud.com/resolve?url=${encodeURIComponent(detection.normalizedUrl)}`, { headers })
    if (res.kind === 'track') {
      const track = mapTrack(res)
      track.artworkUrl = upgradeArtwork(res.artwork_url) || track.artworkUrl
      return baseContent({
        platform: 'soundcloud',
        type: 'track',
        url: detection.normalizedUrl,
        title: `${track.title} — ${track.artist}`,
        artworkUrl: track.artworkUrl,
        authorName: track.artist,
        tracks: [track],
        importable: true,
        notes: streamOnlyNote('SoundCloud')
      })
    }
    if (res.kind === 'playlist') {
      const tracks: ExternalTrack[] = (res.tracks || []).map((t: any) => ({ ...mapTrack(t), album: res.title || '' }))
      return baseContent({
        platform: 'soundcloud',
        type: 'playlist',
        url: detection.normalizedUrl,
        title: res.title || 'SoundCloud playlist',
        description: `${res.user?.username || ''} · ${tracks.length} tracks`,
        artworkUrl: upgradeArtwork(res.artwork_url) || tracks[0]?.artworkUrl || null,
        authorName: res.user?.username || '',
        tracks,
        importable: tracks.length > 0,
        notes: streamOnlyNote('SoundCloud')
      })
    }
    return baseContent({ platform: 'soundcloud', type, url: detection.normalizedUrl, title: res.title || detection.label, notes: streamOnlyNote('SoundCloud') })
  },
  resolvePublic: publicLookup,
  async search(query, tokens) {
    const res = await fetchJson<any>(`https://api.soundcloud.com/tracks?q=${encodeURIComponent(query)}&limit=20&linked_partitioning=1`, {
      headers: { Authorization: `OAuth ${tokens.accessToken}` }
    })
    const items = Array.isArray(res) ? res : res.collection || []
    return items.map(mapTrack)
  }
}
