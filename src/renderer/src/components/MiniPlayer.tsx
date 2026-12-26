import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Heart, Maximize2, Pause, Pin, PinOff, Play, SkipBack, SkipForward, X } from 'lucide-react'
import type { MiniPlayerState } from '@shared/types'
import { Artwork } from './Artwork'
import { cn, coverSrc, formatTime } from '../lib/utils'

const EMPTY: MiniPlayerState = {
  song: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  shuffle: false,
  repeat: 'off',
  volume: 0.8,
  muted: false,
  favorite: false
}

/** Compact always-on-top player. Runs in its own window and talks to the main window over IPC. */
export function MiniPlayer(): React.JSX.Element {
  const [state, setState] = useState<MiniPlayerState>(EMPTY)
  const [pinned, setPinned] = useState(true)

  useEffect(() => {
    const off = window.auralis.mini.onState((s) => setState(s))
    return off
  }, [])

  const song = state.song
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const dur = state.duration || song?.duration || 0
  const pct = dur > 0 ? Math.min(100, (state.currentTime / dur) * 100) : 0
  const send = (cmd: Parameters<typeof window.auralis.mini.sendCommand>[0]): void => window.auralis.mini.sendCommand(cmd)

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#0b0720]/95 text-white backdrop-blur-2xl">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(var(--accent-rgb),0.35),transparent_60%)]" />
      <div className="pointer-events-none absolute inset-0 rounded-none border border-white/10" />

      {/* Drag bar */}
      <div className="drag relative z-10 flex h-8 shrink-0 items-center justify-between px-2.5">
        <span className="text-[9px] font-semibold uppercase tracking-[0.28em] text-white/60">Auralis · Mini</span>
        <div className="no-drag flex items-center gap-0.5">
          <button
            className="flex h-6 w-6 items-center justify-center rounded-md text-white/65 transition hover:bg-white/10 hover:text-white"
            onClick={() => {
              const next = !pinned
              setPinned(next)
              window.auralis.mini.setAlwaysOnTop(next)
            }}
            title={pinned ? 'Always on top: on' : 'Always on top: off'}
            aria-label={pinned ? 'Always on top: on' : 'Always on top: off'}
            aria-pressed={pinned}
          >
            {pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
          </button>
          <button className="flex h-6 w-6 items-center justify-center rounded-md text-white/65 transition hover:bg-white/10 hover:text-white" onClick={() => send({ type: 'open-main' })} title="Open main window" aria-label="Open main window">
            <Maximize2 className="h-3 w-3" />
          </button>
          <button className="flex h-6 w-6 items-center justify-center rounded-md text-white/65 transition hover:bg-rose-500/80 hover:text-white" onClick={() => window.auralis.mini.close()} title="Close mini player" aria-label="Close mini player">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="relative z-10 flex min-h-0 flex-1 items-center gap-3 px-3.5 pb-3">
        <div className="relative shrink-0">
          <Artwork src={coverSrc(song)} seed={song?.album || song?.title || 'auralis'} className="h-[76px] w-[76px] rounded-2xl shadow-xl ring-1 ring-white/10" iconClassName="h-7 w-7" />
          {state.isPlaying && (
            <motion.span
              className="absolute -inset-1 rounded-2xl border border-[color:var(--accent)]/50"
              animate={reduceMotion ? { opacity: 0.5 } : { opacity: [0.25, 0.75, 0.25] }}
              transition={reduceMotion ? { duration: 0 } : { duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-[14px] font-semibold text-white" title={song?.title}>
              {song ? song.title : 'Nothing playing'}
            </p>
            {song && (
              <button onClick={() => send({ type: 'favorite' })} className={cn('shrink-0 transition hover:scale-110', state.favorite ? 'text-rose-400' : 'text-white/60 hover:text-white')} title="Favourite" aria-label={state.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={state.favorite}>
                <Heart className={cn('h-4 w-4', state.favorite && 'fill-current')} />
              </button>
            )}
          </div>
          <p className="truncate text-[11.5px] text-white/65">
            {song ? `${song.artist}${song.album ? ` · ${song.album}` : ''}` : 'Start a song in the main window.'}
          </p>

          <div className="mt-2 flex items-center gap-3">
            <button className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white active:scale-90" onClick={() => send({ type: 'prev' })} disabled={!song} title="Previous" aria-label="Previous track">
              <SkipBack className="h-4 w-4 fill-current" />
            </button>
            <motion.button
              whileTap={{ scale: 0.88 }}
              className="flex h-10 w-10 items-center justify-center rounded-full text-white shadow-glow accent-gradient disabled:opacity-40"
              onClick={() => send({ type: 'toggle' })}
              disabled={!song}
              title={state.isPlaying ? 'Pause' : 'Play'}
              aria-label={state.isPlaying ? 'Pause' : 'Play'}
            >
              {state.isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
            </motion.button>
            <button className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white active:scale-90" onClick={() => send({ type: 'next' })} disabled={!song} title="Next" aria-label="Next track">
              <SkipForward className="h-4 w-4 fill-current" />
            </button>
            <div className="ml-auto flex items-center gap-2 text-[10px] tabular-nums text-white/65">
              <span>{formatTime(state.currentTime)}</span>
              <span>/</span>
              <span>{formatTime(dur)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Progress */}
      <button
        className="relative z-10 h-1.5 w-full shrink-0 cursor-pointer bg-white/[0.06]"
        title="Seek"
        aria-label="Seek"
        onClick={(e) => {
          if (!song || dur <= 0) return
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
          send({ type: 'seek', time: ratio * dur })
        }}
      >
        <div className="h-full accent-gradient transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </button>
    </div>
  )
}
