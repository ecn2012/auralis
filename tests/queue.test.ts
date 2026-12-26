import { describe, expect, it } from 'vitest'
import {
  addRecentQueue,
  addToQueue,
  clearQueue,
  defaultQueueName,
  hasNext,
  hasPrevious,
  nextIndex,
  prevIndex,
  removeFromQueue,
  removeSongFromQueue,
  reorderQueue,
  sanitizeRecentQueues,
  shuffleWithFirst,
  shuffled,
  unshuffle,
  upNext,
  type QueueState
} from '../src/shared/queue'

interface S {
  id: number
  title: string
}
const s = (id: number): S => ({ id, title: `Song ${id}` })
const get = (x: S): number => x.id
const st = (ids: number[], index = 0, shuffle = false, repeat: QueueState<S>['repeat'] = 'off', base?: number[]): QueueState<S> => ({
  queue: ids.map(s),
  baseQueue: (base ?? ids).map(s),
  index,
  shuffle,
  repeat
})
const ids = (list: S[]): number[] => list.map(get)

/** Deterministic random source: always picks the last candidate first, then works backward. */
const zeroRng = (): number => 0

describe('queue management', () => {
  it('plays next right after the current track, even when shuffled', () => {
    const base = st([1, 2, 3], 1, false)
    const next = addToQueue(base, s(9), true, get)
    expect(ids(next.queue)).toEqual([1, 2, 9, 3])
    expect(ids(next.baseQueue)).toEqual([1, 2, 9, 3])
    expect(next.index).toBe(1)
    // With shuffle on, the playing order is what matters.
    const shuf = st([1, 2, 3], 1, true, 'off', [1, 2, 3])
    const shufNext = addToQueue(shuf, s(9), true, get)
    expect(shufNext.queue[shufNext.index]).toMatchObject({ id: 2 })
    expect(ids(shufNext.queue)[2]).toBe(9)
    expect(ids(shufNext.baseQueue)).toEqual([1, 2, 9, 3])
  })

  it('adds to the end for "add to queue" and starts a queue when it is empty', () => {
    const next = addToQueue(st([1, 2, 3], 1), s(9), false, get)
    expect(ids(next.queue)).toEqual([1, 2, 3, 9])
    expect(next.index).toBe(1)
    const empty = addToQueue(st([], 0), s(9), false, get)
    expect(ids(empty.queue)).toEqual([9])
    expect(empty.index).toBe(0)
  })

  it('removes an individual track and keeps the current index correct', () => {
    // Remove a track before the current one: index follows the current track.
    const r1 = removeFromQueue(st([1, 2, 3, 4], 2), 0, get)!
    expect(ids(r1.queue)).toEqual([2, 3, 4])
    expect(r1.index).toBe(1)
    expect(get(r1.queue[r1.index])).toBe(3)
    expect(r1.currentRemoved).toBe(false)
    // Remove a track after the current one: index stays.
    const r2 = removeFromQueue(st([1, 2, 3, 4], 1), 3, get)!
    expect(ids(r2.queue)).toEqual([1, 2, 3])
    expect(r2.index).toBe(1)
    // Remove the current track: the next one takes its place.
    const r3 = removeFromQueue(st([1, 2, 3], 1), 1, get)!
    expect(ids(r3.queue)).toEqual([1, 3])
    expect(r3.index).toBe(1)
    expect(get(r3.queue[r3.index])).toBe(3)
    expect(r3.currentRemoved).toBe(true)
    // Removing the last remaining track empties the queue.
    const r4 = removeFromQueue(st([1], 0), 0, get)!
    expect(r4.queue).toEqual([])
    expect(r4.baseQueue).toEqual([])
    expect(r4.currentRemoved).toBe(true)
    // Out-of-range index does nothing.
    expect(removeFromQueue(st([1, 2], 0), 5, get)).toBeNull()
    expect(removeFromQueue(st([1, 2], 0), -1, get)).toBeNull()
  })

  it('clears the queue but keeps the current track playing', () => {
    const cleared = clearQueue(s(2))
    expect(ids(cleared.queue)).toEqual([2])
    expect(ids(cleared.baseQueue)).toEqual([2])
    expect(cleared.index).toBe(0)
    expect(clearQueue(null).queue).toEqual([])
  })

  it('reorders queue items and keeps the current track playing', () => {
    // Move item 4 up to where 2 was; the current track (3) moves down with its index updated.
    const r = reorderQueue(st([1, 2, 3, 4], 2), 3, 1, get)!
    expect(ids(r.queue)).toEqual([1, 4, 2, 3])
    expect(ids(r.baseQueue)).toEqual([1, 4, 2, 3])
    expect(get(r.queue[r.index])).toBe(3)
    // Move the current track itself.
    const r2 = reorderQueue(st([1, 2, 3, 4], 1), 1, 3, get)!
    expect(ids(r2.queue)).toEqual([1, 3, 4, 2])
    expect(get(r2.queue[r2.index])).toBe(2)
    // No-op and out-of-range moves are ignored.
    expect(reorderQueue(st([1, 2], 0), 0, 0, get)).toBeNull()
    expect(reorderQueue(st([1, 2], 0), 0, 5, get)).toBeNull()
    expect(reorderQueue(st([1, 2], 0), -1, 0, get)).toBeNull()
  })

  it('keeps the reorder when shuffle is turned off afterwards', () => {
    const shuf: QueueState<S> = { queue: [2, 4, 1, 3].map(s), baseQueue: [1, 2, 3, 4].map(s), index: 0, shuffle: true, repeat: 'off' }
    const moved = reorderQueue(shuf, 0, 2, get)!
    expect(ids(moved.queue)).toEqual([4, 1, 2, 3])
    // Reordering in shuffle mode moves the base order by the same positions.
    const after = unshuffle({ queue: moved.queue, baseQueue: moved.baseQueue, index: moved.index, shuffle: true, repeat: 'off' }, get)
    expect(get(after.queue[after.index])).toBe(2)
    expect(after.queue.length).toBe(4)
  })

  it('removes a deleted song everywhere and reports whether it was playing', () => {
    const r = removeSongFromQueue(st([1, 2, 3], 1), 2, get)
    expect(r.wasCurrent).toBe(true)
    expect(ids(r.queue)).toEqual([1, 3])
    expect(ids(r.baseQueue)).toEqual([1, 3])
    const other = removeSongFromQueue(st([1, 2, 3], 1), 3, get)
    expect(other.wasCurrent).toBe(false)
    expect(ids(other.queue)).toEqual([1, 2])
    expect(other.index).toBe(1)
  })

  it('gives a clear empty queue state', () => {
    const empty = st([], 0)
    expect(hasNext(empty)).toBe(false)
    expect(hasPrevious(empty)).toBe(false)
    expect(nextIndex(empty, false)).toBe(-1)
    expect(nextIndex(empty, true)).toBe(-1)
    expect(prevIndex(empty, 0)).toEqual({ index: -1, restart: false })
    expect(upNext(empty.queue, 0)).toEqual([])
  })

  it('lists the tracks after the current one', () => {
    const list = st([1, 2, 3, 4], 1)
    expect(upNext(list.queue, list.index).map((x) => [x.song.id, x.queueIndex])).toEqual([[3, 2], [4, 3]])
    expect(upNext(list.queue, 3)).toEqual([])
  })
})

describe('shuffle and repeat', () => {
  it('shuffle keeps the current track first and never repeats the just-played track immediately', () => {
    // Deterministic RNG: every draw picks the last item, so the first shuffled item is the last of the rest.
    const list = st([1, 2, 3, 4], 1)
    const r = shuffleWithFirst(list.queue, 1, get, zeroRng)
    expect(get(r.queue[r.index])).toBe(2)
    // The track before the current one (1) must not come right after it.
    expect(get(r.queue[1])).not.toBe(1)
    // Every track appears exactly once.
    expect([...ids(r.queue)].sort()).toEqual([1, 2, 3, 4])
  })

  it('shuffle produces a valid permutation for many random runs and single-track queues', () => {
    let seed = 12345
    const rng = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
    for (let run = 0; run < 50; run++) {
      const items = Array.from({ length: 20 }, (_, i) => i + 1)
      const r = shuffleWithFirst(items.map((id) => ({ id, title: '' })), 0, get, rng)
      expect(r.queue.length).toBe(20)
      expect(new Set(ids(r.queue)).size).toBe(20)
      expect(get(r.queue[0])).toBe(1)
    }
    const single = shuffleWithFirst([s(1)], 0, get, rng)
    expect(ids(single.queue)).toEqual([1])
    expect(shuffleWithFirst([], 0, get, rng)).toEqual({ queue: [], index: 0 })
    // shuffled() itself is a permutation.
    const arr = [1, 2, 3, 4, 5, 6, 7, 8]
    expect([...shuffled(arr, rng)].sort((a, b) => a - b)).toEqual(arr)
  })

  it('turning shuffle off restores the original order at the current track', () => {
    const state = st([2, 4, 1, 3], 1, true, 'off', [1, 2, 3, 4])
    const r = unshuffle(state, get)
    expect(ids(r.queue)).toEqual([1, 2, 3, 4])
    expect(get(r.queue[r.index])).toBe(4)
  })

  it('turning shuffle off still works when the current track was queued after shuffle started', () => {
    const state = st([2, 1, 3, 9], 3, true, 'off', [1, 2, 3, 9])
    const r = unshuffle(state, get)
    expect(get(r.queue[r.index])).toBe(9)
    expect(r.index).toBe(3)
  })

  it('repeat off stops after the last track when playing through', () => {
    const state = st([1, 2, 3], 2, false, 'off')
    expect(nextIndex(state, true)).toBe(-1)
    expect(nextIndex(st([1, 2, 3], 0, false, 'off'), true)).toBe(1)
    expect(hasNext(state)).toBe(false)
    expect(hasNext(st([1, 2, 3], 1, false, 'off'))).toBe(true)
  })

  it('repeat all wraps to the start; manual next always moves on', () => {
    expect(nextIndex(st([1, 2, 3], 2, false, 'all'), true)).toBe(0)
    expect(nextIndex(st([1, 2, 3], 0, false, 'all'), true)).toBe(1)
    expect(hasNext(st([1, 2, 3], 2, false, 'all'))).toBe(true)
    // Manual next with repeat off at the end wraps to the first track.
    expect(nextIndex(st([1, 2, 3], 2, false, 'off'), false)).toBe(0)
    expect(nextIndex(st([1, 2, 3], 0, false, 'off'), false)).toBe(1)
  })

  it('repeat one repeats only during automatic playback', () => {
    expect(nextIndex(st([1, 2, 3], 1, false, 'one'), true)).toBe(1)
    // A manual skip still goes to the next track, even with repeat one.
    expect(nextIndex(st([1, 2, 3], 1, false, 'one'), false)).toBe(2)
    expect(nextIndex(st([1, 2, 3], 2, false, 'one'), false)).toBe(0)
    expect(hasNext(st([1], 0, false, 'one'))).toBe(true)
  })

  it('repeat one on a single track keeps the same index', () => {
    expect(nextIndex(st([7], 0, false, 'one'), true)).toBe(0)
    expect(nextIndex(st([7], 0, false, 'off'), true)).toBe(-1)
    expect(nextIndex(st([7], 0, false, 'all'), true)).toBe(0)
  })

  it('previous restarts the track after 3 seconds and wraps from the first track', () => {
    expect(prevIndex(st([1, 2, 3], 1), 5)).toEqual({ index: 1, restart: true })
    expect(prevIndex(st([1, 2, 3], 1), 1)).toEqual({ index: 0, restart: false })
    expect(prevIndex(st([1, 2, 3], 0), 0)).toEqual({ index: 2, restart: false })
    // At exactly 3 s the rule "more than 3 s" is not met, so it goes to the previous track.
    expect(prevIndex(st([1, 2, 3], 1), 3, 3)).toEqual({ index: 0, restart: false })
    expect(prevIndex(st([1, 2, 3], 1), 3.01, 3)).toEqual({ index: 1, restart: true })
  })

  it('shuffle with repeat all and repeat one gives valid indexes on auto-advance', () => {
    const shuf = st([3, 1, 4, 2], 2, true, 'all', [1, 2, 3, 4])
    expect(nextIndex(shuf, true)).toBe(3)
    expect(nextIndex({ ...shuf, index: 3 }, true)).toBe(0)
    expect(nextIndex({ ...shuf, repeat: 'one' }, true)).toBe(2)
    expect(nextIndex({ ...shuf, repeat: 'off', index: 3 }, true)).toBe(-1)
  })
})

describe('recent queues', () => {
  it('cleans stored recent queues: invalid entries are dropped, newest first, at most five', () => {
    const raw = [
      { playlistId: 1, name: 'A', songIds: [1, 2], at: 100 },
      { playlistId: 'x', name: 'bad id', songIds: [1], at: 200 },
      { playlistId: 2, name: '', songIds: [3], at: 300 },
      { playlistId: 3, name: 'no songs', songIds: [], at: 400 },
      { playlistId: 1, name: 'dupe', songIds: [9], at: 500 },
      null,
      'text',
      { playlistId: 4, name: 'B', songIds: [4, 'x', 1.5, 5], at: 50 },
      { playlistId: 5, name: 'C', songIds: [6], at: 1000 },
      { playlistId: 6, name: 'D', songIds: [7], at: 900 },
      { playlistId: 7, name: 'E', songIds: [8], at: 800 },
      { playlistId: 8, name: 'F', songIds: [9], at: 700 }
    ]
    const list = sanitizeRecentQueues(raw)
    expect(list.length).toBe(5)
    expect(list.map((q) => q.playlistId)).toEqual([5, 6, 7, 8, 2])
    const b = list.find((q) => q.playlistId === 2)
    expect(b?.name).toBe('Queue')
  })

  it('adds a new recent queue at the top and replaces the old entry for the same playlist', () => {
    const list = [
      { playlistId: 1, name: 'A', songIds: [1], at: 100 },
      { playlistId: 2, name: 'B', songIds: [2], at: 200 }
    ]
    const added = addRecentQueue(list, { playlistId: 3, name: 'C', songIds: [3, 4], at: 300 })
    expect(added.map((q) => q.playlistId)).toEqual([3, 2, 1])
    const updated = addRecentQueue(added, { playlistId: 1, name: 'A', songIds: [1, 2], at: 400 })
    expect(updated.map((q) => q.playlistId)).toEqual([1, 3, 2])
    expect(updated[0].songIds).toEqual([1, 2])
    // The list never grows past five.
    let full: typeof list = []
    for (let i = 1; i <= 8; i++) full = addRecentQueue(full, { playlistId: i, name: `Q${i}`, songIds: [i], at: i })
    expect(full.length).toBe(5)
    expect(full[0].playlistId).toBe(8)
  })

  it('gives a clear, unique playlist name for a saved queue', () => {
    const now = new Date(2026, 11, 25, 9, 5).getTime()
    const name = defaultQueueName('Midnight Echoes', now, [])
    expect(name).toContain('Midnight Echoes')
    expect(name).toContain('2026-12-25')
    const again = defaultQueueName('Midnight Echoes', now, [name])
    expect(again).not.toBe(name)
    expect(again).toContain('(2)')
    expect(defaultQueueName('', now, [])).toContain('Queue')
  })
})
