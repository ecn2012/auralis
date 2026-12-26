import { motion } from 'framer-motion'
import { Pause, Play, User } from 'lucide-react'
import type { PlaylistWithSongs, Song } from '@shared/types'
import type { AlbumGroup, ArtistGroup } from '../lib/selectors'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { Artwork } from './Artwork'
import { cn, coverSrc, platformLabel, pluralize } from '../lib/utils'
import { platformColor } from '../lib/utils'

function PlayOverlay({ onClick, playing = false, label }: { onClick: (e: React.MouseEvent) => void; playing?: boolean; label?: string }): React.JSX.Element {
  return (
    <motion.button
      initial={{ opacity: 0, y: 10, scale: 0.85 }}
      whileHover={{ scale: 1.08 }}
      whileTap={{ scale: 0.92 }}
      onClick={onClick}
      className="absolute bottom-3 right-3 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full text-white opacity-0 shadow-glow accent-gradient transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:translate-y-0 focus-visible:opacity-100"
      title={playing ? 'Pause' : 'Play'}
      aria-label={label || (playing ? 'Pause' : 'Play')}
    >
      {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
    </motion.button>
  )
}

export function SongCard({ song, queue, index = 0, subtitle }: { song: Song; queue?: Song[]; index?: number; subtitle?: string }): React.JSX.Element {
  const isCurrent = usePlayer((s) => s.current?.id === song.id)
  const active = usePlayer((s) => s.current?.id === song.id && s.isPlaying)
  const play = (e: React.MouseEvent): void => {
    e.stopPropagation()
    const st = usePlayer.getState()
    if (isCurrent) {
      st.toggle()
      return
    }
    if (song.streamOnly || song.source === 'platform') {
      st.playSong(song)
      return
    }
    const list = queue && queue.length ? queue : [song]
    const idx = list.findIndex((s) => s.id === song.id)
    st.playQueue(list, idx < 0 ? index : idx)
  }
  return (
    <motion.div
      whileHover={{ y: -4 }}
      transition={{ type: 'spring', stiffness: 400, damping: 26 }}
      onDoubleClick={play}
      className="group w-[168px] shrink-0 cursor-default"
    >
      <div className="relative">
        <div className="absolute -inset-2 rounded-3xl bg-[radial-gradient(circle,var(--accent-glow),transparent_70%)] opacity-0 blur-xl transition-opacity duration-500 group-hover:opacity-45" />
        <Artwork
          src={coverSrc(song)}
          seed={song.album || song.title}
          className="relative aspect-square w-full rounded-2xl shadow-xl ring-1 ring-white/[0.06] transition-shadow duration-300 group-hover:shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]"
          iconClassName="h-12 w-12"
        />
        {song.source === 'platform' && (
          <span className="chip absolute left-2.5 top-2.5 !border-transparent !bg-black/55 !text-[10px] backdrop-blur-md" style={{ color: platformColor(song.platform) }}>
            {platformLabel(song.platform)}
          </span>
        )}
        <PlayOverlay onClick={play} playing={active} label={active ? `Pause ${song.title}` : `Play ${song.title}`} />
      </div>
      <p className={cn('mt-3 truncate text-[13.5px] font-semibold', isCurrent ? 'text-[color:var(--accent)]' : 'text-white/90')} title={song.title}>
        {song.title}
      </p>
      <p className="mt-0.5 truncate text-xs text-white/65" title={subtitle || song.artist}>
        {subtitle || song.artist}
      </p>
    </motion.div>
  )
}

export function AlbumCard({ album }: { album: AlbumGroup }): React.JSX.Element {
  const navigate = useUI((s) => s.navigate)
  const play = (e: React.MouseEvent): void => {
    e.stopPropagation()
    const st = usePlayer.getState()
    const first = album.songs[0]
    if (first && st.current?.id === first.id && st.queue.length === album.songs.length) {
      st.toggle()
      return
    }
    st.playQueue(album.songs, 0)
  }
  const active = usePlayer((s) => s.isPlaying && !!s.current && album.songs.some((x) => x.id === s.current?.id))
  return (
    <motion.div
      whileHover={{ y: -4 }}
      transition={{ type: 'spring', stiffness: 400, damping: 26 }}
      className="group w-[168px] shrink-0 cursor-pointer"
      onClick={() => navigate(`album/${encodeURIComponent(album.key)}`)}
      role="link"
      tabIndex={0}
      aria-label={`Open album ${album.name} by ${album.artist}`}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          navigate(`album/${encodeURIComponent(album.key)}`)
        }
      }}
    >
      <div className="relative">
        <div className="absolute -inset-2 rounded-3xl bg-[radial-gradient(circle,var(--accent-glow),transparent_70%)] opacity-0 blur-xl transition-opacity duration-500 group-hover:opacity-45" />
        <Artwork src={coverSrc(album)} seed={album.name + album.artist} className="relative aspect-square w-full rounded-2xl shadow-xl ring-1 ring-white/[0.06]" iconClassName="h-12 w-12" />
        <PlayOverlay onClick={play} playing={active} label={active ? `Pause ${album.name}` : `Play ${album.name}`} />
      </div>
      <p className="mt-3 truncate text-[13.5px] font-semibold text-white/90" title={album.name}>
        {album.name}
      </p>
      <p className="mt-0.5 truncate text-xs text-white/65">
        {album.artist}
        {album.year ? ` · ${album.year}` : ''}
      </p>
    </motion.div>
  )
}

export function ArtistCard({ artist }: { artist: ArtistGroup }): React.JSX.Element {
  const navigate = useUI((s) => s.navigate)
  return (
    <motion.button
      whileHover={{ y: -4 }}
      transition={{ type: 'spring', stiffness: 400, damping: 26 }}
      className="group w-[150px] shrink-0 text-center"
      onClick={() => navigate(`artist/${encodeURIComponent(artist.name)}`)}
    >
      <div className="relative mx-auto w-[132px]">
        <div className="absolute -inset-2 rounded-full bg-[radial-gradient(circle,var(--accent-glow),transparent_70%)] opacity-0 blur-xl transition-opacity duration-500 group-hover:opacity-50" />
        {coverSrc(artist) ? (
          <Artwork src={coverSrc(artist)} seed={artist.name} rounded="rounded-full" className="relative aspect-square w-full shadow-xl ring-1 ring-white/[0.08]" iconClassName="h-10 w-10" />
        ) : (
          <div className="relative flex aspect-square w-full items-center justify-center rounded-full bg-gradient-to-br from-white/[0.12] to-white/[0.03] shadow-xl ring-1 ring-white/[0.08]">
            <User className="h-11 w-11 text-white/60" strokeWidth={1.4} />
          </div>
        )}
      </div>
      <p className="mt-3 truncate text-[13.5px] font-semibold text-white/90">{artist.name}</p>
      <p className="mt-0.5 text-xs text-white/65">{pluralize(artist.songs.length, 'song')}</p>
    </motion.button>
  )
}

export function playlistCover(playlist: PlaylistWithSongs): { coverPath: string | null; coverUrl: string | null } {
  const own = coverSrc(playlist)
  if (own) return { coverPath: playlist.coverPath, coverUrl: playlist.coverUrl }
  const first = playlist.songs.find((s) => coverSrc(s))
  return first ? { coverPath: first.coverPath, coverUrl: first.coverUrl } : { coverPath: null, coverUrl: null }
}

export function PlaylistCard({ playlist }: { playlist: PlaylistWithSongs }): React.JSX.Element {
  const navigate = useUI((s) => s.navigate)
  const cover = playlistCover(playlist)
  const play = (e: React.MouseEvent): void => {
    e.stopPropagation()
    if (!playlist.songs.length) return
    usePlayer.getState().playQueue(playlist.songs, 0)
  }
  return (
    <motion.div
      whileHover={{ y: -4 }}
      transition={{ type: 'spring', stiffness: 400, damping: 26 }}
      className="group w-[168px] shrink-0 cursor-pointer"
      onClick={() => navigate(`playlist/${playlist.id}`)}
      role="link"
      tabIndex={0}
      aria-label={`Open playlist ${playlist.name}`}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          navigate(`playlist/${playlist.id}`)
        }
      }}
    >
      <div className="relative">
        <div className="absolute -inset-2 rounded-3xl bg-[radial-gradient(circle,var(--accent-glow),transparent_70%)] opacity-0 blur-xl transition-opacity duration-500 group-hover:opacity-45" />
        <Artwork src={coverSrc(cover)} seed={playlist.name} className="relative aspect-square w-full rounded-2xl shadow-xl ring-1 ring-white/[0.06]" iconClassName="h-12 w-12" />
        {playlist.source === 'platform' && (
          <span className="chip absolute left-2.5 top-2.5 !border-transparent !bg-black/55 !text-[10px] backdrop-blur-md" style={{ color: platformColor(playlist.platform) }}>
            {platformLabel(playlist.platform)}
          </span>
        )}
        {playlist.songs.length > 0 && <PlayOverlay onClick={play} label={`Play ${playlist.name}`} />}
      </div>
      <p className="mt-3 truncate text-[13.5px] font-semibold text-white/90" title={playlist.name}>
        {playlist.name}
      </p>
      <p className="mt-0.5 truncate text-xs text-white/65">{pluralize(playlist.songs.length, 'song')}</p>
    </motion.div>
  )
}
