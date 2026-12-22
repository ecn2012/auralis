// Pure helpers for detecting music platforms and content types from URLs.
// Shared between the main process, renderer and unit tests.

export type DetectedPlatform = 'spotify' | 'youtube' | 'soundcloud' | 'audiomack' | 'applemusic' | 'direct' | 'unknown'

export interface UrlDetection {
  platform: DetectedPlatform
  type: 'track' | 'album' | 'playlist' | 'artist' | 'video' | 'channel' | 'unknown'
  id: string
  normalizedUrl: string
  label: string
}

export const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg', '.opus']

export function isAudioFile(filePath: string): boolean {
  const lower = filePath.toLowerCase().split('?')[0]
  return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export function audioExtension(urlOrPath: string): string | null {
  const clean = urlOrPath.toLowerCase().split('?')[0].split('#')[0]
  for (const ext of AUDIO_EXTENSIONS) {
    if (clean.endsWith(ext)) return ext.slice(1)
  }
  return null
}

function parse(url: string): URL | null {
  try {
    const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`
    return new URL(withProto)
  } catch {
    return null
  }
}

export function detectUrl(input: string): UrlDetection {
  const raw = input.trim()
  const unknown: UrlDetection = { platform: 'unknown', type: 'unknown', id: '', normalizedUrl: raw, label: 'Unsupported link' }
  if (!raw) return unknown

  const u = parse(raw)
  if (!u) return unknown
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const path = u.pathname.replace(/\/+$/, '')
  const seg = path.split('/').filter(Boolean)

  // Direct audio files
  if (audioExtension(u.href) && /^https?:$/.test(u.protocol)) {
    const file = seg[seg.length - 1] || 'audio'
    return { platform: 'direct', type: 'track', id: file, normalizedUrl: u.href, label: 'Direct audio file' }
  }

  // Spotify
  if (host === 'open.spotify.com' || host === 'play.spotify.com') {
    const kind = seg[0]
    const id = (seg[1] || '').split('?')[0]
    if (kind === 'track' && id) return { platform: 'spotify', type: 'track', id, normalizedUrl: `https://open.spotify.com/track/${id}`, label: 'Spotify track' }
    if (kind === 'album' && id) return { platform: 'spotify', type: 'album', id, normalizedUrl: `https://open.spotify.com/album/${id}`, label: 'Spotify album' }
    if (kind === 'playlist' && id) return { platform: 'spotify', type: 'playlist', id, normalizedUrl: `https://open.spotify.com/playlist/${id}`, label: 'Spotify playlist' }
    if (kind === 'artist' && id) return { platform: 'spotify', type: 'artist', id, normalizedUrl: `https://open.spotify.com/artist/${id}`, label: 'Spotify artist' }
    return { ...unknown, platform: 'spotify', label: 'Spotify link' }
  }

  // YouTube / YouTube Music
  if (host === 'music.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    const v = u.searchParams.get('v')
    const list = u.searchParams.get('list')
    if (host === 'youtu.be' && seg[0]) {
      const id = seg[0]
      return { platform: 'youtube', type: 'video', id, normalizedUrl: `https://music.youtube.com/watch?v=${id}`, label: 'YouTube Music track' }
    }
    if (list && (path.startsWith('/playlist') || !v)) {
      return {
        platform: 'youtube',
        type: 'playlist',
        id: list,
        normalizedUrl: `https://music.youtube.com/playlist?list=${list}`,
        label: 'YouTube Music playlist'
      }
    }
    if (v) {
      return { platform: 'youtube', type: 'video', id: v, normalizedUrl: `https://music.youtube.com/watch?v=${v}`, label: 'YouTube Music track' }
    }
    if (seg[0] === 'channel' && seg[1]) {
      return { platform: 'youtube', type: 'channel', id: seg[1], normalizedUrl: raw, label: 'YouTube channel' }
    }
    return { ...unknown, platform: 'youtube', label: 'YouTube link' }
  }

  // SoundCloud
  if (host === 'soundcloud.com' || host === 'm.soundcloud.com' || host === 'on.soundcloud.com') {
    if (seg.length >= 2) {
      const isSet = seg[1] === 'sets' && seg[2]
      return {
        platform: 'soundcloud',
        type: isSet ? 'playlist' : 'track',
        id: isSet ? `${seg[0]}/sets/${seg[2]}` : `${seg[0]}/${seg[1]}`,
        normalizedUrl: `https://soundcloud.com/${isSet ? `${seg[0]}/sets/${seg[2]}` : `${seg[0]}/${seg[1]}`}`,
        label: isSet ? 'SoundCloud playlist' : 'SoundCloud track'
      }
    }
    return { ...unknown, platform: 'soundcloud', label: 'SoundCloud link' }
  }

  // Audiomack
  if (host === 'audiomack.com' || host === 'www.audiomack.com') {
    // audiomack.com/<artist>/<song|album|playlist>/<slug>
    const [artist, kind, slug] = seg
    if (artist && kind && slug) {
      const type = kind === 'album' ? 'album' : kind === 'playlist' ? 'playlist' : 'track'
      return {
        platform: 'audiomack',
        type,
        id: `${artist}/${kind}/${slug}`,
        normalizedUrl: `https://audiomack.com/${artist}/${kind}/${slug}`,
        label: `Audiomack ${type}`
      }
    }
    return { ...unknown, platform: 'audiomack', label: 'Audiomack link' }
  }

  // Apple Music
  if (host === 'music.apple.com') {
    const kindIdx = seg.findIndex((s) => ['song', 'album', 'playlist', 'artist', 'music-video'].includes(s))
    if (kindIdx >= 0) {
      const kind = seg[kindIdx]
      const tail = seg.slice(kindIdx + 1)
      const numeric = [...tail].reverse().find((part) => /^\d+$/.test(part))
      let id = numeric || tail[0] || ''
      const trackParam = u.searchParams.get('i')
      let type: 'track' | 'album' | 'playlist' | 'artist' = kind === 'song' || kind === 'music-video' ? 'track' : kind === 'album' ? 'album' : kind === 'playlist' ? 'playlist' : 'artist'
      if (kind === 'album' && trackParam) {
        type = 'track'
        id = trackParam
      }
      return {
        platform: 'applemusic',
        type,
        id,
        normalizedUrl: u.origin + u.pathname + u.search,
        label: `Apple Music ${type}`
      }
    }
    return { ...unknown, platform: 'applemusic', label: 'Apple Music link' }
  }

  return unknown
}

export const PLATFORM_NAMES: Record<string, string> = {
  spotify: 'Spotify',
  youtube: 'YouTube Music',
  soundcloud: 'SoundCloud',
  audiomack: 'Audiomack',
  applemusic: 'Apple Music',
  direct: 'Direct audio',
  local: 'Local'
}
