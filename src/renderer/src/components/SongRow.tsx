import { memo, type DragEvent, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { Heart, MoreHorizontal, Play } from 'lucide-react'
import type { Song } from '@shared/types'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { Artwork } from './Artwork'
import { cn, coverSrc, formatTime, platformLabel } from '../lib/utils'

interface SongRowProps {
  song: Song
  index?: number
  queue?: Song[]
  showAlbum?: boolean
  showArtwork?: boolean
  showIndex?: boolean
  draggable?: boolean
  onDragStart?: (e: DragEvent<HTMLDivElement>) => void
  onDragOver?: (e: DragEvent<HTMLDivElement>) => void
  onDrop?: (e: DragEvent<HTMLDivElement>) => void
  onDragEnd?: () => void
  playlistId?: number
  isDragging?: boolean
  dropIndicator?: 'above' | 'below' | null
  trailing?: ReactNode
  subtitleOverride?: string
}

export const SongRow = memo(function SongRow({
  song,
  index,
  queue,
  showAlbum = true,
  showArtwork = true,
  showIndex = false,
  draggable = false,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  playlistId,
  isDragging,
  dropIndicator,
  trailing,
  subtitleOverride
}: SongRowProps) {
  // Both selectors return booleans, so a row only re-renders when its own state changes.
  const isCurrent = usePlayer((s) => s.current?.id === song.id)
  const isPlaying = usePlayer((s) => s.current?.id === song.id && s.isPlaying)

  const play = (): void => {
    const player = usePlayer.getState()
    if (song.streamOnly || song.source === 'platform') {
      player.playSong(song)
      return
    }
    if (queue && queue.length) {
      const idx = queue.findIndex((s) => s.id === song.id)
      player.playQueue(queue, idx < 0 ? 0 : idx)
    } else {
      player.playSong(song)
    }
  }

  const openMenu = (e: React.MouseEvent): void => {
    e.stopPropagation()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    useUI.getState().openContextMenu({ x: rect.right - 8, y: rect.bottom + 4, song, playlistId })
  }

  const toggleFav = (e: React.MouseEvent): void => {
    e.stopPropagation()
    void window.auralis.library.setFavorite(song.id, !song.favorite)
  }

  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onDoubleClick={play}
      onContextMenu={(e) => {
        e.preventDefault()
        openMenu(e)
      }}
      className={cn(
        'group relative grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2 transition-colors duration-150 md:grid-cols-[28px_minmax(0,5fr)_minmax(0,3fr)_auto]',
        isCurrent ? 'bg-[color:var(--accent-soft)]' : 'hover:bg-white/[0.045]',
        isDragging && 'opacity-40',
        draggable && 'cursor-grab active:cursor-grabbing'
      )}
    >
      {dropIndicator && (
        <span className={cn('pointer-events-none absolute inset-x-2 h-[2px] rounded-full bg-[color:var(--accent)] shadow-[0_0_10px_var(--accent-glow)]', dropIndicator === 'above' ? '-top-[1px]' : '-bottom-[1px]')} />
      )}

      {/* Index / play button */}
      <div className="flex h-7 w-7 items-center justify-center">
        {showIndex && !isCurrent ? (
          <>
            <span className="text-xs tabular-nums text-white/60 group-hover:hidden">{index !== undefined ? index + 1 : ''}</span>
            <button onClick={play} className="hidden text-white group-hover:flex" title="Play" aria-label={`Play ${song.title}`}>
              <Play className="h-3.5 w-3.5 fill-current" />
            </button>
          </>
        ) : isCurrent ? (
          <span role="img" className={cn('eq-bars flex h-4 items-end gap-[2px]', isPlaying ? 'text-[color:var(--accent)]' : 'text-white/65')} aria-label={isPlaying ? 'Now playing' : 'Paused'}>
            <span style={{ height: 14, animationPlayState: isPlaying ? 'running' : 'paused', transform: isPlaying ? undefined : 'scaleY(0.4)' }} />
            <span style={{ height: 14, animationPlayState: isPlaying ? 'running' : 'paused', transform: isPlaying ? undefined : 'scaleY(0.6)' }} />
            <span style={{ height: 14, animationPlayState: isPlaying ? 'running' : 'paused', transform: isPlaying ? undefined : 'scaleY(0.3)' }} />
          </span>
        ) : (
          <button onClick={play} className="flex text-white/60 transition hover:text-white" title="Play" aria-label={`Play ${song.title}`}>
            <Play className="h-3.5 w-3.5 fill-current" />
          </button>
        )}
      </div>

      {/* Title block */}
      <div className="flex min-w-0 items-center gap-3">
        {showArtwork && (
          <button onClick={play} className="relative shrink-0" title="Play" aria-label={`Play ${song.title}`}>
            <Artwork src={coverSrc(song)} seed={song.album || song.title} className="h-10 w-10 rounded-lg" iconClassName="h-4 w-4" />
          </button>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className={cn('truncate text-[13.5px] font-medium', isCurrent ? 'text-[color:var(--accent)]' : 'text-white/90')} title={song.title}>
              {song.title}
            </p>
            {song.source === 'platform' && (
              <span className="chip shrink-0 !border-transparent !bg-white/[0.07] !px-1.5 !py-0 !text-[10px] text-white/55" title={`From ${platformLabel(song.platform)} · stream-only`}>
                {platformLabel(song.platform)}
              </span>
            )}
          </div>
          <p className="truncate text-xs text-white/65" title={song.artist}>
            {subtitleOverride || song.artist}
          </p>
        </div>
      </div>

      {/* Album */}
      <div className="hidden min-w-0 md:block">
        {showAlbum && (
          <p className="truncate text-xs text-white/65" title={song.album}>
            {song.album || '—'}
            {song.year ? ` · ${song.year}` : ''}
          </p>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-1">
        {trailing}
        <motion.button whileTap={{ scale: 0.8 }} onClick={toggleFav} className={cn('icon-btn h-8 w-8', song.favorite ? 'text-rose-400 hover:text-rose-300' : 'opacity-0 group-hover:opacity-100')} title={song.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-label={song.favorite ? `Remove ${song.title} from favourites` : `Add ${song.title} to favourites`} aria-pressed={song.favorite}>
          <Heart className={cn('h-4 w-4', song.favorite && 'fill-current')} />
        </motion.button>
        <span className="w-10 text-right text-xs tabular-nums text-white/65">{formatTime(song.duration)}</span>
        <button onClick={openMenu} className="icon-btn h-8 w-8 opacity-0 group-hover:opacity-100" title="More options" aria-label={`More options for ${song.title}`} aria-haspopup="menu">
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
})
