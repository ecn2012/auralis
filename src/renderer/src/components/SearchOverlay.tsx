import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Disc3, ListMusic, Music2, Search, User, X } from 'lucide-react'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { Artwork } from './Artwork'
import { groupAlbums, groupArtists, searchSongs } from '../lib/selectors'
import { cn, coverSrc, platformLabel, pluralize } from '../lib/utils'
import { useFocusTrap } from '../lib/focus'

interface Row {
  key: string
  group: 'Songs' | 'Albums' | 'Artists' | 'Playlists'
  title: string
  subtitle: string
  artwork: { coverPath?: string | null; coverUrl?: string | null }
  seed: string
  badge?: string
  run: () => void
}

export function SearchOverlay(): React.JSX.Element {
  const open = useUI((s) => s.searchOpen)
  const close = (): void => useUI.getState().setPanel('searchOpen', false)
  const songs = useLibrary((s) => s.songs)
  const playlists = useLibrary((s) => s.playlists)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setSelected(0)
      setTimeout(() => inputRef.current?.focus(), 40)
    }
  }, [open])

  // Keeps keyboard focus inside the search dialog while it is open and returns it on close.
  useFocusTrap(panelRef, open)

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase()
    const out: Row[] = []
    const ui = useUI.getState()
    const player = usePlayer.getState()

    // Search once per query instead of once per song row.
    const filtered = q ? searchSongs(songs, q) : songs
    const matchedSongs = filtered.slice(0, q ? 8 : 5)
    for (const song of matchedSongs) {
      out.push({
        key: `song-${song.id}`,
        group: 'Songs',
        title: song.title,
        subtitle: `${song.artist}${song.album ? ` · ${song.album}` : ''}${song.source === 'platform' ? ` · ${platformLabel(song.platform)}` : ''}`,
        artwork: song,
        seed: song.album || song.title,
        badge: song.source === 'platform' ? 'Online' : undefined,
        run: () => {
          if (song.streamOnly || song.source === 'platform') {
            player.playSong(song)
            return
          }
          const idx = filtered.findIndex((s) => s.id === song.id)
          player.playQueue(filtered, idx < 0 ? 0 : idx)
        }
      })
    }
    if (q) {
      groupAlbums(songs)
        .filter((a) => `${a.name} ${a.artist}`.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((album) =>
          out.push({
            key: `album-${album.key}`,
            group: 'Albums',
            title: album.name,
            subtitle: `${album.artist} · ${pluralize(album.songs.length, 'song')}`,
            artwork: album,
            seed: album.name + album.artist,
            run: () => ui.navigate(`album/${encodeURIComponent(album.key)}`)
          })
        )
      groupArtists(songs)
        .filter((a) => a.name.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((artist) =>
          out.push({
            key: `artist-${artist.name}`,
            group: 'Artists',
            title: artist.name,
            subtitle: pluralize(artist.songs.length, 'song'),
            artwork: artist,
            seed: artist.name,
            run: () => ui.navigate(`artist/${encodeURIComponent(artist.name)}`)
          })
        )
    }
    playlists
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q))
      .slice(0, q ? 4 : 3)
      .forEach((pl) =>
        out.push({
          key: `playlist-${pl.id}`,
          group: 'Playlists',
          title: pl.name,
          subtitle: `${pluralize(pl.songs.length, 'song')}${pl.source === 'platform' ? ` · ${platformLabel(pl.platform)}` : ''}`,
          artwork: pl,
          seed: pl.name,
          run: () => ui.navigate(`playlist/${pl.id}`)
        })
      )
    return out
  }, [query, songs, playlists])

  useEffect(() => setSelected(0), [query])

  const groups = useMemo(() => {
    const order: Row['group'][] = ['Songs', 'Albums', 'Artists', 'Playlists']
    return order
      .map((g) => ({ name: g, rows: rows.filter((r) => r.group === g) }))
      .filter((g) => g.rows.length > 0)
  }, [rows])

  if (!open) return <></>

  const run = (row: Row | undefined): void => {
    if (!row) return
    close()
    row.run()
  }

  return (
    <AnimatePresence>
      <motion.div className="fixed inset-0 z-[85] flex items-start justify-center px-6 pt-[10vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
        <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={close} aria-hidden="true" />
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="Search"
          initial={{ opacity: 0, y: -14, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.98 }}
          transition={{ type: 'spring', damping: 28, stiffness: 340 }}
          className="glass-strong relative flex max-h-[70vh] w-full max-w-2xl flex-col overflow-hidden shadow-panel"
        >
          <div className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-4">
            <Search className="h-5 w-5 text-[color:var(--accent)]" aria-hidden="true" />
            <input
              ref={inputRef}
              aria-label="Search songs, artists, albums and playlists"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') close()
                else if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setSelected((s) => Math.min(rows.length - 1, s + 1))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setSelected((s) => Math.max(0, s - 1))
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  run(rows[selected])
                }
              }}
              placeholder="Search songs, artists, albums, playlists…"
              className="flex-1 bg-transparent text-[15px] text-white placeholder-white/55 outline-none"
            />
            <button onClick={close} className="icon-btn h-8 w-8" aria-label="Close search">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div ref={listRef} aria-live="polite" className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            {rows.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <p className="text-sm font-medium text-white/70">No matches for “{query}”</p>
                <p className="mt-1 text-xs text-white/65">Try a different title, artist or album.</p>
              </div>
            ) : (
              groups.map((g) => (
                <div key={g.name} className="mb-2">
                  <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/60">{g.name}</p>
                  {g.rows.map((row) => {
                    const idx = rows.indexOf(row)
                    return (
                      <button
                        key={row.key}
                        onMouseEnter={() => setSelected(idx)}
                        onClick={() => run(row)}
                        className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors', idx === selected ? 'bg-[color:var(--accent-soft)]' : 'hover:bg-white/[0.04]')}
                      >
                        {row.group === 'Artists' ? (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.07]">
                            <User className="h-4 w-4 text-white/60" />
                          </div>
                        ) : row.group === 'Playlists' ? (
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.07]">
                            <ListMusic className="h-4 w-4 text-white/60" />
                          </div>
                        ) : (
                          <Artwork src={coverSrc(row.artwork)} seed={row.seed} className="h-10 w-10 rounded-lg" iconClassName="h-4 w-4" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-medium text-white/90">{row.title}</p>
                          <p className="truncate text-xs text-white/65">{row.subtitle}</p>
                        </div>
                        {row.badge && <span className="chip !py-0.5 !text-[10px]">{row.badge}</span>}
                        {row.group === 'Songs' ? <Music2 className="h-3.5 w-3.5 text-white/55" /> : row.group === 'Albums' ? <Disc3 className="h-3.5 w-3.5 text-white/55" /> : null}
                      </button>
                    )
                  })}
                </div>
              ))
            )}
          </div>
          <div className="flex items-center gap-4 border-t border-white/[0.06] bg-black/20 px-5 py-2.5 text-[11px] text-white/60">
            <span><kbd className="rounded border border-white/10 px-1">↑</kbd> <kbd className="rounded border border-white/10 px-1">↓</kbd> navigate</span>
            <span><kbd className="rounded border border-white/10 px-1">Enter</kbd> open</span>
            <span><kbd className="rounded border border-white/10 px-1">Esc</kbd> close</span>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )
}
