import { useMemo } from 'react'
import { motion } from 'framer-motion'
import { Clock, Disc3, FolderPlus, Heart, ListMusic, Play, Plus, Shuffle, Sparkles, Upload, Users } from 'lucide-react'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { AlbumCard, ArtistCard, PlaylistCard, SongCard } from '../components/Cards'
import { EmptyState } from '../components/EmptyState'
import { Visualizer } from '../components/Visualizer'
import { CardRow, Section } from '../components/Page'
import { groupAlbums, groupArtists, recentlyAdded, recentlyPlayed } from '../lib/selectors'
import { formatLongDuration, greeting, pluralize } from '../lib/utils'

export function HomePage(): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const playlists = useLibrary((s) => s.playlists)
  const isPlaying = usePlayer((s) => s.isPlaying)
  const nowPlayingOpen = useUI((s) => s.nowPlayingOpen)
  const navigate = useUI((s) => s.navigate)
  const toast = useUI((s) => s.toast)

  const localSongs = useMemo(() => songs.filter((s) => s.source === 'local'), [songs])
  const recents = useMemo(() => recentlyPlayed(songs, 12), [songs])
  const added = useMemo(() => recentlyAdded(songs, 12), [songs])
  const favorites = useMemo(() => songs.filter((s) => s.favorite), [songs])
  const albums = useMemo(() => groupAlbums(songs), [songs])
  const artists = useMemo(() => groupArtists(songs), [songs])
  const totalSeconds = useMemo(() => songs.reduce((acc, s) => acc + (s.duration || 0), 0), [songs])

  const importFiles = async (): Promise<void> => {
    const res = await window.auralis.library.importFiles()
    if (res) {
      if (res.added || res.errors.length) toast(`Imported ${res.added} tracks${res.errors.length ? `, ${res.errors.length} skipped` : ''}.`, res.added ? 'success' : 'info')
      else if (res.skipped) toast('Those tracks are already in your library.', 'info')
    }
  }
  const importFolder = async (): Promise<void> => {
    const res = await window.auralis.library.importFolder()
    if (res) toast(res.added ? `Imported ${res.added} tracks from the folder.` : 'No new tracks found in that folder.', res.added ? 'success' : 'info')
  }

  return (
    <div>
      {/* Hero */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative mb-9 overflow-hidden rounded-[28px] border border-white/[0.08] bg-gradient-to-br from-white/[0.07] via-white/[0.03] to-transparent p-8 shadow-panel"
      >
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-24 -top-32 h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(var(--accent-rgb),0.45),transparent_65%)] blur-2xl" />
          <div className="absolute -bottom-40 right-1/4 h-96 w-96 rounded-full bg-[radial-gradient(circle,rgba(59,130,246,0.3),transparent_65%)] blur-2xl" />
          <div className="absolute inset-0 noise" />
        </div>
        <div className="relative flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-white/60">
              <Sparkles className="h-3 w-3 text-[color:var(--accent)]" />
              {greeting()} — your sound, your way
            </div>
            <h1 className="font-display text-[38px] font-semibold leading-[1.08] tracking-tight text-white">
              Feel every <span className="text-gradient">frequency.</span>
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-white/65">
              {songs.length > 0
                ? `${pluralize(songs.length, 'track')} across ${pluralize(albums.length, 'album')} and ${pluralize(artists.length, 'artist')}. ${formatLongDuration(totalSeconds)} of music, ready when you are.`
                : 'Your library is a blank canvas. Import your music files or folders — Auralis reads the tags and artwork for you.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {songs.length > 0 ? (
                <>
                  <button className="btn-primary !rounded-full !px-5 !py-2.5" onClick={() => usePlayer.getState().playQueue(songs, 0)}>
                    <Play className="h-4 w-4 fill-current" /> Play library
                  </button>
                  <button className="btn-ghost !rounded-full !px-5 !py-2.5" onClick={() => usePlayer.getState().playQueue(songs, 0, { shuffle: true })}>
                    <Shuffle className="h-4 w-4" /> Shuffle all
                  </button>
                </>
              ) : (
                <>
                  <button className="btn-primary !rounded-full !px-5 !py-2.5" onClick={() => void importFiles()}>
                    <Upload className="h-4 w-4" /> Import music files
                  </button>
                  <button className="btn-ghost !rounded-full !px-5 !py-2.5" onClick={() => void importFolder()}>
                    <FolderPlus className="h-4 w-4" /> Import a folder
                  </button>
                </>
              )}
              <button className="btn-ghost !rounded-full !px-5 !py-2.5" onClick={() => navigate('import')}>
                <Plus className="h-4 w-4" /> Paste a music link
              </button>
            </div>
          </div>
          <div className="hidden w-full max-w-[420px] shrink-0 lg:block">
            <div className="glass relative overflow-hidden rounded-3xl p-4">
              <div className="mb-1 flex items-center justify-between px-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-white/65">Live visualiser</p>
                <span className="flex items-center gap-1.5 text-[11px] text-white/65">
                  <span className={`h-1.5 w-1.5 rounded-full ${isPlaying && !nowPlayingOpen ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]' : 'bg-white/40'}`} />
                  {isPlaying && !nowPlayingOpen ? 'Reacting to audio' : 'Idle'}
                </span>
              </div>
              {/* Paused while the full Now Playing view is open so only one canvas draws at a time. */}
              <Visualizer style="spectrum" active={isPlaying && !nowPlayingOpen} height={124} />
            </div>
          </div>
        </div>
      </motion.section>

      {songs.length === 0 ? (
        <div className="glass">
          <EmptyState
            icon={Disc3}
            title="Your library is waiting"
            description="Import MP3, WAV, FLAC, AAC, M4A, OGG or OPUS files. You can also drop files or whole folders anywhere in this window."
            action={{ label: 'Import files', icon: Upload, onClick: () => void importFiles() }}
            secondaryAction={{ label: 'Import folder', onClick: () => void importFolder() }}
          />
        </div>
      ) : (
        <>
          {recents.length > 0 && (
            <Section title="Recently played" subtitle="Jump back into what you were listening to" actionLabel="History" onAction={() => navigate('history')}>
              <CardRow>
                {recents.map((song, i) => (
                  <SongCard key={song.id} song={song} queue={recents} index={i} />
                ))}
              </CardRow>
            </Section>
          )}

          <Section title="Recently added" subtitle="Fresh in your library" actionLabel="All songs" onAction={() => navigate('library')}>
            <CardRow>
              {added.map((song, i) => (
                <SongCard key={song.id} song={song} queue={added} index={i} />
              ))}
            </CardRow>
          </Section>

          {favorites.length > 0 && (
            <Section title="Favourite tracks" subtitle="Songs you love, one tap away" actionLabel="All favourites" onAction={() => navigate('favorites')}>
              <CardRow>
                {favorites.slice(0, 12).map((song, i) => (
                  <SongCard key={song.id} song={song} queue={favorites} index={i} />
                ))}
              </CardRow>
            </Section>
          )}

          {albums.length > 0 && (
            <Section title="Albums" subtitle={`${albums.length} in your collection`} actionLabel="Browse all" onAction={() => navigate('library')}>
              <CardRow>
                {albums.slice(0, 14).map((album) => (
                  <AlbumCard key={album.key} album={album} />
                ))}
              </CardRow>
            </Section>
          )}

          {artists.length > 0 && (
            <Section title="Artists" subtitle="The voices behind your music" actionLabel="Browse all" onAction={() => navigate('library')}>
              <CardRow>
                {artists.slice(0, 12).map((artist) => (
                  <ArtistCard key={artist.name} artist={artist} />
                ))}
              </CardRow>
            </Section>
          )}

          <Section
            title="Your playlists"
            subtitle="Hand-built collections"
            actionLabel="Manage"
            onAction={() => navigate('playlists')}
          >
            <CardRow>
              <button
                onClick={() => useUI.getState().openPlaylistForm({ mode: 'create' })}
                className="group flex w-[168px] shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] py-10 text-white/65 transition-all duration-300 hover:border-[color:var(--accent)]/60 hover:bg-[color:var(--accent-soft)] hover:text-white"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.06] transition-transform duration-300 group-hover:scale-110">
                  <Plus className="h-5 w-5" />
                </span>
                <span className="text-[13px] font-medium">New playlist</span>
              </button>
              {playlists.map((pl) => (
                <PlaylistCard key={pl.id} playlist={pl} />
              ))}
            </CardRow>
          </Section>

          {/* Quick links */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: 'Local music', sub: `${pluralize(localSongs.length, 'local track')}`, icon: Disc3, route: 'local' },
              { label: 'Favourites', sub: `${pluralize(favorites.length, 'song')}`, icon: Heart, route: 'favorites' },
              { label: 'Playlists', sub: `${pluralize(playlists.length, 'playlist')}`, icon: ListMusic, route: 'playlists' },
              { label: 'Listening history', sub: 'Stats and timeline', icon: Clock, route: 'history' }
            ].map((item) => (
              <motion.button
                key={item.route}
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => navigate(item.route)}
                className="glass group flex items-center gap-3.5 p-4 text-left transition-colors hover:border-white/15"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl accent-gradient shadow-glow-sm">
                  <item.icon className="h-5 w-5 text-white" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-white">{item.label}</span>
                  <span className="block truncate text-xs text-white/65">{item.sub}</span>
                </span>
              </motion.button>
            ))}
          </div>
          {artists.length > 0 && (
            <p className="mt-6 flex items-center gap-2 text-xs text-white/60">
              <Users className="h-3.5 w-3.5" /> Auralis reads tags and embedded artwork from your files. Nothing is uploaded automatically.
            </p>
          )}
        </>
      )}
    </div>
  )
}
