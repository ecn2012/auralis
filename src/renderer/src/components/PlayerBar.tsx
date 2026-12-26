import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  Check,
  Headphones,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SlidersHorizontal,
  SkipBack,
  SkipForward,
  Timer,
  Volume1,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { Artwork } from './Artwork'
import { engine } from '../lib/audio'
import { useSettings } from '../store/settings'
import {
  DEFAULT_OUTPUT_DEVICE,
  normalizeOutputDevices,
  outputDeviceLabel,
  remainingTime,
  resolveOutputDevice,
  type OutputDevice
} from '@shared/player-extra'
import { cn, coverSrc, formatTime, platformLabel } from '../lib/utils'

function SleepTimerPopover({ onClose }: { onClose: () => void }): React.JSX.Element {
  const sleepEndsAt = usePlayer((s) => s.sleepEndsAt)
  const sleepAtTrackEnd = usePlayer((s) => s.sleepAtTrackEnd)
  const setSleepTimer = usePlayer((s) => s.setSleepTimer)
  const setSleepAtTrackEnd = usePlayer((s) => s.setSleepAtTrackEnd)
  const cancelSleepTimer = usePlayer((s) => s.cancelSleepTimer)
  const [, force] = useState(0)
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const remaining = sleepEndsAt ? Math.max(0, sleepEndsAt - Date.now()) : 0
  const mins = Math.floor(remaining / 60000)
  const secs = Math.floor((remaining % 60000) / 1000)
  return (
    <motion.div
      role="dialog"
      aria-label="Sleep timer"
      initial={{ opacity: 0, y: 10, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.97 }}
      transition={{ duration: 0.16 }}
      className="absolute bottom-[calc(100%+14px)] right-0 z-50 w-64 rounded-2xl border border-white/10 bg-[#130e2b]/95 p-3 shadow-panel backdrop-blur-2xl"
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-white/65">Sleep timer</p>
        <button className="text-white/65 hover:text-white" onClick={onClose} aria-label="Close sleep timer">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {(sleepEndsAt || sleepAtTrackEnd) && (
        <div className="mb-2 rounded-xl border border-[color:var(--accent)]/30 bg-[color:var(--accent-soft)] px-3 py-2 text-xs text-white/85">
          {sleepAtTrackEnd ? (
            <span>Stops at the end of this track</span>
          ) : (
            <span>
              Stops in <span className="font-semibold tabular-nums">{mins}:{String(secs).padStart(2, '0')}</span>
            </span>
          )}
        </div>
      )}
      <div className="grid grid-cols-3 gap-1.5">
        {[15, 30, 45, 60, 90, 120].map((m) => (
          <button
            key={m}
            onClick={() => {
              setSleepTimer(m)
              onClose()
            }}
            className={cn(
              'rounded-lg border border-white/[0.07] py-1.5 text-xs font-medium transition-all duration-150 hover:border-[color:var(--accent)]/50 hover:bg-[color:var(--accent-soft)]',
              sleepEndsAt ? 'text-white/75' : 'text-white/60'
            )}
          >
            {m} min
          </button>
        ))}
      </div>
      <div className="mt-2 space-y-1.5">
        <button
          className="w-full rounded-lg border border-white/[0.07] py-1.5 text-xs font-medium text-white/70 transition hover:border-white/20 hover:bg-white/[0.05]"
          onClick={() => {
            setSleepAtTrackEnd()
            onClose()
          }}
        >
          End of current track
        </button>
        {(sleepEndsAt || sleepAtTrackEnd) && (
          <button
            className="w-full rounded-lg py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/10"
            onClick={() => {
              cancelSleepTimer()
              onClose()
            }}
          >
            Cancel timer
          </button>
        )}
      </div>
    </motion.div>
  )
}

/** Subscribes to currentTime so only the progress slider re-renders on time updates. */
function PlayerProgress({ fallbackDuration, disabled }: { fallbackDuration: number; disabled: boolean }): React.JSX.Element {
  const currentTime = usePlayer((s) => s.currentTime)
  const duration = usePlayer((s) => s.duration)
  const seek = usePlayer((s) => s.seek)
  const showRemaining = useSettings((s) => !!s.settings?.showRemainingTime)
  const [scrub, setScrub] = useState<number | null>(null)
  const dur = duration || fallbackDuration || 0
  const shownTime = scrub ?? currentTime
  const pct = dur > 0 ? Math.min(100, (shownTime / dur) * 100) : 0
  const commit = (): void => {
    if (scrub !== null) {
      seek(scrub)
      setScrub(null)
    }
  }
  return (
    <div className="flex w-full items-center gap-2.5">
      <span className="w-9 text-right text-[11px] tabular-nums text-white/65">{formatTime(shownTime)}</span>
      <div className="relative flex-1">
        <input
          type="range"
          className="range"
          min={0}
          max={Math.max(1, dur)}
          step={0.05}
          value={Math.min(shownTime, Math.max(1, dur))}
          disabled={disabled || dur <= 0}
          style={{ ['--fill' as string]: `${pct}%` }}
          onChange={(e) => setScrub(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          aria-label="Playback position"
          aria-valuetext={`${formatTime(shownTime)} of ${formatTime(dur)}`}
        />
      </div>
      <span className="w-11 text-left text-[11px] tabular-nums text-white/65" title={showRemaining ? "Time remaining" : "Total duration"}>
        {showRemaining ? "-" + formatTime(remainingTime(shownTime, dur)) : formatTime(dur)}
      </span>
    </div>
  )
}

export function PlayerBar(): React.JSX.Element {
  const current = usePlayer((s) => s.current)
  const isPlaying = usePlayer((s) => s.isPlaying)
  const loading = usePlayer((s) => s.loading)
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const error = usePlayer((s) => s.error)
  const sleepEndsAt = usePlayer((s) => s.sleepEndsAt)
  const sleepAtTrackEnd = usePlayer((s) => s.sleepAtTrackEnd)
  const toggle = usePlayer((s) => s.toggle)
  const next = usePlayer((s) => s.next)
  const prev = usePlayer((s) => s.prev)
  const setVolume = usePlayer((s) => s.setVolume)
  const toggleMute = usePlayer((s) => s.toggleMute)
  const toggleShuffle = usePlayer((s) => s.toggleShuffle)
  const cycleRepeat = usePlayer((s) => s.cycleRepeat)
  const setPanel = useUI((s) => s.setPanel)
  const openQueue = (): void => useUI.setState({ queueOpen: !useUI.getState().queueOpen })
  const openNowPlaying = (): void => useUI.setState({ nowPlayingOpen: true })
  const queueOpen = useUI((s) => s.queueOpen)
  const nowPlayingOpen = useUI((s) => s.nowPlayingOpen)
  const eqOpen = useUI((s) => s.eqOpen)
  const showVisualizer = useSettings((s) => !!s.settings?.showVisualizer)
  const outputDevice = usePlayer((s) => s.outputDevice)

  const [sleepOpen, setSleepOpen] = useState(false)
  const sleepRef = useRef<HTMLDivElement | null>(null)
  const [outOpen, setOutOpen] = useState(false)
  const outRef = useRef<HTMLDivElement | null>(null)
  const [outputs, setOutputs] = useState<OutputDevice[]>([])
  const [outputSupported, setOutputSupported] = useState(true)

  const refreshOutputs = async (): Promise<OutputDevice[]> => {
    const supported = engine.canSelectOutput()
    setOutputSupported(supported)
    const devices = supported ? normalizeOutputDevices(await engine.listOutputs()) : []
    setOutputs(devices)
    return devices
  }

  const chooseOutput = async (id: string): Promise<void> => {
    const ok = await usePlayer.getState().setOutputDevice(id)
    if (ok) {
      useUI.getState().toast('Audio output: ' + outputDeviceLabel(id, outputs) + '.', 'success')
      setOutOpen(false)
    } else {
      const devices = await refreshOutputs()
      useUI.getState().toast('That audio output device is not available. Using ' + outputDeviceLabel(resolveOutputDevice(id, devices), devices) + '.', 'error')
    }
  }

  useEffect(() => {
    if (!sleepOpen) return
    const onDown = (e: MouseEvent): void => {
      if (sleepRef.current && !sleepRef.current.contains(e.target as Node)) setSleepOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setSleepOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [sleepOpen])

  useEffect(() => {
    if (!outOpen) return
    void refreshOutputs()
    const onDown = (e: MouseEvent): void => {
      if (outRef.current && !outRef.current.contains(e.target as Node)) setOutOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOutOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [outOpen])

  // Follow device changes (for example unplugging headphones) and fall back to the system default.
  useEffect(() => {
    const md = navigator.mediaDevices
    if (!md?.addEventListener) return
    const onChange = (): void => {
      void refreshOutputs().then((devices) => {
        const cur = usePlayer.getState().outputDevice
        if (cur !== DEFAULT_OUTPUT_DEVICE && resolveOutputDevice(cur, devices) === DEFAULT_OUTPUT_DEVICE) {
          void usePlayer.getState().setOutputDevice(DEFAULT_OUTPUT_DEVICE).then((ok) => {
            if (ok) useUI.getState().toast('The audio output device was removed. Using the system default instead.', 'info')
          })
        }
      })
    }
    md.addEventListener('devicechange', onChange)
    return () => md.removeEventListener('devicechange', onChange)
  }, [])

  const song = current
  const cover = coverSrc(song)
  const volPct = Math.round((muted ? 0 : volume) * 100)

  const toggleFavorite = (): void => {
    if (!song) return
    void window.auralis.library.setFavorite(song.id, !song.favorite)
  }

  const sleepActive = !!sleepEndsAt || sleepAtTrackEnd
  const sleepTitle = useMemo(() => {
    if (sleepAtTrackEnd) return 'Sleep timer: end of track'
    if (sleepEndsAt) {
      const mins = Math.max(0, Math.ceil((sleepEndsAt - Date.now()) / 60000))
      return `Sleep timer: ${mins} min left`
    }
    return 'Sleep timer'
  }, [sleepEndsAt, sleepAtTrackEnd])

  return (
    <div className="relative z-40 shrink-0 px-4 pb-4">
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 8, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: 8, height: 0 }}
            className="mb-2 overflow-hidden"
          >
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-950/60 px-4 py-2 text-xs text-rose-200 backdrop-blur-xl">
              <span className="flex-1">{error}</span>
              <button className="text-rose-200 hover:text-white" onClick={() => usePlayer.setState({ error: null })} aria-label="Dismiss playback error">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="glass-strong relative flex h-[92px] items-center gap-4 overflow-visible rounded-3xl px-5 shadow-panel">
        <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

        {/* Track info */}
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <button onClick={openNowPlaying} disabled={!song} className="group relative shrink-0 disabled:cursor-default" title="Open now playing" aria-label="Open Now Playing">
            <Artwork src={cover} seed={song?.album || song?.title || 'auralis'} className="h-[58px] w-[58px] rounded-2xl shadow-lg transition-transform duration-300 group-hover:scale-[1.04]" />
            <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/40 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <Maximize2 className="h-4 w-4 text-white" />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            {song ? (
              <>
                <div className="flex items-center gap-2">
                  <p className="truncate text-[14px] font-semibold text-white" title={song.title}>
                    {song.title}
                  </p>
                  {song.source === 'platform' && <span className="chip shrink-0 !py-0.5 !text-[10px]">{platformLabel(song.platform)}</span>}
                </div>
                <p className="mt-0.5 truncate text-xs text-white/65" title={`${song.artist}${song.album ? ` · ${song.album}` : ''}`}>
                  {song.artist}
                  {song.album ? ` · ${song.album}` : ''}
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-white/70">Nothing playing</p>
                <p className="mt-0.5 text-xs text-white/60">Pick a song from your library to start listening.</p>
              </>
            )}
          </div>
          {song && (
            <motion.button whileTap={{ scale: 0.8 }} onClick={toggleFavorite} className={cn('icon-btn h-8 w-8 shrink-0', song.favorite && 'text-rose-400 hover:text-rose-300')} title={song.favorite ? 'Remove from favourites (F)' : 'Add to favourites (F)'} aria-label={song.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={song.favorite}>
              <Heart className={cn('h-[18px] w-[18px]', song.favorite && 'fill-current')} />
            </motion.button>
          )}
        </div>

        {/* Controls */}
        <div className="flex flex-[1.4] flex-col items-center gap-1.5">
          <div className="flex items-center gap-2">
            <button
              onClick={toggleShuffle}
              className={cn('icon-btn h-9 w-9', shuffle && 'text-[color:var(--accent)] hover:text-[color:var(--accent)]')}
              title={shuffle ? 'Shuffle on' : 'Shuffle off'}
              aria-label="Shuffle"
              aria-pressed={shuffle}
            >
              <Shuffle className="h-[17px] w-[17px]" />
            </button>
            <button onClick={() => prev()} disabled={!song} className="icon-btn h-10 w-10" title="Previous (Ctrl + Left)" aria-label="Previous track">
              <SkipBack className="h-5 w-5 fill-current" />
            </button>
            <motion.button
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.9 }}
              onClick={toggle}
              disabled={!song}
              className="relative flex h-12 w-12 items-center justify-center rounded-full text-white shadow-glow accent-gradient disabled:opacity-40 disabled:shadow-none"
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={isPlaying ? 'pause' : 'play'}
                    initial={{ scale: 0.5, opacity: 0, rotate: -30 }}
                    animate={{ scale: 1, opacity: 1, rotate: 0 }}
                    exit={{ scale: 0.5, opacity: 0, rotate: 30 }}
                    transition={{ duration: 0.15 }}
                    className="flex items-center justify-center"
                  >
                    {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
                  </motion.span>
                </AnimatePresence>
              )}
            </motion.button>
            <button onClick={() => next()} disabled={!song} className="icon-btn h-10 w-10" title="Next (Ctrl + Right)" aria-label="Next track">
              <SkipForward className="h-5 w-5 fill-current" />
            </button>
            <button
              onClick={cycleRepeat}
              className={cn('icon-btn h-9 w-9', repeat !== 'off' && 'text-[color:var(--accent)] hover:text-[color:var(--accent)]')}
              title={repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat all' : 'Repeat one'}
              aria-label="Repeat"
              aria-pressed={repeat !== 'off'}
            >
              {repeat === 'one' ? <Repeat1 className="h-[17px] w-[17px]" /> : <Repeat className="h-[17px] w-[17px]" />}
            </button>
          </div>

          <PlayerProgress fallbackDuration={song?.duration || 0} disabled={!song || song.streamOnly} />
        </div>

        {/* Right controls */}
        <div className="flex flex-1 items-center justify-end gap-0.5">
          <button
            className={cn('icon-btn', nowPlayingOpen && 'text-[color:var(--accent)]')}
            onClick={openNowPlaying}
            title="Now playing & lyrics (L)"
            aria-label="Open Now Playing"
            aria-pressed={nowPlayingOpen}
          >
            <Mic2 className="h-[18px] w-[18px]" />
          </button>
          <button
            className={cn('icon-btn', showVisualizer ? 'text-[color:var(--accent)]' : 'text-white/60')}
            onClick={() => {
              void useSettings.getState().update({ showVisualizer: !showVisualizer })
              useUI.getState().toast(showVisualizer ? 'Visualiser hidden.' : 'Visualiser shown.', 'info')
            }}
            title={showVisualizer ? 'Hide visualiser (V)' : 'Show visualiser (V)'}
            aria-label="Toggle visualiser"
            aria-pressed={showVisualizer}
          >
            <Activity className="h-[18px] w-[18px]" />
          </button>
          <button className={cn('icon-btn', eqOpen && 'text-[color:var(--accent)]')} onClick={() => setPanel('eqOpen', true)} title="Equaliser (E)" aria-label="Open equaliser">
            <SlidersHorizontal className="h-[18px] w-[18px]" />
          </button>
          <button className={cn('icon-btn', queueOpen && 'bg-white/[0.08] text-[color:var(--accent)]')} onClick={openQueue} title="Queue (Q)" aria-label="Play queue" aria-pressed={queueOpen}>
            <ListMusic className="h-[18px] w-[18px]" />
          </button>
          <button className="icon-btn" onClick={() => window.auralis.mini.open()} title="Mini player" aria-label="Open mini player">
            <PictureInPicture2 className="h-[18px] w-[18px]" />
          </button>
          <div className="relative" ref={sleepRef}>
            <button
              className={cn('icon-btn', sleepActive && 'text-[color:var(--accent)]')}
              onClick={() => setSleepOpen((v) => !v)}
              title={sleepTitle}
              aria-label={sleepTitle}
              aria-haspopup="dialog"
              aria-expanded={sleepOpen}
            >
              <Timer className="h-[18px] w-[18px]" />
            </button>
            <AnimatePresence>{sleepOpen && <SleepTimerPopover onClose={() => setSleepOpen(false)} />}</AnimatePresence>
          </div>

          <div className="relative" ref={outRef}>
            <button
              className={cn('icon-btn', outOpen && 'bg-white/[0.08] text-[color:var(--accent)]')}
              onClick={() => setOutOpen((v) => !v)}
              title={`Audio output: ${outputDeviceLabel(outputDevice, outputs)}`}
              aria-label="Audio output device"
              aria-haspopup="menu"
              aria-expanded={outOpen}
            >
              <Headphones className="h-[18px] w-[18px]" />
            </button>
            <AnimatePresence>
              {outOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.97 }}
                  transition={{ duration: 0.16 }}
                  role="menu"
                  aria-label="Audio output device"
                  className="absolute bottom-[calc(100%+14px)] right-0 z-50 w-64 rounded-2xl border border-white/10 bg-[#130e2b]/95 p-3 shadow-panel backdrop-blur-2xl"
                >
                  <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-white/65">Audio output</p>
                  {!outputSupported ? (
                    <p className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-white/55">
                      This build does not allow choosing an output device. Audio plays on the system default device.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {[DEFAULT_OUTPUT_DEVICE, ...outputs.map((d) => d.deviceId)].map((id) => (
                        <button
                          key={id}
                          onClick={() => void chooseOutput(id)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition',
                            outputDevice === id ? 'bg-[color:var(--accent-soft)] text-white' : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                          )}
                          role="menuitemradio"
                          aria-checked={outputDevice === id}
                        >
                          <span className="truncate">{outputDeviceLabel(id, outputs)}</span>
                          {outputDevice === id && <Check className="h-3.5 w-3.5 shrink-0 text-[color:var(--accent)]" />}
                        </button>
                      ))}
                      {outputs.length === 0 && (
                        <p className="px-2 py-1.5 text-[11px] leading-relaxed text-white/65">
                          No other output devices were found. Audio uses the system default device.
                        </p>
                      )}
                    </div>
                  )}
                  <p className="mt-2 px-1 text-[10.5px] leading-relaxed text-white/60">
                    Windows can hide device names until Auralis may use audio devices. Unnamed devices get numbered names.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="ml-2 flex items-center gap-2">
            <button className="icon-btn h-8 w-8" onClick={toggleMute} title={muted ? 'Unmute (M)' : 'Mute (M)'} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted}>
              {muted || volume === 0 ? <VolumeX className="h-[18px] w-[18px]" /> : volume < 0.5 ? <Volume1 className="h-[18px] w-[18px]" /> : <Volume2 className="h-[18px] w-[18px]" />}
            </button>
            <div className="w-24">
              <input
                type="range"
                className="range"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                style={{ ['--fill' as string]: `${volPct}%` }}
                onChange={(e) => setVolume(Number(e.target.value))}
                onDoubleClick={toggleMute}
                aria-label="Volume"
                aria-valuetext={`${Math.round((muted ? 0 : volume) * 100)} percent`}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
