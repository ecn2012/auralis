import { create } from 'zustand'
import type { AppSettings, Song } from '@shared/types'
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
let resumeTimer: NodeJS.Timeout | null = null
let volumeTimer: NodeJS.Timeout | null = null

function recordListen(force = false): void {
  if (counted) return
  const { current, currentTime, duration } = usePlayer.getState()
  if (!current || current.streamOnly || current.source !== 'local') return
  const wall = Math.max(0, (Date.now() - playStartedAt) / 1000)
  const played = Math.min(Math.max(currentTime, wall), Math.max(currentTime, 1))
  // A listen counts after 2 seconds, or a quarter of the track for short tracks, capped at 10 seconds.
  const threshold = Math.max(2, Math.min(10, (duration || current.duration || 0) * 0.25))
  if (!force && played < threshold) return
  counted = true
  const seconds = force ? Math.max(played, current.duration ? Math.min(current.duration, Math.max(currentTime, played)) : played) : played
  void window.auralis.history.record(current.id, Math.round(seconds)).catch(() => {})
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

async function startPlayback(): Promise<void> {
  try {
    await engine.resumeContext()
    await audio.play()
  } catch (err) {
    const name = (err as Error).name
    if (name === 'AbortError') return
    usePlayer.setState({ isPlaying: false, loading: false, error: (err as Error).message || 'Playback could not start.' })
  }
}

function loadTrack(song: Song, autoplay: boolean): void {
  recordListen()
  preloader.removeAttribute('src')
  playStartedAt = Date.now()
  counted = false
  usePlayer.setState({ current: song, currentTime: 0, duration: song.duration || 0, error: null, loading: true, isPlaying: autoplay ? false : false })
  if (song.streamOnly || song.source === 'platform' || !song.path) {
    usePlayer.setState({ loading: false, error: null, isPlaying: false })
    if (song.externalUrl) {
      void window.auralis.app.openExternal(song.externalUrl).catch(() => {})
      useUI.getState().toast(`“${song.title}” is stream-only. Opened it in ${platformLabel(song.platform)}.`, 'info')
    }
    return
  }
  audio.src = mediaUrl(song.path) || ''
  audio.load()
  if (autoplay) void startPlayback()
  else usePlayer.setState({ loading: false })
  persistResume()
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
    let newIndex = index
    if (playNext) newIndex = index
    set({ queue: newQueue, baseQueue: [...baseQueue, song], index: newIndex })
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
        set({ queue: [], baseQueue: [], index: 0 })
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
        set({ current: null, isPlaying: false, currentTime: 0, duration: 0 })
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
    if (current.streamOnly || current.source === 'platform') {
      loadTrack(current, false)
      return
    }
    if (!audio.src && current.path) audio.src = mediaUrl(current.path) || ''
    playStartedAt = Date.now()
    void startPlayback()
  },

  pause() {
    audio.pause()
  },

  next(auto = false) {
    const { queue, index, repeat, current } = get()
    if (!queue.length) return
    if (auto && repeat === 'one') {
      audio.currentTime = 0
      counted = false
      playStartedAt = Date.now()
      void startPlayback()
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
      audio.currentTime = 0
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
    volumeTimer = setTimeout(() => void useSettings.getState().update({ volume: vol }).catch(() => {}), 500)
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
    if (!song || song.streamOnly || !song.path) return
    const pos = Math.max(0, Math.min(settings.lastPosition || 0, Math.max(0, (song.duration || 0) - 1)))
    set({ current: song, queue: [song], baseQueue: [song], index: 0, currentTime: pos, duration: song.duration || 0 })
    audio.src = mediaUrl(song.path) || ''
    const onMeta = (): void => {
      try {
        audio.currentTime = pos
      } catch {}
      audio.removeEventListener('loadedmetadata', onMeta)
    }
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
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      set({ current: null, isPlaying: false, currentTime: 0, duration: 0 })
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
audio.addEventListener('playing', () => usePlayer.setState({ loading: false, isPlaying: true }))
audio.addEventListener('waiting', () => usePlayer.setState({ loading: true }))
audio.addEventListener('canplay', () => usePlayer.setState({ loading: false }))
audio.addEventListener('pause', () => {
  usePlayer.setState({ isPlaying: false })
  recordListen()
  const st = usePlayer.getState()
  if (st.current && audio.currentTime > 0 && audio.currentTime < (st.duration || st.current.duration)) persistResume()
})
audio.addEventListener('ended', () => {
  const st = usePlayer.getState()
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
  if (!audio.src || audio.src === 'about:blank') return
  const st = usePlayer.getState()
  const name = st.current?.title || 'This track'
  usePlayer.setState({ isPlaying: false, loading: false, error: `“${name}” could not be played. The file may be missing or in an unsupported format.` })
})
