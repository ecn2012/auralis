import { create } from 'zustand'
import type { AppSettings, Song } from '@shared/types'
import { listenRecordSeconds, listenThreshold } from '@shared/history'
import { engine } from '../lib/audio'
import { clamp01, mediaUrl, platformLabel, shuffleArray } from '../lib/utils'
import { useUI } from './ui'
import { useSettings } from './settings'

export type RepeatMode = 'off' | 'one' | 'all'

interface PlayerState {
  current: Song | null
  queue: Song[]
  baseQueue: Song[]
  index: number
  isPlaying: boolean
  loading: boolean
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  sleepEndsAt: number | null
  sleepAtTrackEnd: boolean
  error: string | null
  failing: boolean

  playQueue(songs: Song[], startIndex?: number, opts?: { shuffle?: boolean }): void
  playSong(song: Song): void
  addToQueue(song: Song, playNext?: boolean): void
  removeFromQueue(index: number): void
  reorderQueue(from: number, to: number): void
  clearQueue(): void
  jumpTo(index: number): void
  toggle(): void
  play(): void
  pause(): void
  next(auto?: boolean): void
  prev(): void
  seek(time: number): void
  setVolume(v: number): void
  toggleMute(): void
  toggleShuffle(): void
  cycleRepeat(): void
  setSleepTimer(minutes: number | null): void
  setSleepAtTrackEnd(): void
  cancelSleepTimer(): void
  tickSleep(): void
  restoreSession(songs: Song[], settings: AppSettings): void
  syncSong(song: Song): void
  removeSong(songId: number): void
}

const audio = engine.audio
const preloader = new Audio()
preloader.preload = 'auto'
preloader.crossOrigin = 'anonymous'

let playStartedAt = 0
let counted = false
let listenedInTrack = 0
let playingSongId: number | null = null
let resumeTimer: NodeJS.Timeout | null = null
let volumeTimer: NodeJS.Timeout | null = null
let restoreMetaHandler: (() => void) | null = null
/**
 * Incremented for every track load. Async steps compare against it so a late play(),
 * resume or error from an older track can never change the state of the current track.
 */
let loadToken = 0
/** True while the current track failed to load; used to auto-skip to the next valid track. */
let trackFailed = false
let consecutiveFailures = 0

/** Adds the currently playing segment to the played-time counter. */
function accumulatePlayTime(): void {
  if (playStartedAt > 0) {
    listenedInTrack += Math.max(0, (Date.now() - playStartedAt) / 1000)
    playStartedAt = 0
  }
}

/** Resets listen tracking for a newly loaded track. */
function resetListenState(songId: number | null): void {
  playStartedAt = 0
  listenedInTrack = 0
  counted = false
  playingSongId = songId
}

/**
 * Records a listen once per track. Time is measured by real playback (wall clock while
 * playing), so seeking, pausing or switching tracks cannot inflate listening history.
 */
function recordListen(force = false): void {
  if (counted) return
  const { current, duration } = usePlayer.getState()
  if (!current || current.streamOnly || current.source !== 'local') return
  if (playingSongId !== null && current.id !== playingSongId) return
  // Forced calls (track ended, sleep timer) include the time played since the last pause/switch.
  const live = playStartedAt > 0 ? Math.max(0, (Date.now() - playStartedAt) / 1000) : 0
  const heard = listenedInTrack + live
  const trackDuration = duration || current.duration || 0
  if (!force && heard < listenThreshold(trackDuration)) return
  const seconds = listenRecordSeconds(heard, trackDuration)
  if (seconds <= 0) return
  counted = true
  void window.auralis.history.record(current.id, seconds).catch(() => {})
}

function persistResume(): void {
  if (resumeTimer) clearTimeout(resumeTimer)
  resumeTimer = setTimeout(() => {
    const { current, currentTime } = usePlayer.getState()
    void useSettings
      .getState()
      .update({ lastTrackId: current && current.source === 'local' ? current.id : null, lastPosition: currentTime || 0 })
      .catch(() => {})
  }, 600)
}

function preloadNext(): void {
  const st = usePlayer.getState()
  const settings = useSettings.getState().settings
  if (!settings?.gapless) return
  if (!st.isPlaying || st.queue.length < 2) return
  const nextIndex = st.index + 1 < st.queue.length ? st.index + 1 : st.repeat === 'all' ? 0 : -1
  if (nextIndex < 0) return
  const next = st.queue[nextIndex]
  if (!next || next.streamOnly || !next.path) return
  const url = mediaUrl(next.path) || ''
  if (url && preloader.src !== url) preloader.src = url
}

function isPlayableLocal(song: Song | null | undefined): boolean {
  return !!song && !song.streamOnly && song.source !== 'platform' && !!song.path
}

async function startPlayback(token: number): Promise<void> {
  try {
    // The listen clock starts now (not on the first 'playing' event) so a track that is
    // switched away from before the first 'playing' event still records the time it played.
    if (token === loadToken && playStartedAt === 0) playStartedAt = Date.now()
    await engine.resumeContext()
    if (token !== loadToken) return
    await audio.play()
  } catch (err) {
    const name = (err as Error).name
    if (name === 'AbortError' || name === 'NotAllowedError') return
    if (token !== loadToken) return
    usePlayer.setState({ isPlaying: false, loading: false, error: (err as Error).message || 'Playback could not start.' })
  }
}

function unloadAudio(): void {
  try {
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
  } catch {}
}

function clearRestoreMetaHandler(): void {
  if (restoreMetaHandler) {
    audio.removeEventListener('loadedmetadata', restoreMetaHandler)
    restoreMetaHandler = null
  }
}

function loadTrack(song: Song, autoplay: boolean): void {
  loadToken++
  const token = loadToken
  trackFailed = false
  consecutiveFailures = 0
  clearRestoreMetaHandler()
  // Flush the outgoing track's listen before switching state.
  accumulatePlayTime()
  recordListen()
  preloader.removeAttribute('src')
  resetListenState(isPlayableLocal(song) ? song.id : null)
  usePlayer.setState({ current: song, currentTime: 0, duration: song.duration || 0, error: null, loading: true, isPlaying: false, failing: false })
  if (!isPlayableLocal(song)) {
    unloadAudio()
    usePlayer.setState({ loading: false, error: null, isPlaying: false })
    if (song.externalUrl) {
      void window.auralis.app.openExternal(song.externalUrl).catch(() => {})
      useUI.getState().toast(`“${song.title}” is stream-only. Opened it in ${platformLabel(song.platform)}.`, 'info')
    }
    return
  }
  audio.src = mediaUrl(song.path) || ''
  audio.load()
  if (autoplay) void startPlayback(token)
  else usePlayer.setState({ loading: false })
  persistResume()
}

/**
 * Handles a load error for the current track: shows a clear message and, during automatic
 * playback, moves on to the next playable track instead of getting stuck. Gives up after
 * a few consecutive failures so a queue of broken files does not loop.
 */
function handleTrackError(): void {
  if (!audio.src || audio.src === 'about:blank') return
  const st = usePlayer.getState()
  if (st.failing) return
  trackFailed = true
  consecutiveFailures++
  const name = st.current?.title || 'This track'
  usePlayer.setState({
    isPlaying: false,
    loading: false,
    failing: false,
    error: `“${name}” could not be played. The file may be missing or in an unsupported format.`
  })
  const { queue, index } = st
  const canContinue = queue.length > 1 && consecutiveFailures <= 3
  if (canContinue) {
    const nextIndex = index + 1 < queue.length ? index + 1 : 0
    const next = queue[nextIndex]
    if (next && next.id !== st.current?.id) {
      usePlayer.setState({ index: nextIndex })
      const failuresBefore = consecutiveFailures
      loadTrack(next, true)
      consecutiveFailures = failuresBefore
      trackFailed = false
    }
  }
}

export const usePlayer = create<PlayerState>()((set, get) => ({
  current: null,
  queue: [],
  baseQueue: [],
  index: 0,
  isPlaying: false,
  loading: false,
  currentTime: 0,
  duration: 0,
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: 'off',
  sleepEndsAt: null,
  sleepAtTrackEnd: false,
  error: null,
  failing: false,

  playQueue(songs, startIndex = 0, opts = {}) {
    if (!songs.length) return
    const start = Math.min(Math.max(0, startIndex), songs.length - 1)
    const shuffleOn = opts.shuffle ?? get().shuffle
    const first = songs[start]
    let queue = songs
    let index = start
    if (shuffleOn) {
      queue = [first, ...shuffleArray(songs.filter((_, i) => i !== start))]
      index = 0
    }
    set({ baseQueue: songs, queue, index, shuffle: shuffleOn })
    loadTrack(first, true)
  },

  playSong(song) {
    get().playQueue([song], 0)
  },

  addToQueue(song, playNext = false) {
    const { queue, index, baseQueue } = get()
    if (!queue.length) {
      get().playQueue([song], 0)
      return
    }
    const newQueue = [...queue]
    const insertAt = playNext ? index + 1 : newQueue.length
    newQueue.splice(insertAt, 0, song)
    set({ queue: newQueue, baseQueue: [...baseQueue, song], index })
    useUI.getState().toast(playNext ? `“${song.title}” plays next.` : `“${song.title}” added to the queue.`, 'success')
  },

  removeFromQueue(i) {
    const { queue, index, baseQueue } = get()
    if (i < 0 || i >= queue.length) return
    const removed = queue[i]
    const newQueue = queue.filter((_, idx) => idx !== i)
    let newIndex = index
    if (i < index) newIndex = index - 1
    else if (i === index) {
      if (!newQueue.length) {
        loadToken++
        accumulatePlayTime()
        recordListen()
        resetListenState(null)
        set({ queue: [], baseQueue: [], index: 0 })
        unloadAudio()
        set({ current: null, isPlaying: false, loading: false, currentTime: 0, duration: 0 })
        return
      }
      newIndex = Math.min(index, newQueue.length - 1)
      set({ queue: newQueue, baseQueue: baseQueue.filter((s) => s.id !== removed?.id || newQueue.some((n) => n.id === s.id)), index: newIndex })
      loadTrack(newQueue[newIndex], get().isPlaying)
      return
    }
    set({ queue: newQueue, baseQueue: baseQueue.filter((s) => s.id !== removed?.id || newQueue.some((n) => n.id === s.id)), index: newIndex })
  },

  reorderQueue(from, to) {
    const { queue, index } = get()
    if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return
    const currentId = queue[index]?.id
    const next = [...queue]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    set({ queue: next, baseQueue: next, index: Math.max(0, next.findIndex((s) => s.id === currentId)) })
  },

  clearQueue() {
    const { current } = get()
    set({ queue: current ? [current] : [], baseQueue: current ? [current] : [], index: 0 })
  },

  jumpTo(i) {
    const { queue } = get()
    if (i < 0 || i >= queue.length) return
    set({ index: i })
    loadTrack(queue[i], true)
  },

  toggle() {
    if (get().isPlaying) get().pause()
    else get().play()
  },

  play() {
    const { current } = get()
    if (!current) return
    if (!isPlayableLocal(current)) {
      loadTrack(current, false)
      return
    }
    if (trackFailed && get().error) {
      // Retry the failed track from the start.
      loadTrack(current, true)
      return
    }
    if (!audio.src && current.path) audio.src = mediaUrl(current.path) || ''
    const token = loadToken
    void startPlayback(token)
  },

  pause() {
    audio.pause()
  },

  next(auto = false) {
    const { queue, index, repeat, current } = get()
    if (!queue.length) return
    if (auto && repeat === 'one' && isPlayableLocal(current)) {
      try {
        audio.currentTime = 0
      } catch {}
      resetListenState(current?.id ?? null)
      playStartedAt = Date.now()
      const token = loadToken
      void startPlayback(token)
      return
    }
    if (auto && repeat === 'one') {
      loadTrack(current as Song, true)
      return
    }
    let nextIndex = index + 1
    if (nextIndex >= queue.length) {
      if (repeat === 'all' || !auto) nextIndex = 0
      else {
        set({ isPlaying: false, currentTime: current?.duration || get().duration })
        return
      }
    }
    set({ index: nextIndex })
    loadTrack(queue[nextIndex], true)
  },

  prev() {
    const { queue, index } = get()
    if (!queue.length) return
    if (audio.currentTime > 3 && !get().current?.streamOnly) {
      try {
        audio.currentTime = 0
      } catch {}
      set({ currentTime: 0 })
      return
    }
    const prevIndex = index - 1 < 0 ? queue.length - 1 : index - 1
    set({ index: prevIndex })
    loadTrack(queue[prevIndex], true)
  },

  seek(time) {
    const { current, duration } = get()
    if (!current || current.streamOnly) return
    const clamped = Math.max(0, Math.min(Math.max(0, duration || current.duration || 0), time))
    try {
      if (audio.readyState >= 1) audio.currentTime = clamped
    } catch {}
    set({ currentTime: clamped })
  },

  setVolume(v) {
    const vol = clamp01(v)
    audio.volume = vol
    if (vol > 0 && audio.muted) audio.muted = false
    set({ volume: vol, muted: audio.muted })
    if (volumeTimer) clearTimeout(volumeTimer)
    volumeTimer = setTimeout(() => void useSettings.getState().update({ volume: vol }).catch(() => {}), 250)
  },

  toggleMute() {
    audio.muted = !audio.muted
    set({ muted: audio.muted })
  },

  toggleShuffle() {
    const { shuffle, queue, baseQueue, index } = get()
    if (!shuffle) {
      const cur = queue[index]
      const rest = queue.filter((_, i) => i !== index)
      set({ shuffle: true, queue: cur ? [cur, ...shuffleArray(rest)] : shuffleArray(queue), baseQueue: baseQueue.length ? baseQueue : queue, index: 0 })
    } else {
      const cur = queue[index]
      const restored = baseQueue.length ? baseQueue : queue
      const idx = cur ? restored.findIndex((s) => s.id === cur.id) : 0
      set({ shuffle: false, queue: restored, index: Math.max(0, idx) })
    }
  },

  cycleRepeat() {
    const order: RepeatMode[] = ['off', 'all', 'one']
    const next = order[(order.indexOf(get().repeat) + 1) % order.length]
    set({ repeat: next })
  },

  setSleepTimer(minutes) {
    if (minutes === null) {
      set({ sleepEndsAt: null, sleepAtTrackEnd: false })
      useUI.getState().toast('Sleep timer cancelled.', 'info')
      return
    }
    set({ sleepEndsAt: Date.now() + minutes * 60_000, sleepAtTrackEnd: false })
    useUI.getState().toast(`Sleep timer set. Playback stops in ${minutes} min.`, 'success')
  },

  setSleepAtTrackEnd() {
    set({ sleepAtTrackEnd: true, sleepEndsAt: null })
    useUI.getState().toast('Playback stops when the current track ends.', 'success')
  },

  cancelSleepTimer() {
    set({ sleepEndsAt: null, sleepAtTrackEnd: false })
    useUI.getState().toast('Sleep timer cancelled.', 'info')
  },

  tickSleep() {
    const { sleepEndsAt, isPlaying } = get()
    if (sleepEndsAt && Date.now() >= sleepEndsAt) {
      set({ sleepEndsAt: null })
      if (isPlaying) get().pause()
      useUI.getState().toast('Sleep timer ended playback.', 'info')
    }
  },

  restoreSession(songs, settings) {
    set({ volume: settings.volume, muted: false })
    audio.volume = settings.volume
    if (!settings.resumePlayback || !settings.lastTrackId) return
    const song = songs.find((s) => s.id === settings.lastTrackId)
    if (!song || !isPlayableLocal(song)) return
    const pos = Math.max(0, Math.min(settings.lastPosition || 0, Math.max(0, (song.duration || 0) - 1)))
    loadToken++
    clearRestoreMetaHandler()
    resetListenState(song.id)
    set({ current: song, queue: [song], baseQueue: [song], index: 0, currentTime: pos, duration: song.duration || 0, loading: true, error: null })
    audio.src = mediaUrl(song.path) || ''
    const targetSongId = song.id
    // Listener is removed on metadata load, on track switch, and before quit to avoid leaks.
    const onMeta = (): void => {
      clearRestoreMetaHandler()
      if (usePlayer.getState().current?.id !== targetSongId) return
      try {
        audio.currentTime = pos
      } catch {}
      usePlayer.setState({ loading: false })
    }
    restoreMetaHandler = onMeta
    audio.addEventListener('loadedmetadata', onMeta)
    audio.load()
  },

  syncSong(song) {
    const { current, queue, baseQueue } = get()
    if (current?.id === song.id) set({ current: song })
    set({
      queue: queue.map((s) => (s.id === song.id ? song : s)),
      baseQueue: baseQueue.map((s) => (s.id === song.id ? song : s))
    })
  },

  removeSong(songId) {
    const { current, queue, baseQueue, index } = get()
    if (current?.id === songId) {
      loadToken++
      accumulatePlayTime()
      recordListen()
      resetListenState(null)
      unloadAudio()
      set({ current: null, isPlaying: false, loading: false, currentTime: 0, duration: 0 })
    }
    const nextQueue = queue.filter((s) => s.id !== songId)
    set({ queue: nextQueue, baseQueue: baseQueue.filter((s) => s.id !== songId), index: Math.max(0, Math.min(index, nextQueue.length - 1)) })
  }
}))

// ---------- Audio element event wiring ----------

audio.addEventListener('timeupdate', () => {
  usePlayer.setState({ currentTime: audio.currentTime })
  preloadNext()
})
const syncDuration = (): void => {
  if (Number.isFinite(audio.duration) && audio.duration > 0) usePlayer.setState({ duration: audio.duration })
}
audio.addEventListener('loadedmetadata', syncDuration)
audio.addEventListener('durationchange', syncDuration)
audio.addEventListener('play', () => usePlayer.setState({ isPlaying: true, error: null, loading: false }))
audio.addEventListener('playing', () => {
  // Start counting listened time at playback start; startPlayback() sets this before play()
  // is called, so a track skipped before its first 'playing' event still records the time it played.
  if (playStartedAt === 0) playStartedAt = Date.now()
  consecutiveFailures = 0
  usePlayer.setState({ loading: false, isPlaying: true })
})
audio.addEventListener('waiting', () => usePlayer.setState({ loading: true }))
audio.addEventListener('canplay', () => usePlayer.setState({ loading: false }))
audio.addEventListener('pause', () => {
  usePlayer.setState({ isPlaying: false })
  const st = usePlayer.getState()
  // Ignore pause events fired while a different track is being loaded.
  if (st.current && (playingSongId === null || st.current.id === playingSongId)) {
    accumulatePlayTime()
    recordListen()
    if (audio.currentTime > 0 && audio.currentTime < (st.duration || st.current.duration)) persistResume()
  }
})
audio.addEventListener('ended', () => {
  const st = usePlayer.getState()
  accumulatePlayTime()
  if (st.sleepAtTrackEnd) {
    recordListen(true)
    usePlayer.setState({ isPlaying: false, sleepAtTrackEnd: false })
    useUI.getState().toast('Sleep timer ended playback.', 'info')
    return
  }
  recordListen(true)
  st.next(true)
})
audio.addEventListener('error', () => {
  handleTrackError()
})

/** Stops audio immediately when the window is closing so sound never continues after quit. */
export function stopPlaybackForShutdown(): void {
  loadToken++
  clearRestoreMetaHandler()
  try {
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    preloader.removeAttribute('src')
  } catch {}
  if (resumeTimer) clearTimeout(resumeTimer)
  if (volumeTimer) clearTimeout(volumeTimer)
}
