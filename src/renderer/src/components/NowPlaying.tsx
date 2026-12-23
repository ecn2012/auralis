import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ChevronDown,
  FileText,
  Heart,
  Import,
  Loader2,
  Mic2,
  Pause,
  Pencil,
  Play,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles
} from 'lucide-react'
import { currentLyricIndex, parseLyrics, type LyricLine } from '@shared/lrc'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { Artwork } from './Artwork'
import { Visualizer, type VisualizerStyle } from './Visualizer'
import { cn, coverSrc, formatTime, platformLabel } from '../lib/utils'

const STYLES: Array<{ id: VisualizerStyle; label: string }> = [
  { id: 'bars', label: 'Bars' },
  { id: 'wave', label: 'Wave' },
  { id: 'circular', label: 'Circle' },
  { id: 'spectrum', label: 'Spectrum' }
]

function LyricsPanel({ lines, synced, activeIdx }: { lines: LyricLine[]; synced: boolean; activeIdx: number }): React.JSX.Element {
  const activeRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (activeIdx < 0) return
    const el = activeRef.current
    const container = scrollRef.current
    if (!el || !container) return
    container.scrollTo({ top: el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' })
  }, [activeIdx])
  if (!lines.length) return <></>
  return (
    <div ref={scrollRef} className="selectable h-full space-y-1 overflow-y-auto py-8 pr-2 [mask-image:linear-gradient(to_bottom,transparent,black_12%,black_88%,transparent)]">
      {lines.map((line, i) => {
        const active = synced && i === activeIdx
        return (
          <motion.div
            key={`${i}-${line.time ?? 'p'}`}
            ref={active ? activeRef : undefined}
            animate={{ opacity: active ? 1 : synced && i < activeIdx ? 0.32 : synced ? 0.42 : 0.62, scale: active ? 1.03 : 1 }}
            transition={{ duration: 0.3 }}
            onClick={() => line.time !== null && usePlayer.getState().seek(line.time)}
            className={cn(
              'origin-left rounded-lg px-3 py-2 font-display text-[19px] font-semibold leading-snug transition-colors',
              active ? 'cursor-pointer bg-[color:var(--accent-soft)] text-white drop-shadow-[0_0_18px_var(--accent-glow)]' : 'text-white/80',
              line.time !== null && 'cursor-pointer hover:text-white'
            )}
          >
            {line.text || '♪'}
          </motion.div>
        )
      })}
    </div>
  )
}

/** Subscribes to currentTime so only the progress bar re-renders on time updates. */
function NowPlayingProgress({ fallbackDuration, disabled }: { fallbackDuration: number; disabled: boolean }): React.JSX.Element {
  const currentTime = usePlayer((s) => s.currentTime)
  const duration = usePlayer((s) => s.duration)
  const seek = usePlayer((s) => s.seek)
  const [scrub, setScrub] = useState<number | null>(null)
  const dur = duration || fallbackDuration || 0
  const shown = scrub ?? currentTime
  const commit = (): void => {
    if (scrub !== null) {
      seek(scrub)
      setScrub(null)
    }
  }
  return (
    <div className="mt-5 flex items-center gap-3">
      <span className="w-10 text-right text-xs tabular-nums text-white/50">{formatTime(shown)}</span>
      <input
        type="range"
        className="range flex-1"
        min={0}
        max={Math.max(1, dur)}
        step={0.05}
        value={Math.min(shown, Math.max(1, dur))}
        disabled={disabled}
        style={{ ['--fill' as string]: `${dur > 0 ? Math.min(100, (shown / dur) * 100) : 0}%` }}
        onChange={(e) => setScrub(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        aria-label="Playback position"
      />
      <span className="w-10 text-xs tabular-nums text-white/50">{formatTime(dur)}</span>
    </div>
  )
}

/** Subscribes to currentTime and re-renders only when the active lyric line changes. */
function LyricsPane({ lines, synced }: { lines: LyricLine[]; synced: boolean }): React.JSX.Element {
  const activeIdx = usePlayer((s) => (synced ? currentLyricIndex(lines, s.currentTime) : -1))
  return <LyricsPanel lines={lines} synced={synced} activeIdx={activeIdx} />
}

export function NowPlaying(): React.JSX.Element {
  const open = useUI((s) => s.nowPlayingOpen)
  const close = (): void => useUI.getState().setPanel('nowPlayingOpen', false)
  const current = usePlayer((s) => s.current)
  const isPlaying = usePlayer((s) => s.isPlaying)
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const settings = useSettings((s) => s.settings)
  const update = useSettings((s) => s.update)
  const [fetching, setFetching] = useState(false)

  const cover = coverSrc(current)
  const lines = useMemo(() => parseLyrics(current?.lyrics || ''), [current?.lyrics])
  const synced = useMemo(() => lines.some((l) => l.time !== null), [lines])
  const style: VisualizerStyle = settings?.visualizerStyle || 'bars'

  const findLyrics = async (): Promise<void> => {
    if (!current) return
    setFetching(true)
    try {
      const updated = await window.auralis.lyrics.fetch(current.id, true)
      if (updated?.lyrics) {
        usePlayer.getState().syncSong(updated)
        useUI.getState().toast(updated.lyricsSynced ? 'Synced lyrics found online.' : 'Lyrics found online.', 'success')
      } else {
        useUI.getState().toast('No lyrics found online for this song.', 'info')
      }
    } catch (err) {
      useUI.getState().toast((err as Error).message || 'Could not look up lyrics.', 'error')
    } finally {
      setFetching(false)
    }
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const player = usePlayer.getState()

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] flex flex-col overflow-hidden"
          initial={{ opacity: 0, y: 26, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 22, scale: 0.985 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* Backdrop */}
          <div className="absolute inset-0 bg-[#070512]" />
          {cover && <img src={cover} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-25 blur-[70px]" draggable={false} />}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(var(--accent-rgb),0.28),transparent_60%)]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/70" />

          {/* Header */}
          <div className="relative z-10 flex items-center justify-between px-8 py-5">
            <button onClick={close} className="no-drag btn-ghost !rounded-full !px-4 !py-2 !text-xs" title="Close (Esc)">
              <ChevronDown className="h-4 w-4" /> Now Playing
            </button>
            <div className="flex items-center gap-2">
              <div className="mr-2 hidden items-center gap-1 rounded-xl border border-white/[0.07] bg-white/[0.04] p-1 lg:flex">
                {STYLES.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => void update({ visualizerStyle: s.id })}
                    className={cn('rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-all', style === s.id ? 'bg-[color:var(--accent-soft)] text-white shadow-glow-sm' : 'text-white/45 hover:text-white')}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <button className="icon-btn" onClick={() => useUI.getState().setPanel('eqOpen', true)} title="Equalizer">
                <SlidersHorizontal className="h-[18px] w-[18px]" />
              </button>
              {current && (
                <button className="icon-btn" onClick={() => void window.auralis.library.setFavorite(current.id, !current.favorite)} title="Favourite">
                  <Heart className={cn('h-[18px] w-[18px]', current.favorite && 'fill-current text-rose-400')} />
                </button>
              )}
              <button className="no-drag btn-ghost !rounded-full !px-4 !py-2 !text-xs" onClick={close} title="Close (Esc)">
                Close
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-10 px-10 pb-8 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
            {/* Left: artwork and transport */}
            <div className="flex min-h-0 flex-col items-center justify-center">
              <div className="relative">
                <motion.div
                  className="absolute -inset-8 rounded-full blur-3xl"
                  style={{ background: 'radial-gradient(circle, var(--accent-glow), transparent 70%)' }}
                  animate={{ opacity: [0.45, 0.8, 0.45] }}
                  transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                />
                <motion.div animate={{ y: [0, -5, 0] }} transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }} className="relative">
                  <Artwork src={cover} seed={current?.album || current?.title || 'auralis'} className="h-[min(40vh,340px)] w-[min(40vh,340px)] rounded-[32px] shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] ring-1 ring-white/10" iconClassName="h-20 w-20" />
                </motion.div>
              </div>

              <div className="mt-7 w-full max-w-[460px] text-center">
                {current ? (
                  <>
                    <div className="flex items-center justify-center gap-2">
                      <h1 className="truncate font-display text-[26px] font-semibold tracking-tight text-white" title={current.title}>
                        {current.title}
                      </h1>
                      {current.source === 'platform' && <span className="chip shrink-0">{platformLabel(current.platform)}</span>}
                    </div>
                    <p className="mt-1 truncate text-sm text-white/55">
                      {current.artist}
                      {current.album ? ` — ${current.album}` : ''}
                    </p>
                  </>
                ) : (
                  <>
                    <h1 className="font-display text-2xl font-semibold text-white">Nothing playing</h1>
                    <p className="mt-1 text-sm text-white/45">Choose a song to light up this stage.</p>
                  </>
                )}

                {/* Progress */}
                <NowPlayingProgress fallbackDuration={current?.duration || 0} disabled={!current || current.streamOnly} />

                {/* Controls */}
                <div className="mt-4 flex items-center justify-center gap-4">
                  <button onClick={() => player.toggleShuffle()} className={cn('icon-btn h-11 w-11', shuffle && 'text-[color:var(--accent)]')} title="Shuffle">
                    <Shuffle className="h-5 w-5" />
                  </button>
                  <button onClick={() => player.prev()} disabled={!current} className="icon-btn h-12 w-12" title="Previous">
                    <SkipBack className="h-6 w-6 fill-current" />
                  </button>
                  <motion.button whileHover={{ scale: 1.06 }} whileTap={{ scale: 0.92 }} onClick={() => player.toggle()} disabled={!current} className="flex h-16 w-16 items-center justify-center rounded-full text-white shadow-glow accent-gradient disabled:opacity-40" title="Play / Pause">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span key={isPlaying ? 'p' : 'q'} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.5, opacity: 0 }} transition={{ duration: 0.15 }}>
                        {isPlaying ? <Pause className="h-6 w-6 fill-current" /> : <Play className="ml-1 h-6 w-6 fill-current" />}
                      </motion.span>
                    </AnimatePresence>
                  </motion.button>
                  <button onClick={() => player.next()} disabled={!current} className="icon-btn h-12 w-12" title="Next">
                    <SkipForward className="h-6 w-6 fill-current" />
                  </button>
                  <button onClick={() => player.cycleRepeat()} className={cn('icon-btn h-11 w-11', repeat !== 'off' && 'text-[color:var(--accent)]')} title="Repeat">
                    {repeat === 'one' ? <Repeat1 className="h-5 w-5" /> : <Repeat className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              {settings?.showVisualizer && (
                <div className="mt-4 w-full max-w-[460px]">
                  <Visualizer style={style} active={isPlaying} height={86} />
                </div>
              )}
            </div>

            {/* Right: lyrics */}
            <div className="glass flex min-h-[280px] flex-col overflow-hidden rounded-3xl">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <Mic2 className="h-4 w-4 text-[color:var(--accent)]" />
                  <p className="text-sm font-semibold text-white">Lyrics</p>
                  {current?.lyrics && <span className="chip !py-0.5 !text-[10px]">{synced ? 'Synced' : 'Plain text'}</span>}
                </div>
                {current && (
                  <div className="flex items-center gap-1">
                    {!current.lyrics && (
                      <button className="icon-btn h-8 w-8" title="Find lyrics online" disabled={fetching} onClick={() => void findLyrics()}>
                        {fetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                      </button>
                    )}
                    <button className="icon-btn h-8 w-8" title="Import .lrc file" onClick={async () => {
                      const updated = await window.auralis.lyrics.importLrc(current.id)
                      if (updated) {
                        player.syncSong(updated)
                        useUI.getState().toast(updated.lyricsSynced ? 'Synced lyrics imported.' : 'Lyrics imported.', 'success')
                      }
                    }}>
                      <Import className="h-4 w-4" />
                    </button>
                    <button className="icon-btn h-8 w-8" title="Edit lyrics" onClick={() => useUI.getState().openLyricsEditor(current.id)}>
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
              <div className="min-h-0 flex-1 px-4">
                {current?.lyrics && lines.length ? (
                  <LyricsPane lines={lines} synced={synced} />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                    <Sparkles className="mb-3 h-8 w-8 text-white/25" />
                    <p className="font-display text-lg font-semibold text-white/85">{current ? 'No lyrics yet' : 'Lyrics live here'}</p>
                    <p className="mt-1 max-w-xs text-xs leading-relaxed text-white/40">
                      {current
                        ? 'Auralis looks for lyrics automatically. You can also search online, import an .lrc file or write them by hand.'
                        : 'Play a song to see its lyrics. Auralis reads embedded lyrics and .lrc files, or finds them online.'}
                    </p>
                    {current && (
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <button className="btn-primary !py-1.5 !text-xs" disabled={fetching} onClick={() => void findLyrics()}>
                          {fetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />} Find lyrics online
                        </button>
                        <button className="btn-ghost !py-1.5 !text-xs" onClick={async () => {
                          const updated = await window.auralis.lyrics.importLrc(current.id)
                          if (updated) {
                            player.syncSong(updated)
                            useUI.getState().toast('Lyrics imported.', 'success')
                          }
                        }}>
                          <Import className="h-3.5 w-3.5" /> Import .lrc
                        </button>
                        <button className="btn-ghost !py-1.5 !text-xs" onClick={() => useUI.getState().openLyricsEditor(current.id)}>
                          <FileText className="h-3.5 w-3.5" /> Add lyrics
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
