// Online lyrics lookup using LRCLIB (https://lrclib.net), a free lyrics database
// with synced (LRC) and plain lyrics. No account or API key is needed.
import { app } from 'electron'
import type { Song } from '../shared/types'
import { pickBestLyrics, type LrclibResult, type PickedLyrics } from '../shared/lyrics'

const LRCLIB_BASE = 'https://lrclib.net/api'
const userAgent = (): string => `Auralis/${app.getVersion()} (https://github.com/ecn2012/auralis)`
const TIMEOUT_MS = 9000

async function fetchJson(url: string): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent(), Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  let data: unknown = null
  const type = res.headers.get('content-type') || ''
  if (type.includes('json')) {
    try {
      data = await res.json()
    } catch {
      data = null
    }
  }
  return { ok: res.ok, status: res.status, data }
}

export async function lookupLyrics(song: Pick<Song, 'title' | 'artist' | 'album' | 'duration'>): Promise<PickedLyrics | null> {
  const title = (song.title || '').trim()
  const artist = (song.artist || '').trim()
  if (!title || !artist) return null
  // Ignore filenames like "track 01" as titles only if there is no artist info at all.
  if (/^track\s*\d+$/i.test(title) && !artist) return null
  const query = { title, artist, album: song.album || '', duration: Math.round(song.duration || 0) }

  // 1. Exact lookup (track + artist + duration/album).
  const exact = new URLSearchParams({ track_name: title, artist_name: artist })
  if (query.album) exact.set('album_name', query.album)
  if (query.duration > 0) exact.set('duration', String(query.duration))
  try {
    const res = await fetchJson(`${LRCLIB_BASE}/get?${exact.toString()}`)
    if (res.ok && res.data && typeof res.data === 'object') {
      const picked = pickBestLyrics([res.data as LrclibResult], query)
      if (picked) return picked
    }
  } catch (err) {
    console.warn('[lyrics] exact lookup failed:', (err as Error).message)
  }

  // 2. Search fallback and pick the best match by title, artist and duration.
  try {
    const search = new URLSearchParams({ track_name: title, artist_name: artist })
    const res = await fetchJson(`${LRCLIB_BASE}/search?${search.toString()}`)
    if (res.ok && Array.isArray(res.data)) {
      return pickBestLyrics((res.data as LrclibResult[]).slice(0, 15), query)
    }
  } catch (err) {
    console.warn('[lyrics] search failed:', (err as Error).message)
  }
  return null
}
