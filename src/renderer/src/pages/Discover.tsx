import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Compass, ExternalLink, Globe2, Link2, Loader2, Plus, Search, Sparkles } from 'lucide-react'
import type { ExternalContent, ExternalTrack } from '@shared/types'
import { useLibrary } from '../store/library'
import { usePlatforms } from '../store/features'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { AlbumCard, ArtistCard, SongCard } from '../components/Cards'
import { EmptyState } from '../components/EmptyState'
import { PageHeader, Section, CardRow, InfoNote } from '../components/Page'
import { Artwork } from '../components/Artwork'
import { groupAlbums, groupArtists, recentlyAdded } from '../lib/selectors'
import { formatTime, platformColor, platformLabel } from '../lib/utils'

export function DiscoverPage(): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const platforms = usePlatforms((s) => s.platforms)
  const navigate = useUI((s) => s.navigate)
  const toast = useUI((s) => s.toast)

  const [source, setSource] = useState<string>('local')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [results, setResults] = useState<ExternalTrack[] | null>(null)
  const [error, setError] = useState('')

  const searchable = platforms.filter((p) => p.connected && p.capabilities.search)
  const connectable = platforms.filter((p) => !p.connected)

  const localResults = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return songs.filter((s) => `${s.title} ${s.artist} ${s.album} ${s.genre}`.toLowerCase().includes(q)).slice(0, 30)
  }, [query, songs])

  const albums = useMemo(() => groupAlbums(songs).slice(0, 10), [songs])
  const artists = useMemo(() => groupArtists(songs).slice(0, 10), [songs])
  const added = useMemo(() => recentlyAdded(songs, 10), [songs])

  const runSearch = async (): Promise<void> => {
    if (!query.trim()) return
    if (source === 'local') {
      setResults(null)
      setError('')
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await window.auralis.platforms.search(source, query.trim())
      setResults(res)
      if (!res.length) setError(`No results on ${platformLabel(source)} for “${query.trim()}”.`)
    } catch (err) {
      setError((err as Error).message || 'Search failed.')
      setResults(null)
    } finally {
      setLoading(false)
    }
  }

  const addExternal = async (track: ExternalTrack, platform: string): Promise<void> => {
    const content: ExternalContent = {
      platform,
      type: 'track',
      url: track.externalUrl,
      title: `${track.title} — ${track.artist}`,
      description: '',
      artworkUrl: track.artworkUrl,
      authorName: track.artist,
      tracks: [track],
      importable: true,
      playable: false,
      downloadable: false,
      notes: ''
    }
    try {
      await window.auralis.platforms.importContent(content)
      toast(`“${track.title}” added as an online track.`, 'success')
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  return (
    <div>
      <PageHeader
        icon={Compass}
        title="Discover"
        subtitle="Search your library, explore connected platforms, or bring in music from a link."
        actions={
          <>
            <button className="btn-ghost" onClick={() => navigate('import')}>
              <Link2 className="h-4 w-4" /> Import from link
            </button>
            <button className="btn-ghost" onClick={() => navigate('online')}>
              <Globe2 className="h-4 w-4" /> Online music
            </button>
          </>
        }
      />

      {/* Search */}
      <div className="glass relative mb-6 overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(var(--accent-rgb),0.35),transparent_65%)] blur-2xl" />
        <div className="relative">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Sparkles className="h-4 w-4 text-[color:var(--accent)]" /> Search music
          </p>
          <div className="flex flex-wrap gap-2.5">
            <select className="input !w-52" value={source} onChange={(e) => { setSource(e.target.value); setResults(null); setError('') }}>
              <option value="local" className="bg-[#140f2c]">My library</option>
              {searchable.map((p) => (
                <option key={p.id} value={p.id} className="bg-[#140f2c]">
                  {p.name}
                </option>
              ))}
            </select>
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
              <input
                className="input !pl-10"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
                placeholder={source === 'local' ? 'Find a song, artist or album in your library…' : `Search ${platformLabel(source)}…`}
              />
            </div>
            <button className="btn-primary" onClick={() => void runSearch()} disabled={!query.trim() || loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Search
            </button>
          </div>
          {source === 'local' && query.trim() && (
            <div className="mt-4 space-y-1">
              {localResults.length === 0 ? (
                <p className="px-2 py-4 text-sm text-white/40">Nothing in your library matches “{query}”.</p>
              ) : (
                localResults.map((song, i) => (
                  <button key={song.id} onClick={() => usePlayer.getState().playQueue(localResults, i)} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/[0.05]">
                    <Artwork src={song.coverPath ? `auralis-media://local/${encodeURIComponent(song.coverPath)}` : song.coverUrl} seed={song.album || song.title} className="h-10 w-10 rounded-lg" iconClassName="h-4 w-4" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-white/90">{song.title}</span>
                      <span className="block truncate text-xs text-white/45">{song.artist} · {song.album}</span>
                    </span>
                    <span className="text-xs tabular-nums text-white/35">{formatTime(song.duration)}</span>
                  </button>
                ))
              )}
            </div>
          )}
          {error && <p className="mt-3 text-xs text-rose-300">{error}</p>}
          {source !== 'local' && results && results.length > 0 && (
            <div className="mt-4 space-y-1">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-white/35">
                {platformLabel(source)} results · {results.length}
              </p>
              {results.map((track) => (
                <div key={track.externalId} className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-white/[0.05]">
                  <Artwork src={track.artworkUrl} seed={track.title} className="h-10 w-10 rounded-lg" iconClassName="h-4 w-4" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium text-white/90">{track.title}</p>
                    <p className="truncate text-xs text-white/45">{track.artist}{track.duration ? ` · ${formatTime(track.duration)}` : ''}</p>
                  </div>
                  <button className="btn-ghost !px-3 !py-1.5 !text-xs" onClick={() => void addExternal(track, source)}>
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                  <button className="icon-btn h-8 w-8" onClick={() => void window.auralis.app.openExternal(track.externalUrl)} title={`Open on ${platformLabel(source)}`}>
                    <ExternalLink className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {searchable.length === 0 && (
        <div className="mb-6">
          <InfoNote>
            Connect Spotify, YouTube Music, SoundCloud or Apple Music in Settings → Connected Platforms to search them here. Streaming platforms play on their own apps — Auralis imports their metadata and links.
          </InfoNote>
        </div>
      )}

      {/* Connect platforms */}
      {connectable.length > 0 && (
        <Section title="Expand your world" subtitle="Connect the platforms you already use" actionLabel="All platforms" onAction={() => navigate('platforms')}>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {connectable.slice(0, 6).map((p) => (
              <motion.button
                key={p.id}
                whileHover={{ y: -2 }}
                onClick={() => navigate('platforms')}
                className="glass flex items-center gap-3.5 p-4 text-left transition hover:border-white/15"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-base font-bold text-white shadow-lg" style={{ background: `linear-gradient(135deg, ${platformColor(p.id)}, ${platformColor(p.id)}77)` }}>
                  {p.name.charAt(0)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">{p.name}</span>
                  <span className="block truncate text-xs text-white/45">{p.connected ? 'Connected' : p.state === 'needs-config' ? 'Needs developer credentials' : p.state === 'link-only' ? 'Link detection only' : 'Not connected'}</span>
                </span>
                <Plus className="h-4 w-4 text-white/35" />
              </motion.button>
            ))}
          </div>
        </Section>
      )}

      {songs.length === 0 ? (
        <div className="glass">
          <EmptyState
            icon={Compass}
            title="Nothing to explore yet"
            description="Import some music to your library, or paste a link from Spotify, YouTube Music, SoundCloud or another platform."
            action={{ label: 'Import music', onClick: () => navigate('local') }}
            secondaryAction={{ label: 'Import from link', onClick: () => navigate('import') }}
          />
        </div>
      ) : (
        <>
          {artists.length > 0 && (
            <Section title="Your top artists" subtitle="Most represented in your library" actionLabel="All artists" onAction={() => navigate('library')}>
              <CardRow>
                {artists.map((a) => (
                  <ArtistCard key={a.name} artist={a} />
                ))}
              </CardRow>
            </Section>
          )}
          {albums.length > 0 && (
            <Section title="Albums in your library" actionLabel="All albums" onAction={() => navigate('library')}>
              <CardRow>
                {albums.map((a) => (
                  <AlbumCard key={a.key} album={a} />
                ))}
              </CardRow>
            </Section>
          )}
          {added.length > 0 && (
            <Section title="Fresh arrivals" subtitle="The newest tracks in your collection">
              <CardRow>
                {added.map((song, i) => (
                  <SongCard key={song.id} song={song} queue={added} index={i} />
                ))}
              </CardRow>
            </Section>
          )}
        </>
      )}
    </div>
  )
}
