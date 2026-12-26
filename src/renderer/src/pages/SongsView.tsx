import { useMemo, useState } from 'react'
import { ArrowDownWideNarrow, Heart, Play, Search, Shuffle, X } from 'lucide-react'
import type { Song } from '@shared/types'
import { usePlayer } from '../store/player'
import { SongRow } from '../components/SongRow'
import { EmptyState } from '../components/EmptyState'
import { searchSongs, sortSongs, type SortKey } from '../lib/selectors'
import { cn, pluralize } from '../lib/utils'

interface SongsViewProps {
  songs: Song[]
  playlistId?: number
  showAlbum?: boolean
  showArtwork?: boolean
  showIndex?: boolean
  defaultSort?: SortKey
  emptyTitle?: string
  emptyDescription?: string
  emptyIcon?: React.ComponentType<{ className?: string }>
  emptyAction?: { label: string; onClick: () => void }
  toolbar?: boolean
  sourceLabel?: string
}

const SORT_LABELS: Record<SortKey, string> = {
  title: 'Title',
  artist: 'Artist',
  album: 'Album',
  added: 'Date added',
  duration: 'Duration',
  played: 'Most played'
}

export function SongsView({
  songs,
  playlistId,
  showAlbum = true,
  showArtwork = true,
  showIndex = true,
  defaultSort = 'title',
  emptyTitle = 'No songs here yet',
  emptyDescription = 'Import music or change your filters.',
  emptyIcon = Heart,
  emptyAction,
  toolbar = true,
  sourceLabel
}: SongsViewProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [sortState, setSortState] = useState<SortKey>(defaultSort === 'played' ? 'played' : defaultSort)
  const [genre, setGenre] = useState('all')
  const [artist, setArtist] = useState('all')
  const [album, setAlbum] = useState('all')
  const [length, setLength] = useState<'any' | 'short' | 'long'>('any')
  const [favOnly, setFavOnly] = useState(false)

  const genres = useMemo(() => {
    const set = new Set<string>()
    for (const s of songs) if (s.genre) set.add(s.genre)
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [songs])

  const artists = useMemo(() => {
    const set = new Set<string>()
    for (const s of songs) if (s.artist) set.add(s.artist)
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [songs])

  const albums = useMemo(() => {
    const set = new Set<string>()
    for (const s of songs) if (s.album) set.add(s.album)
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [songs])

  const hasFilters = query !== '' || genre !== 'all' || artist !== 'all' || album !== 'all' || length !== 'any' || favOnly
  const activeSort = hasFilters ? sortState : defaultSort === 'played' ? 'played' : sortState

  const filtered = useMemo(() => {
    let list = searchSongs(songs, query)
    if (genre !== 'all') list = list.filter((s) => s.genre === genre)
    if (artist !== 'all') list = list.filter((s) => s.artist === artist)
    if (album !== 'all') list = list.filter((s) => s.album === album)
    if (favOnly) list = list.filter((s) => s.favorite)
    if (length === 'short') list = list.filter((s) => (s.duration || 0) < 180)
    if (length === 'long') list = list.filter((s) => (s.duration || 0) >= 300)
    return sortSongs(list, activeSort)
  }, [songs, query, genre, artist, album, favOnly, length, activeSort])

  const totalDuration = useMemo(() => filtered.reduce((acc, s) => acc + (s.duration || 0), 0), [filtered])
  const clearFilters = (): void => {
    setQuery('')
    setGenre('all')
    setArtist('all')
    setAlbum('all')
    setLength('any')
    setFavOnly(false)
  }

  return (
    <div>
      {toolbar && (
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
            <input className="input !pl-10" aria-label="Filter songs" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by title, artist, album, genre…" />
            {query && (
              <button className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white" onClick={() => setQuery('')} aria-label="Clear filter">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3">
            <ArrowDownWideNarrow className="h-4 w-4 text-white/60" />
            <select
              className="bg-transparent py-2.5 text-sm text-white/75 outline-none"
              value={activeSort}
              onChange={(e) => setSortState(e.target.value as SortKey)}
              aria-label="Sort songs"
            >
              {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                <option key={k} value={k} className="bg-[#140f2c]">
                  Sort: {SORT_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          {artists.length > 0 && (
            <select className="input !w-40" value={artist} onChange={(e) => setArtist(e.target.value)} aria-label="Filter by artist">
              <option value="all" className="bg-[#140f2c]">All artists</option>
              {artists.map((a) => (
                <option key={a} value={a} className="bg-[#140f2c]">
                  {a}
                </option>
              ))}
            </select>
          )}
          {albums.length > 0 && (
            <select className="input !w-40" value={album} onChange={(e) => setAlbum(e.target.value)} aria-label="Filter by album">
              <option value="all" className="bg-[#140f2c]">All albums</option>
              {albums.map((a) => (
                <option key={a} value={a} className="bg-[#140f2c]">
                  {a}
                </option>
              ))}
            </select>
          )}
          {genres.length > 0 && (
            <select className="input !w-40" value={genre} onChange={(e) => setGenre(e.target.value)} aria-label="Filter by genre">
              <option value="all" className="bg-[#140f2c]">All genres</option>
              {genres.map((g) => (
                <option key={g} value={g} className="bg-[#140f2c]">
                  {g}
                </option>
              ))}
            </select>
          )}
          <select className="input !w-36" value={length} onChange={(e) => setLength(e.target.value as 'any' | 'short' | 'long')} aria-label="Filter by length">
            <option value="any" className="bg-[#140f2c]">Any length</option>
            <option value="short" className="bg-[#140f2c]">Under 3 min</option>
            <option value="long" className="bg-[#140f2c]">5 min or more</option>
          </select>
          <button
            onClick={() => setFavOnly((v) => !v)}
            aria-pressed={favOnly}
            className={cn('btn-ghost !px-3.5', favOnly && '!border-rose-400/40 !bg-rose-500/15 !text-rose-200')}
            title="Show favourites only"
          >
            <Heart className={cn('h-4 w-4', favOnly && 'fill-current')} /> Favourites
          </button>
          <div className="ml-auto flex items-center gap-2">
            <button className="btn-primary !py-2" disabled={!filtered.length} onClick={() => usePlayer.getState().playQueue(filtered, 0)}>
              <Play className="h-4 w-4 fill-current" /> Play
            </button>
            <button className="btn-ghost !py-2" disabled={!filtered.length} onClick={() => usePlayer.getState().playQueue(filtered, 0, { shuffle: true })} title="Shuffle play" aria-label="Shuffle play">
              <Shuffle className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="glass">
          <EmptyState
            icon={emptyIcon}
            title={hasFilters ? 'No songs match these filters' : emptyTitle}
            description={hasFilters ? 'Clear the search or filters to see more of your music.' : emptyDescription}
            action={hasFilters ? { label: 'Clear filters', onClick: clearFilters } : emptyAction}
            compact={hasFilters}
          />
        </div>
      ) : (
        <div className="glass overflow-hidden p-2">
          <div className="hidden grid-cols-[28px_minmax(0,5fr)_minmax(0,3fr)_auto] items-center gap-3 border-b border-white/[0.05] px-3 pb-2 pt-2 text-[10px] font-semibold uppercase tracking-wider text-white/60 md:grid">
            <span>#</span>
            <span>Title</span>
            <span>{showAlbum ? 'Album' : ''}</span>
            <span className="pr-[136px] text-right">{pluralize(filtered.length, 'song')} · {Math.round(totalDuration / 60)} min</span>
          </div>
          <div className="max-h-[calc(100vh-330px)] min-h-[200px] space-y-0.5 overflow-y-auto pr-0.5">
            {filtered.slice(0, 2000).map((song, i) => (
              <SongRow key={song.id} song={song} index={i} queue={filtered} showAlbum={showAlbum} showArtwork={showArtwork} showIndex={showIndex} playlistId={playlistId} />
            ))}
          </div>
          {filtered.length > 2000 && <p className="px-4 py-2.5 text-[11px] text-white/60">Showing the first 2000 songs. Use search or filters to narrow the list.</p>}
          {sourceLabel && <p className="px-4 py-2.5 text-[11px] text-white/60">{sourceLabel}</p>}
        </div>
      )}
    </div>
  )
}
