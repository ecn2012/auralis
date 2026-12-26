// Queue, shuffle and repeat rules, kept free of React and audio so they can be unit tested.
// The player store owns the audio and the state; it calls these helpers for every change.

export type RepeatMode = 'off' | 'one' | 'all'

/** Recently used queues saved to the settings record (each one is also a playlist). */
export const RECENT_QUEUE_LIMIT = 5

export interface QueueState<T> {
  /** Order the queue plays in. */
  queue: T[]
  /** Order the queue had before shuffle was turned on. */
  baseQueue: T[]
  index: number
  shuffle: boolean
  repeat: RepeatMode
}

type Get<T> = (item: T) => number

/** Fisher-Yates shuffle with an injectable random source so tests are deterministic. */
export function shuffled<T>(arr: T[], rng: () => number = Math.random): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/** Id of the track that played before `index`, skipping repeated copies of the same song. */
export function previousDistinct<T>(items: T[], index: number, get: Get<T>): number | null {
  if (index <= 0) return null
  const current = get(items[index])
  for (let i = index - 1; i >= 0; i--) {
    if (get(items[i]) !== current) return get(items[i])
  }
  return null
}

/**
 * New play order after shuffle is switched on. The current track stays first, the rest are
 * shuffled. When the first shuffled item would be the track that just played before the current
 * one, it is swapped with the next item so the same track does not play twice in a row.
 */
export function shuffleWithFirst<T>(items: T[], currentIndex: number, get: Get<T>, rng: () => number = Math.random): { queue: T[]; index: number } {
  if (!items.length) return { queue: [], index: 0 }
  const safeIndex = Math.min(Math.max(0, currentIndex), items.length - 1)
  const current = items[safeIndex]
  const rest = items.filter((_, i) => i !== safeIndex)
  const order = shuffled(rest, rng)
  const previous = previousDistinct(items, safeIndex, get)
  if (order.length > 1 && previous !== null && get(order[0]) === previous) {
    ;[order[0], order[1]] = [order[1], order[0]]
  }
  return { queue: [current, ...order], index: 0 }
}

/** Order to go back to when shuffle is switched off. */
export function unshuffle<T>(st: QueueState<T>, get: Get<T>): { queue: T[]; index: number } {
  const current = st.queue[st.index]
  const restored = st.baseQueue.length ? st.baseQueue : st.queue
  if (!current) return { queue: restored, index: 0 }
  const found = restored.findIndex((s) => get(s) === get(current))
  // The current track may have been added after shuffle started: keep a valid index.
  return { queue: restored, index: found >= 0 ? found : Math.max(0, Math.min(st.index, restored.length - 1)) }
}

/** The next queue index, or -1 when playback should stop at the end of the queue. */
export function nextIndex<T>(st: QueueState<T>, auto: boolean): number {
  const n = st.queue.length
  if (n === 0) return -1
  if (auto && st.repeat === 'one') return st.index
  if (st.repeat === 'all') return st.index + 1 >= n ? 0 : st.index + 1
  // Manual "next" always moves on, even with repeat off, and wraps to the first track.
  if (!auto) return st.index + 1 >= n ? 0 : st.index + 1
  return st.index + 1 < n ? st.index + 1 : -1
}

/** The previous index for "previous track"; restarts the current track when past `restartAfter` seconds. */
export function prevIndex<T>(st: QueueState<T>, currentTime: number, restartAfter = 3): { index: number; restart: boolean } {
  const n = st.queue.length
  if (n === 0) return { index: -1, restart: false }
  if (currentTime > restartAfter) return { index: st.index, restart: true }
  return { index: st.index - 1 < 0 ? n - 1 : st.index - 1, restart: false }
}

/**
 * Add a track after the current one (play next) or at the end of the queue.
 * "Play next" puts it right after the current track in the playing order, so it plays next
 * even when shuffle is on. In the unshuffled order it goes after the current track too.
 */
export function addToQueue<T>(st: QueueState<T>, song: T, playNext: boolean, get: Get<T>): { queue: T[]; baseQueue: T[]; index: number } {
  if (!st.queue.length) return { queue: [song], baseQueue: [song], index: 0 }
  const queue = [...st.queue]
  const baseQueue = st.baseQueue.length ? [...st.baseQueue] : [...st.queue]
  if (playNext) {
    queue.splice(st.index + 1, 0, song)
    const currentId = get(st.queue[st.index])
    const baseAt = baseQueue.findIndex((s) => get(s) === currentId)
    baseQueue.splice(baseAt >= 0 ? baseAt + 1 : baseQueue.length, 0, song)
  } else {
    queue.push(song)
    baseQueue.push(song)
  }
  return { queue, baseQueue, index: st.index }
}

export interface RemoveResult<T> {
  queue: T[]
  baseQueue: T[]
  index: number
  currentRemoved: boolean
}

/** Remove the queue item at `i`. Returns null when `i` is out of range. */
export function removeFromQueue<T>(st: QueueState<T>, i: number, get: Get<T>): RemoveResult<T> | null {
  if (i < 0 || i >= st.queue.length) return null
  const removedId = get(st.queue[i])
  const queue = st.queue.filter((_, idx) => idx !== i)
  // The unshuffled order loses this entry once no copy of the song is left in the queue.
  const baseQueue = st.baseQueue.filter((s) => get(s) !== removedId || queue.some((n) => get(n) === get(s)))
  if (!queue.length) return { queue: [], baseQueue: [], index: 0, currentRemoved: true }
  if (i === st.index) return { queue, baseQueue, index: Math.min(st.index, queue.length - 1), currentRemoved: true }
  return { queue, baseQueue, index: i < st.index ? st.index - 1 : st.index, currentRemoved: false }
}

/**
 * Move the queue item at `from` to `to`. The current track keeps playing: its index follows
 * the move. With shuffle on, the unshuffled order (baseQueue) gets the same move, so turning
 * shuffle off keeps the user's change.
 */
export function reorderQueue<T>(st: QueueState<T>, from: number, to: number, get: Get<T>): { queue: T[]; baseQueue: T[]; index: number } | null {
  const n = st.queue.length
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return null
  const currentId = get(st.queue[st.index])
  const move = <U>(list: U[]): U[] => {
    const next = [...list]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    return next
  }
  const queue = move(st.queue)
  const baseQueue = st.shuffle && st.baseQueue.length === n ? move(st.baseQueue) : [...queue]
  return { queue, baseQueue: st.shuffle ? baseQueue : [...queue], index: Math.max(0, queue.findIndex((s) => get(s) === currentId)) }
}

/** Clear the queue: keep only the current track (if any) so playback continues. */
export function clearQueue<T>(current: T | null): { queue: T[]; baseQueue: T[]; index: number } {
  return { queue: current ? [current] : [], baseQueue: current ? [current] : [], index: 0 }
}

/** Remove a song from the library from the queue. If it is playing, playback must stop. */
export function removeSongFromQueue<T>(st: QueueState<T>, songId: number, get: Get<T>): { queue: T[]; baseQueue: T[]; index: number; wasCurrent: boolean } {
  const wasCurrent = !!st.queue[st.index] && get(st.queue[st.index]) === songId
  const queue = st.queue.filter((s) => get(s) !== songId)
  const baseQueue = st.baseQueue.filter((s) => get(s) !== songId)
  return { queue, baseQueue, index: Math.max(0, Math.min(st.index, queue.length - 1)), wasCurrent }
}

/** True when there is a track to move to after the current one. */
export function hasNext<T>(st: QueueState<T>): boolean {
  return st.queue.length > 0 && (st.index + 1 < st.queue.length || st.repeat === 'all' || st.repeat === 'one')
}

export function hasPrevious<T>(st: QueueState<T>): boolean {
  return st.queue.length > 0
}

/** Songs that come after the current one in playing order. */
export function upNext<T>(queue: T[], index: number): Array<{ song: T; queueIndex: number }> {
  return queue.map((song, queueIndex) => ({ song, queueIndex })).filter((x) => x.queueIndex > index)
}

/** A recent queue saved to settings: playlist reference and the song ids in queue order. */
export interface RecentQueue {
  playlistId: number
  name: string
  songIds: number[]
  at: number
}

export function sanitizeRecentQueues(value: unknown): RecentQueue[] {
  if (!Array.isArray(value)) return []
  const out: RecentQueue[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const songIds = Array.isArray(raw.songIds) ? raw.songIds.filter((n): n is number => typeof n === 'number' && Number.isInteger(n)) : []
    if (!songIds.length) continue
    if (typeof raw.playlistId !== 'number' || !Number.isInteger(raw.playlistId)) continue
    if (out.some((q) => q.playlistId === raw.playlistId)) continue
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 120) : 'Queue'
    const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0
    out.push({ playlistId: raw.playlistId, name, songIds: songIds.slice(0, 500), at })
  }
  return out.sort((a, b) => b.at - a.at).slice(0, RECENT_QUEUE_LIMIT)
}

/** Add a saved queue to the recent list, newest first, replacing an older entry for the same playlist. */
export function addRecentQueue(list: RecentQueue[], entry: RecentQueue): RecentQueue[] {
  const cleaned = sanitizeRecentQueues(list).filter((q) => q.playlistId !== entry.playlistId)
  return sanitizeRecentQueues([entry, ...cleaned]).slice(0, RECENT_QUEUE_LIMIT)
}

/** Name for a queue saved as a playlist, unique among the existing playlist names. */
export function defaultQueueName(basedOn: string, now: number, existingNames: string[] = []): string {
  const date = new Date(now)
  const pad = (n: number): string => String(n).padStart(2, '0')
  const base = (basedOn || 'Queue').trim().slice(0, 60)
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  let name = `${base} · ${stamp}`
  let n = 2
  while (existingNames.includes(name)) name = `${base} · ${stamp} (${n++})`
  return name
}
