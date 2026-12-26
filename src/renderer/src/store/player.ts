import { create } from 'zustand'
import type { AppSettings, Song } from '@shared/types'
import { listenRecordSeconds, listenThreshold } from '@shared/history'
import {
  CROSSFADE_START_TIMEOUT_MS,
  CROSSFADE_TICK_MS,
  crossfadeSeconds,
  fadeInGain,
  fadeOutGain,
  shouldStartCrossfade
} from '@shared/crossfade'
import {
  addRecentQueue,
  addToQueue as addToQueueState,
  clearQueue as clearQueueState,
  defaultQueueName,
  nextIndex,
  prevIndex,
  removeFromQueue as removeFromQueueState,
  removeSongFromQueue,
  reorderQueue as reorderQueueState,
  shuffleWithFirst,
  unshuffle,
  type RecentQueue,
  type RepeatMode
} from '@shared/queue'
import { engine } from '../lib/audio'
import { clamp01, mediaUrl, platformLabel } from '../lib/utils'
import { useUI } from './ui'
import { useSettings } from './settings'

export type { RepeatMode }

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
  /** Output device id the audio is routed to. "default" is the system output. */
  outputDevice: string
  shuffle: boolean
  repeat: RepeatMode
  sleepEndsAt: number | null
  sleepAtTrackEnd: boolean
  error: string | null
  failing: boolean
  /** True while a crossfade between two tracks is in progress. */
  crossfading: boolean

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
  /** Raises or lowers the volume by a step (0.05), clamped to 0..1. */
  adjustVolume(delta: number): void
  /** -1 when the active track cannot be paused/resumed, 0 when idle, 1 when playing. */
  setOutputDevice(deviceId: string): Promise<boolean>
  toggleShuffle(): void
  cycleRepeat(): void
  setRepeat(mode: RepeatMode): void
  saveQueueAsPlaylist(name?: string): Promise<void>
  restoreRecentQueue(entry: RecentQueue): Promise<void>
  setSleepTimer(minutes: number | null): void
  setSleepAtTrackEnd(): void
  cancelSleepTimer(): void
  tickSleep(): void
  restoreSession(songs: Song[], settings: AppSettings): void
  syncSong(song: Song): void
  removeSong(songId: number): void
}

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
/** True once a crossfade has moved to the next track; stops a second trigger from the same track. */
let crossfadeDone = false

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

/** When the app was last sent to the background; used to resume safely after an interruption. */
let hiddenAt = 0
/** True when the system paused playback while the window was hidden; resumes when visible again. */
let interruptedByHide = false
/** True while the user has paused; system interruptions never override a manual pause. */
let manualPause = false

/** Clears the manual-pause flag whenever a new track starts or playback is requested. */

function crossfadeSetting(): number {
  const settings = useSettings.getState().settings
  return settings?.crossfade ?? 0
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
    await engine.active.play()
  } catch (err) {
    const name = (err as Error).name
    if (name === 'AbortError' || name === 'NotAllowedError') return
    if (token !== loadToken) return
    usePlayer.setState({ isPlaying: false, loading: false, error: (err as Error).message || 'Playback could not start.' })
  }
}

/** Stops the inactive element and drops its source, so no audio node keeps a file open. */
function unloadElement(el: HTMLAudioElement): void {
  try {
    el.pause()
    el.removeAttribute('src')
    el.load()
  } catch {}
}

function unloadAudio(): void {
  unloadElement(engine.active)
}

function clearRestoreMetaHandler(): void {
  const el = engine.active
  if (restoreMetaHandler) {
    el.removeEventListener('loadedmetadata', restoreMetaHandler)
    restoreMetaHandler = null
  }
}

// ---------- Crossfade controller ----------

interface CrossfadeRun {
  token: number
  fromEl: HTMLAudioElement
  toEl: HTMLAudioElement
  startedAt: number
  durationMs: number
  fromVolume: number
  targetVolume: number
  timer: ReturnType<typeof setInterval> | null
  timeout: ReturnType<typeof setTimeout> | null
  done: boolean
}

let crossfade: CrossfadeRun | null = null

/** The volume a track should play at: the user's volume setting, or 0 when muted. */
function playbackVolume(): number {
  const st = usePlayer.getState()
  return st.muted ? 0 : clamp01(st.volume)
}

/**
 * Stops any crossfade in progress. With `restoreVolume` the outgoing element is paused and
 * the live element gets the normal playback volume again; the caller decides which track lives.
 */
function cancelCrossfade(restoreVolume = true): void {
  if (!crossfade) return
  const run = crossfade
  crossfade = null
  run.done = true
  if (run.timer) clearInterval(run.timer)
  if (run.timeout) clearTimeout(run.timeout)
  engine.setFadeActive(false)
  const other = engine.inactive
  other.pause()
  other.volume = 0
  if (restoreVolume) {
    engine.setVolume(playbackVolume(), usePlayer.getState().muted)
    if (!run.fromEl.paused) run.fromEl.pause()
  } else {
    engine.active.volume = playbackVolume()
  }
  if (usePlayer.getState().crossfading) usePlayer.setState({ crossfading: false })
}

/**
 * Starts fading the inactive (incoming) element in while the live element fades out.
 * The track change itself is the normal `next(true)` path, with `crossfadeNext` so the
 * new track starts on the inactive element instead of replacing the live one.
 */
function beginCrossfade(seconds: number, auto: boolean): void {
  if (crossfade) return
  const st = usePlayer.getState()
  const fromEl = engine.active
  const toEl = engine.inactive
  const fromVolume = clamp01(fromEl.volume)
  // Duration is shortened for short tracks by crossfadeSeconds(); never let it outlast the track.
  const remaining = Math.max(0.2, (Number.isFinite(fromEl.duration) && fromEl.duration > 0 ? fromEl.duration : st.duration || 0) - fromEl.currentTime)
  const run: CrossfadeRun = {
    token: loadToken + 1,
    fromEl,
    toEl,
    startedAt: Date.now(),
    durationMs: Math.max(200, Math.min(seconds, remaining) * 1000),
    fromVolume,
    targetVolume: playbackVolume(),
    timer: null,
    timeout: null,
    done: false
  }
  // Load and start the incoming track on the inactive element.
  const started = crossfadeNext(run, auto)
  if (!started) return
  crossfade = run
  engine.setFadeActive(true)
  usePlayer.setState({ crossfading: true })
  const tick = (): void => {
    if (crossfade !== run || run.done) return
    const p = Math.min(1, (Date.now() - run.startedAt) / run.durationMs)
    // Equal-power curves on both tracks: the summed loudness stays even, with no jump.
    fromEl.volume = clamp01(run.fromVolume * fadeOutGain(p))
    if (!toEl.paused) toEl.volume = clamp01(run.targetVolume * fadeInGain(p))
    if (p >= 1) finishCrossfade(run)
  }
  run.timer = setInterval(tick, CROSSFADE_TICK_MS)
  // Safety: if the incoming track never starts (missing, corrupt, slow disk), stop the old
  // track and reset so the player is never stuck with a silent half-fade.
  run.timeout = setTimeout(() => {
    if (crossfade !== run || run.done) return
    if (run.toEl.paused || run.toEl.readyState < 2) {
      // Hand over to the track-change error path; the normal error handler will skip to the next.
      finishCrossfade(run)
      if (usePlayer.getState().loading || usePlayer.getState().failing) {
        handleTrackError()
      }
    }
  }, CROSSFADE_START_TIMEOUT_MS)
}

/** Finishes a crossfade: the incoming track becomes the live one, the old one is unloaded. */
function finishCrossfade(run: CrossfadeRun): void {
  if (run.done) return
  run.done = true
  if (run.timer) clearInterval(run.timer)
  if (run.timeout) clearTimeout(run.timeout)
  if (crossfade === run) crossfade = null
  const toEl = run.toEl
  try {
    run.fromEl.pause()
  } catch {}
  run.fromEl.volume = playbackVolume()
  run.fromEl.removeAttribute('src')
  try {
    run.fromEl.load()
  } catch {}
  // The incoming element now has the live source: swap so `engine.active` is that element.
  if (engine.inactive === toEl) engine.swap()
  engine.setFadeActive(false)
  engine.setVolume(playbackVolume(), usePlayer.getState().muted)
  usePlayer.setState({ crossfading: false, isPlaying: !engine.active.paused, loading: false })
}

/**
 * The "crossfade next": works like loadTrack() but uses the inactive element for the new
 * track, so the old track keeps playing while the new one fades in.
 */
function crossfadeNext(run: CrossfadeRun, auto: boolean): boolean {
  const st = usePlayer.getState()
  const idx = nextIndex(st, auto)
  if (idx < 0) {
    cancelCrossfade(false)
    return false
  }
  const song = st.queue[idx]
  if (!isPlayableLocal(song)) {
    // Stream-only or missing local path: no crossfade possible, do the normal change.
    cancelCrossfade(false)
    loadTrack(song, true)
    return false
  }
  loadToken++
  run.token = loadToken
  const token = loadToken
  clearRestoreMetaHandler()
  accumulatePlayTime()
  recordListen()
  preloader.removeAttribute('src')
  resetListenState(song.id)
  crossfadeDone = true
  usePlayer.setState({ index: idx, current: song, currentTime: 0, duration: song.duration || 0, error: null, loading: true, isPlaying: true, failing: false })
  const toEl = run.toEl
  toEl.volume = 0
  toEl.src = mediaUrl(song.path) || ''
  toEl.load()
  void (async () => {
    try {
      await engine.resumeContext()
      if (token !== loadToken || run.done) return
      await toEl.play()
    } catch (err) {
      const name = (err as Error).name
      if (name === 'AbortError' || name === 'NotAllowedError') return
      if (token !== loadToken) return
      // Incoming track cannot play: stop the fade, let the normal error handler skip onward.
      cancelCrossfade(true)
      handleTrackError()
    }
  })()
  persistResume()
  return true
}

function loadTrack(song: Song, autoplay: boolean): void {
  // A manual track change or new play selection always cancels a crossfade in progress.
  if (crossfade) cancelCrossfade(false)
  manualPause = false
  interruptedByHide = false
  crossfadeDone = false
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
  // Make sure the inactive element is stopped and free before the live element is reused.
  unloadElement(engine.inactive)
  usePlayer.setState({ current: song, currentTime: 0, duration: song.duration || 0, error: null, loading: true, isPlaying: false, failing: false, crossfading: false })
  const el = engine.active
  el.volume = playbackVolume()
  if (!isPlayableLocal(song)) {
    unloadAudio()
    usePlayer.setState({ loading: false, error: null, isPlaying: false })
    if (song.externalUrl) {
      void window.auralis.app.openExternal(song.externalUrl).catch(() => {})
      useUI.getState().toast(`“${song.title}” is stream-only. Opened it in ${platformLabel(song.platform)}.`, 'info')
    }
    return
  }
  el.src = mediaUrl(song.path) || ''
  el.load()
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
  const active = engine.active
  if (!active.src || active.src === 'about:blank') return
  const st = usePlayer.getState()
  if (st.failing) return
  if (crossfade) cancelCrossfade(false)
  trackFailed = true
  consecutiveFailures++
  const name = st.current?.title || 'This track'
  usePlayer.setState({
    isPlaying: false,
    loading: false,
    failing: false,
    error: `“${name}” could not be played. The file may be missing or in an unsupported format.`
  })
  const canContinue = st.queue.length > 1 && consecutiveFailures <= 3
  if (canContinue) {
    const idx = nextIndex(st, true)
    const next = idx >= 0 ? st.queue[idx] : null
    if (next && next.id !== st.current?.id) {
      const failuresBefore = consecutiveFailures
      usePlayer.setState({ index: idx })
      loadTrack(next, true)
      consecutiveFailures = failuresBefore
      trackFailed = false
    } else if (next && st.queue.length > 1) {
      // Repeat one on a broken track: go to the following track instead of looping on the error.
      const following = (st.index + 1) % st.queue.length
      const failuresBefore = consecutiveFailures
      usePlayer.setState({ index: following })
      loadTrack(st.queue[following], true)
      consecutiveFailures = failuresBefore
      trackFailed = false
    }
  }
}

function queueState(): { queue: Song[]; baseQueue: Song[]; index: number; shuffle: boolean; repeat: RepeatMode } {
  const st = usePlayer.getState()
  return { queue: st.queue, baseQueue: st.baseQueue, index: st.index, shuffle: st.shuffle, repeat: st.repeat }
}

const songId = (s: Song): number => s.id

/** Starts a crossfade at the right moment, if one is enabled and possible. Called on timeupdate. */
function maybeCrossfade(): void {
  if (crossfade || crossfadeDone) return
  const st = usePlayer.getState()
  const seconds = crossfadeSetting()
  if (seconds <= 0) return
  if (!st.isPlaying || st.loading || st.failing || st.error || st.sleepAtTrackEnd) return
  if (!isPlayableLocal(st.current)) return
  const el = engine.active
  if (el.paused || el.readyState < 2) return
  // Only start when there is a real next track to fade to.
  const idx = nextIndex(st, st.repeat !== 'one')
  if (idx < 0 || (st.repeat === 'one' && st.queue.length <= 1)) return
  if (st.repeat === 'one') {
    // Repeat one has the same track next: short fade down and up by reloading the same track.
    if (!shouldStartCrossfade(el.currentTime, el.duration || st.duration, crossfadeSeconds(seconds, el.duration || st.duration))) return
    beginRepeatOneCrossfade(seconds)
    return
  }
  const next = st.queue[idx]
  if (!isPlayableLocal(next)) return
  const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : st.duration
  const fade = crossfadeSeconds(seconds, dur)
  if (!shouldStartCrossfade(el.currentTime, dur, fade)) return
  beginCrossfade(fade, true)
}

/** Repeat one with crossfade: fade out, restart the same track on the other element, fade in. */
function beginRepeatOneCrossfade(seconds: number): void {
  const st = usePlayer.getState()
  const song = st.current
  if (!song || !isPlayableLocal(song)) return
  const fromEl = engine.active
  const toEl = engine.inactive
  crossfadeDone = true
  const dur = Number.isFinite(fromEl.duration) && fromEl.duration > 0 ? fromEl.duration : st.duration
  const fade = crossfadeSeconds(seconds, dur)
  if (fade <= 0) return
  const run: CrossfadeRun = {
    token: loadToken,
    fromEl,
    toEl,
    startedAt: Date.now(),
    durationMs: fade * 1000,
    fromVolume: clamp01(fromEl.volume),
    targetVolume: playbackVolume(),
    timer: null,
    timeout: null,
    done: false
  }
  accumulatePlayTime()
  recordListen(true)
  resetListenState(song.id)
  playStartedAt = Date.now()
  toEl.volume = 0
  toEl.src = mediaUrl(song.path) || ''
  toEl.load()
  const token = loadToken
  void (async () => {
    try {
      await engine.resumeContext()
      if (token !== loadToken || run.done) return
      await toEl.play()
    } catch (err) {
      if ((err as Error).name === 'AbortError' || (err as Error).name === 'NotAllowedError') return
      cancelCrossfade(true)
    }
  })()
  crossfade = run
  usePlayer.setState({ crossfading: true, currentTime: 0 })
  const tick = (): void => {
    if (crossfade !== run || run.done) return
    const p = Math.min(1, (Date.now() - run.startedAt) / run.durationMs)
    fromEl.volume = clamp01(run.fromVolume * fadeOutGain(p))
    toEl.volume = clamp01(run.targetVolume * fadeInGain(p))
    if (p >= 1) finishCrossfade(run)
  }
  run.timer = setInterval(tick, CROSSFADE_TICK_MS)
  run.timeout = setTimeout(() => {
    if (crossfade !== run || run.done) return
    if (run.toEl.paused || run.toEl.readyState < 2) finishCrossfade(run)
  }, CROSSFADE_START_TIMEOUT_MS)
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
  outputDevice: 'default',
  shuffle: false,
  repeat: 'off',
  sleepEndsAt: null,
  sleepAtTrackEnd: false,
  error: null,
  failing: false,
  crossfading: false,

  playQueue(songs, startIndex = 0, opts = {}) {
    if (!songs.length) return
    const start = Math.min(Math.max(0, startIndex), songs.length - 1)
    const shuffleOn = opts.shuffle ?? get().shuffle
    const first = songs[start]
    let queue = songs
    let index = start
    if (shuffleOn) {
      const r = shuffleWithFirst(songs, start, songId)
      queue = r.queue
      index = r.index
    }
    set({ baseQueue: songs, queue, index, shuffle: shuffleOn })
    loadTrack(first, true)
  },

  playSong(song) {
    get().playQueue([song], 0)
  },

  addToQueue(song, playNext = false) {
    const st = get()
    if (!st.queue.length) {
      get().playQueue([song], 0)
      return
    }
    set(addToQueueState(queueState(), song, playNext, songId))
    useUI.getState().toast(playNext ? `“${song.title}” plays next.` : `“${song.title}” added to the queue.`, 'success')
  },

  removeFromQueue(i) {
    const removed = get().queue[i]
    const result = removeFromQueueState(queueState(), i, songId)
    if (!result) return
    const { currentRemoved, ...next } = result
    if (!next.queue.length) {
      cancelCrossfade(false)
      loadToken++
      accumulatePlayTime()
      recordListen()
      resetListenState(null)
      set({ ...next, current: null, isPlaying: false, loading: false, currentTime: 0, duration: 0 })
      unloadAudio()
      useUI.getState().toast(removed ? `“${removed.title}” removed. The queue is now empty.` : 'Queue cleared.', 'info')
      return
    }
    if (currentRemoved) {
      // The playing track was removed: the item that slid into its place plays now.
      set(next)
      loadTrack(next.queue[next.index], get().isPlaying)
    } else {
      set(next)
    }
    if (removed) useUI.getState().toast(`“${removed.title}” removed from the queue.`, 'info')
  },

  reorderQueue(from, to) {
    const result = reorderQueueState(queueState(), from, to, songId)
    if (!result) return
    set(result)
  },

  clearQueue() {
    const { current, queue } = get()
    if (!queue.length && !current) return
    const dropped = Math.max(0, queue.length - (current ? 1 : 0))
    cancelCrossfade(false)
    set(clearQueueState(current))
    useUI.getState().toast(dropped > 0 ? `Queue cleared. “${current?.title || 'The current track'}” keeps playing.` : 'Queue is already empty.', 'info')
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
    if (!current) {
      useUI.getState().toast('Nothing to play. Choose a song or add one to the queue.', 'info')
      return
    }
    if (!isPlayableLocal(current)) {
      loadTrack(current, false)
      return
    }
    if (trackFailed && get().error) {
      // Retry the failed track from the start.
      loadTrack(current, true)
      return
    }
    manualPause = false
    const el = engine.active
    if (!el.src && current.path) el.src = mediaUrl(current.path) || ''
    const token = loadToken
    void startPlayback(token)
  },

  pause() {
    manualPause = true
    if (crossfade && !crossfade.done) {
      // Pausing in the middle of a crossfade: the incoming track is the current one, so keep
      // the fade state but stop both elements. Resuming finishes from the same point.
      engine.active.pause()
      engine.inactive.pause()
      return
    }
    engine.active.pause()
  },

  next(auto = false) {
    const st = get()
    if (!st.queue.length) return
    // A skip during a crossfade cancels it and does a clean single-element change: no overlap.
    if (crossfade) cancelCrossfade(false)
    if (auto && st.repeat === 'one' && isPlayableLocal(st.current)) {
      const el = engine.active
      try {
        el.currentTime = 0
      } catch {}
      resetListenState(st.current?.id ?? null)
      playStartedAt = Date.now()
      const token = loadToken
      void startPlayback(token)
      return
    }
    if (auto && st.repeat === 'one') {
      loadTrack(st.current as Song, true)
      return
    }
    const idx = nextIndex(st, auto)
    if (idx < 0) {
      // End of the queue with repeat off: stop cleanly at the end of the last track.
      set({ isPlaying: false, currentTime: st.current?.duration || get().duration })
      crossfadeDone = true
      return
    }
    set({ index: idx })
    loadTrack(st.queue[idx], true)
  },

  prev() {
    const st = get()
    if (!st.queue.length) return
    if (crossfade) cancelCrossfade(false)
    const el = engine.active
    const { index, restart } = prevIndex(st, st.current?.streamOnly ? 0 : el.currentTime)
    if (restart) {
      try {
        el.currentTime = 0
      } catch {}
      set({ currentTime: 0 })
      return
    }
    set({ index })
    loadTrack(st.queue[index], true)
  },

  seek(time) {
    const { current, duration } = get()
    if (!current || current.streamOnly) return
    const clamped = Math.max(0, Math.min(Math.max(0, duration || current.duration || 0), time))
    try {
      if (engine.active.readyState >= 1) engine.active.currentTime = clamped
    } catch {}
    set({ currentTime: clamped })
  },

  setVolume(v) {
    const vol = clamp01(v)
    const muted = vol > 0 ? false : get().muted
    set({ volume: vol, muted })
    // During a crossfade the engine keeps the fade curve; the new level applies when the fade ends.
    engine.setVolume(vol, muted)
    if (crossfade && !crossfade.done) crossfade.targetVolume = playbackVolume()
    if (volumeTimer) clearTimeout(volumeTimer)
    volumeTimer = setTimeout(() => void useSettings.getState().update({ volume: vol, muted }).catch(() => {}), 250)
  },

  adjustVolume(delta) {
    get().setVolume(get().volume + delta)
  },

  toggleMute() {
    const muted = !get().muted
    set({ muted })
    engine.setVolume(muted ? 0 : get().volume, muted)
    if (crossfade && !crossfade.done) crossfade.targetVolume = playbackVolume()
    // Mute is remembered with the volume, so it survives a restart.
    if (volumeTimer) clearTimeout(volumeTimer)
    volumeTimer = setTimeout(() => void useSettings.getState().update({ volume: get().volume, muted }).catch(() => {}), 100)
  },

  async setOutputDevice(deviceId) {
    const id = deviceId || 'default'
    const ok = await engine.setOutputDevice(id)
    if (ok) {
      set({ outputDevice: id })
      void useSettings.getState().update({ audioOutput: id }).catch(() => {})
    }
    return ok
  },

  toggleShuffle() {
    const st = get()
    if (!st.shuffle) {
      const r = shuffleWithFirst(st.queue, st.index, songId)
      set({ shuffle: true, queue: r.queue, index: r.index, baseQueue: st.baseQueue.length ? st.baseQueue : st.queue })
      useUI.getState().toast('Shuffle on.', 'info')
    } else {
      const r = unshuffle(queueState(), songId)
      set({ shuffle: false, queue: r.queue, index: r.index })
      useUI.getState().toast('Shuffle off.', 'info')
    }
  },

  cycleRepeat() {
    const order: RepeatMode[] = ['off', 'all', 'one']
    const next = order[(order.indexOf(get().repeat) + 1) % order.length]
    set({ repeat: next })
    useUI.getState().toast(next === 'off' ? 'Repeat off.' : next === 'all' ? 'Repeat all.' : 'Repeat one.', 'info')
  },

  setRepeat(mode) {
    if (get().repeat === mode) return
    set({ repeat: mode })
    useUI.getState().toast(mode === 'off' ? 'Repeat off.' : mode === 'all' ? 'Repeat all.' : 'Repeat one.', 'info')
  },

  async saveQueueAsPlaylist(name) {
    const st = get()
    if (!st.queue.length) {
      useUI.getState().toast('The queue is empty. Add songs before saving it.', 'info')
      return
    }
    try {
      const playlists = await window.auralis.playlists.list()
      const existing = (playlists || []).map((p) => p.name)
      const basedOn = st.queue[st.index]?.title || 'Queue'
      const finalName = (name || defaultQueueName(basedOn, Date.now(), existing)).trim() || 'Queue'
      // Save in playing order, without duplicate songs (a playlist holds each song once).
      const seen = new Set<number>()
      const ids: number[] = []
      for (const s of st.queue) {
        if (seen.has(s.id)) continue
        seen.add(s.id)
        ids.push(s.id)
      }
      const created = await window.auralis.playlists.create(finalName, ids)
      const entry: RecentQueue = { playlistId: created.id, name: created.name, songIds: ids, at: Date.now() }
      const recent = addRecentQueue(useSettings.getState().settings?.recentQueues || [], entry)
      await useSettings.getState().update({ recentQueues: recent })
      useUI.getState().toast(`Queue saved as playlist “${created.name}”.`, 'success')
    } catch (err) {
      useUI.getState().toast(`Could not save the queue: ${(err as Error).message || 'unknown error'}`, 'error')
    }
  },

  async restoreRecentQueue(entry) {
    try {
      const all = await window.auralis.playlists.list()
      const playlist = (all || []).find((p) => p.id === entry.playlistId)
      // Missing files stay in the saved list but are skipped: they cannot play.
      const songs = (playlist?.songs || []).filter((s) => !s.missing)
      if (!songs.length) {
        useUI.getState().toast('That saved queue has no songs left in your library.', 'info')
        return
      }
      // Keep the saved order from the recent entry, then any song added to the playlist since.
      const order = new Map(entry.songIds.map((id, i) => [id, i]))
      const ordered = [...songs].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9))
      get().playQueue(ordered, 0)
      await useSettings.getState().update({ recentQueues: addRecentQueue(useSettings.getState().settings?.recentQueues || [], { ...entry, at: Date.now() }) })
      useUI.getState().toast(`Queue restored from “${entry.name}”.`, 'success')
    } catch (err) {
      useUI.getState().toast(`Could not restore the queue: ${(err as Error).message || 'unknown error'}`, 'error')
    }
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
    // Persisted volume, mute and output device are applied again on every launch.
    set({ volume: settings.volume, muted: !!settings.muted, outputDevice: settings.audioOutput || 'default' })
    engine.setVolume(settings.volume, !!settings.muted)
    if (settings.audioOutput && settings.audioOutput !== 'default') {
      void engine.setOutputDevice(settings.audioOutput).then((ok) => {
        if (ok) return
        usePlayer.setState({ outputDevice: 'default' })
        useUI.getState().toast('The saved audio output device is not available. Using the system default instead.', 'info')
      })
    }
    if (!settings.resumePlayback || !settings.lastTrackId) return
    const song = songs.find((s) => s.id === settings.lastTrackId)
    if (!song || !isPlayableLocal(song)) return
    const pos = Math.max(0, Math.min(settings.lastPosition || 0, Math.max(0, (song.duration || 0) - 1)))
    loadToken++
    clearRestoreMetaHandler()
    resetListenState(song.id)
    set({ current: song, queue: [song], baseQueue: [song], index: 0, currentTime: pos, duration: song.duration || 0, loading: true, error: null })
    const el = engine.active
    el.src = mediaUrl(song.path) || ''
    const targetSongId = song.id
    // Listener is removed on metadata load, on track switch, and before quit to avoid leaks.
    const onMeta = (): void => {
      clearRestoreMetaHandler()
      if (usePlayer.getState().current?.id !== targetSongId) return
      try {
        el.currentTime = pos
      } catch {}
      usePlayer.setState({ loading: false })
    }
    restoreMetaHandler = onMeta
    el.addEventListener('loadedmetadata', onMeta)
    el.load()
  },

  syncSong(song) {
    const { current, queue, baseQueue } = get()
    if (current?.id === song.id) set({ current: song })
    set({
      queue: queue.map((s) => (s.id === song.id ? song : s)),
      baseQueue: baseQueue.map((s) => (s.id === song.id ? song : s))
    })
  },

  removeSong(songIdToRemove) {
    const result = removeSongFromQueue(queueState(), songIdToRemove, songId)
    if (result.wasCurrent) {
      cancelCrossfade(false)
      loadToken++
      accumulatePlayTime()
      recordListen()
      resetListenState(null)
      unloadAudio()
      set({ ...result, current: null, isPlaying: false, loading: false, currentTime: 0, duration: 0 })
      return
    }
    set(result)
  }
}))

// ---------- Audio element event wiring ----------
// Both elements can be live (one per element during a crossfade). Only the live element's
// events drive the player state; the other element is the incoming or outgoing track.

function wireElement(el: HTMLAudioElement, isLive: () => boolean): void {
  el.addEventListener('timeupdate', () => {
    if (!isLive()) {
      // During a crossfade the outgoing element still reports time; ignore it.
      return
    }
    usePlayer.setState({ currentTime: el.currentTime })
    preloadNext()
    maybeCrossfade()
  })
  const syncDuration = (): void => {
    if (!isLive()) return
    if (Number.isFinite(el.duration) && el.duration > 0) usePlayer.setState({ duration: el.duration })
  }
  el.addEventListener('loadedmetadata', syncDuration)
  el.addEventListener('durationchange', syncDuration)
  el.addEventListener('play', () => {
    if (!isLive() && !(crossfade && el === crossfade.toEl)) return
    usePlayer.setState({ isPlaying: true, error: null, loading: false })
  })
  el.addEventListener('playing', () => {
    if (!isLive() && !(crossfade && el === crossfade.toEl)) return
    if (playStartedAt === 0) playStartedAt = Date.now()
    consecutiveFailures = 0
    usePlayer.setState({ loading: false, isPlaying: true })
  })
  el.addEventListener('waiting', () => {
    if (isLive()) usePlayer.setState({ loading: true })
  })
  el.addEventListener('canplay', () => {
    if (isLive()) usePlayer.setState({ loading: false })
  })
  el.addEventListener('pause', () => {
    if (!isLive()) return
    if (crossfade && el === crossfade.fromEl) return
    const stNow = usePlayer.getState()
    // Chromium can pause playback when the session is interrupted (sleep, device removed, hidden window).
    // Remember it so the play resumes after the interruption, but never override a manual pause.
    if (!manualPause && !el.ended && stNow.current && !stNow.error && document.hidden) interruptedByHide = true
    usePlayer.setState({ isPlaying: false })
    const st = usePlayer.getState()
    // Ignore pause events fired while a different track is being loaded.
    if (st.current && (playingSongId === null || st.current.id === playingSongId)) {
      accumulatePlayTime()
      recordListen()
      if (el.currentTime > 0 && el.currentTime < (st.duration || st.current.duration)) persistResume()
    }
  })
  el.addEventListener('ended', () => {
    if (!isLive()) return
    if (crossfade && el === crossfade.fromEl) return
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
  el.addEventListener('error', () => {
    if (isLive()) {
      handleTrackError()
    } else if (crossfade && el === crossfade.toEl) {
      // Incoming crossfade track failed: stop the fade and move on with the normal error path.
      cancelCrossfade(true)
      handleTrackError()
    }
  })
}

// ---------- Audio interruption handling ----------
// If the system suspends audio (sleep, device change, focus change) while a track should be
// playing, the player shows a clear state and resumes when the app is visible again.
// A manual pause is never overridden.

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now()
      return
    }
    hiddenAt = 0
    const st = usePlayer.getState()
    if (interruptedByHide && st.current && !manualPause && isPlayableLocal(st.current)) {
      interruptedByHide = false
      void startPlayback(loadToken)
    }
  })
  ;(window as unknown as EventTarget).addEventListener('pageshow', () => {
    if (!hiddenAt) return
    hiddenAt = 0
    const st = usePlayer.getState()
    if (st.error && st.current && isPlayableLocal(st.current) && !manualPause) {
      // The audio element reported an error while the window was in the background: retry once.
      loadTrack(st.current, true)
    }
  })
}

// `engine.active` decides liveness. During a crossfade the incoming element is `engine.inactive`
// but should still report its loading/playing state; errors there are handled above.
wireElement(engine.audio, () => engine.active === engine.audio)
wireElement(engine.other, () => engine.active === engine.other)

/** Stops audio immediately when the window is closing so sound never continues after quit. */
export function stopPlaybackForShutdown(): void {
  loadToken++
  clearRestoreMetaHandler()
  cancelCrossfade(false)
  try {
    for (const el of [engine.audio, engine.other]) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
    preloader.removeAttribute('src')
  } catch {}
  if (resumeTimer) clearTimeout(resumeTimer)
  if (volumeTimer) clearTimeout(volumeTimer)
}
