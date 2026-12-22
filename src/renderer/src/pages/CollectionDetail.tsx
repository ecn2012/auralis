import { useMemo } from 'react'
import { Disc3, Play, Shuffle, User } from 'lucide-react'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { Artwork } from '../components/Artwork'
import { EmptyState } from '../components/EmptyState'
import { SongRow } from '../components/SongRow'
import { groupAlbums, groupArtists } from '../lib/selectors'
import { coverSrc, formatLongDuration, pluralize } from '../lib/utils'

export function AlbumDetailPage({ albumKey }: { albumKey: string }): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const navigate = useUI((s) => s.navigate)
  const album = useMemo(() => groupAlbums(songs).find((a) => a.key === albumKey), [songs, albumKey])

  if (!album) {
    return (
      <div className="glass">
        <EmptyState icon={Disc3} title="Album not found" description="This album has no songs in your library any more." action={{ label: 'Back to library', onClick: () => navigate('library') }} />
      </div>
    )
  }
  const total = album.songs.reduce((acc, s) => acc + (s.duration || 0), 0)

  return (
    <div>
      <div className="relative mb-7 overflow-hidden rounded-[28px] border border-white/[0.08] bg-gradient-to-br from-white/[0.07] to-transparent p-7 shadow-panel">
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(var(--accent-rgb),0.4),transparent_65%)] blur-2xl" />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-end">
          <Artwork src={coverSrc(album)} seed={album.name + album.artist} className="h-[196px] w-[196px] rounded-3xl shadow-[0_30px_70px_-24px_rgba(0,0,0,0.9)] ring-1 ring-white/10" iconClassName="h-16 w-16" />
          <div className="min-w-0 flex-1">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">Album</p>
            <h1 className="text-gradient font-display text-[34px] font-semibold leading-tight tracking-tight">{album.name}</h1>
            <button onClick={() => navigate(`artist/${encodeURIComponent(album.artist)}`)} className="mt-1.5 text-sm font-medium text-white/60 transition hover:text-white">
              {album.artist}
            </button>
            <p className="mt-2 text-xs text-white/40">
              {album.year ? `${album.year} · ` : ''}
              {pluralize(album.songs.length, 'song')} · {formatLongDuration(total)}
            </p>
            <div className="mt-4 flex gap-2">
              <button className="btn-primary !rounded-full !px-5" onClick={() => usePlayer.getState().playQueue(album.songs, 0)}>
                <Play className="h-4 w-4 fill-current" /> Play
              </button>
              <button className="btn-ghost !rounded-full !px-5" onClick={() => usePlayer.getState().playQueue(album.songs, 0, { shuffle: true })}>
                <Shuffle className="h-4 w-4" /> Shuffle
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="glass overflow-hidden p-2">
        {album.songs.map((song, i) => (
          <SongRow key={song.id} song={song} index={i} queue={album.songs} showIndex showAlbum={false} />
        ))}
      </div>
    </div>
  )
}

export function ArtistDetailPage({ artistName }: { artistName: string }): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const navigate = useUI((s) => s.navigate)
  const artist = useMemo(() => groupArtists(songs).find((a) => a.name === artistName), [songs, artistName])

  if (!artist) {
    return (
      <div className="glass">
        <EmptyState icon={User} title="Artist not found" description="No songs by this artist are in your library." action={{ label: 'Back to library', onClick: () => navigate('library') }} />
      </div>
    )
  }
  const sorted = [...artist.songs].sort((a, b) => b.playCount - a.playCount || a.title.localeCompare(b.title))
  const total = artist.songs.reduce((acc, s) => acc + (s.duration || 0), 0)

  return (
    <div>
      <div className="relative mb-7 overflow-hidden rounded-[28px] border border-white/[0.08] bg-gradient-to-br from-white/[0.07] to-transparent p-7 shadow-panel">
        <div className="pointer-events-none absolute -left-20 -top-28 h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(var(--accent-rgb),0.4),transparent_65%)] blur-2xl" />
        <div className="relative flex flex-col items-start gap-6 md:flex-row md:items-end">
          {coverSrc(artist) ? (
            <Artwork src={coverSrc(artist)} seed={artist.name} rounded="rounded-full" className="h-[176px] w-[176px] shadow-[0_30px_70px_-24px_rgba(0,0,0,0.9)] ring-1 ring-white/10" iconClassName="h-14 w-14" />
          ) : (
            <div className="flex h-[176px] w-[176px] items-center justify-center rounded-full accent-gradient shadow-glow">
              <User className="h-16 w-16 text-white" strokeWidth={1.3} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">Artist</p>
            <h1 className="text-gradient font-display text-[34px] font-semibold leading-tight tracking-tight">{artist.name}</h1>
            <p className="mt-2 text-xs text-white/40">
              {pluralize(artist.songs.length, 'song')} · {pluralize(artist.albums.length, 'album')} · {formatLongDuration(total)}
            </p>
            <div className="mt-4 flex gap-2">
              <button className="btn-primary !rounded-full !px-5" onClick={() => usePlayer.getState().playQueue(sorted, 0)}>
                <Play className="h-4 w-4 fill-current" /> Play top songs
              </button>
              <button className="btn-ghost !rounded-full !px-5" onClick={() => usePlayer.getState().playQueue(sorted, 0, { shuffle: true })}>
                <Shuffle className="h-4 w-4" /> Shuffle
              </button>
            </div>
          </div>
        </div>
      </div>
      <h2 className="mb-3 font-display text-[19px] font-semibold text-white">Songs</h2>
      <div className="glass overflow-hidden p-2">
        {sorted.map((song, i) => (
          <SongRow key={song.id} song={song} index={i} queue={sorted} showIndex />
        ))}
      </div>
    </div>
  )
}
