// Pure helpers for picking the best online lyrics match (LRCLIB response shape).
// Shared by the main-process lyrics lookup and unit tests.

export interface LrclibResult {
  id?: number
  trackName?: string
  artistName?: string
  albumName?: string
  duration?: number
  instrumental?: boolean
  syncedLyrics?: string | null
  plainLyrics?: string | null
}

export interface LyricsQuery {
  title: string
  artist: string
  album?: string
  duration?: number
}

export interface PickedLyrics {
  lyrics: string
  synced: boolean
  score: number
}

function normalize(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(feat|ft|featuring)\.?\s.+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function words(value: string): string[] {
  const n = normalize(value)
  return n ? n.split(' ').filter(Boolean) : []
}

/** Similarity 0..1 between two names, using exact match, containment and word overlap. */
export function nameSimilarity(a: string, b: string): number {
  const na = normalize(a)
  const nb = normalize(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  if (na.includes(nb) || nb.includes(na)) return 0.8
  const wa = words(a)
  const wb = words(b)
  if (!wa.length || !wb.length) return 0
  const setB = new Set(wb)
  const shared = wa.filter((w) => setB.has(w)).length
  return shared / Math.max(wa.length, wb.length)
}

export function scoreLyricsCandidate(item: LrclibResult, query: LyricsQuery): number {
  const title = nameSimilarity(query.title, item.trackName || '')
  if (title <= 0) return 0
  const artist = nameSimilarity(query.artist, item.artistName || '')
  let score = title * 60 + artist * 40
  if (query.album && item.albumName && normalize(query.album) === normalize(item.albumName)) score += 10
  const durs = [query.duration || 0, item.duration || 0]
  if (durs[0] > 0 && durs[1] > 0) {
    const diff = Math.abs(durs[0] - durs[1])
    score += Math.max(0, 25 - diff * 1.5)
  }
  if ((item.syncedLyrics || '').trim()) score += 12
  return score
}

/** Picks the best result that actually has lyrics. Instrumental tracks are skipped. */
export function pickBestLyrics(items: LrclibResult[], query: LyricsQuery): PickedLyrics | null {
  if (!Array.isArray(items) || !items.length) return null
  let best: PickedLyrics | null = null
  for (const item of items) {
    if (!item || item.instrumental) continue
    const synced = (item.syncedLyrics || '').trim()
    const plain = (item.plainLyrics || '').trim()
    const lyrics = synced || plain
    if (!lyrics) continue
    const score = scoreLyricsCandidate(item, query)
    // Require at least a plausible title match so unrelated results are not saved.
    if (nameSimilarity(query.title, item.trackName || '') < 0.4) continue
    if (!best || score > best.score) best = { lyrics, synced: !!synced, score }
  }
  return best
}
