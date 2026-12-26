import { useMemo, useState } from 'react'
import { Disc3, Library, ListMusic, Plus, Upload, User } from 'lucide-react'
import { useLibrary } from '../store/library'
import { useUI } from '../store/ui'
import { PageHeader } from '../components/Page'
import { SongsView } from './SongsView'
import { AlbumCard, ArtistCard, PlaylistCard } from '../components/Cards'
import { EmptyState } from '../components/EmptyState'
import { groupAlbums, groupArtists, recentlyAdded, recentlyPlayed, sortSongs } from '../lib/selectors'
import { LibraryTools } from '../components/LibraryTools'
import { cn, formatLongDuration, pluralize } from '../lib/utils'

type Tab = 'songs' | 'albums' | 'artists' | 'playlists' | 'added' | 'recent' | 'most'

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'songs', label: 'All Songs' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'added', label: 'Recently Added' },
  { id: 'recent', label: 'Recently Played' },
  { id: 'most', label: 'Most Played' }
]

export function LibraryPage(): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const playlists = useLibrary((s) => s.playlists)
  const navigate = useUI((s) => s.navigate)
  const [tab, setTab] = useState<Tab>('songs')
  const [source, setSource] = useState<'all' | 'local' | 'online'>('all')

  const scoped = useMemo(() => songs.filter((s) => (source === 'all' ? true : source === 'local' ? s.source === 'local' : s.source === 'platform')), [songs, source])
  const albums = useMemo(() => groupAlbums(scoped), [scoped])
  const artists = useMemo(() => groupArtists(scoped), [scoped])
  const recents = useMemo(() => recentlyPlayed(scoped, 60), [scoped])
  const added = useMemo(() => recentlyAdded(scoped, 100), [scoped])
  const mostPlayed = useMemo(() => sortSongs(scoped.filter((s) => s.playCount > 0), 'played'), [scoped])
  const totalSeconds = useMemo(() => scoped.reduce((acc, s) => acc + (s.duration || 0), 0), [scoped])

  return (
    <div>
      <PageHeader
        icon={Library}
        title="Your Library"
        subtitle={`${pluralize(songs.length, 'track')} · ${pluralize(albums.length, 'album')} · ${pluralize(artists.length, 'artist')} · ${formatLongDuration(totalSeconds)}`}
        actions={
          <>
            <LibraryTools />
            <button className="btn-ghost" onClick={() => useUI.getState().openPlaylistForm({ mode: 'create' })}>
              <Plus className="h-4 w-4" /> New playlist
            </button>
            <button
              className="btn-ghost"
              onClick={async () => {
                const res = await window.auralis.library.importFiles()
                if (res) useUI.getState().toast(res.added ? `Imported ${res.added} tracks.` : 'No new tracks were added.', res.added ? 'success' : 'info')
              }}
            >
              <Upload className="h-4 w-4" /> Import files
            </button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'relative rounded-xl px-3.5 py-1.5 text-[13px] font-medium transition-all duration-200',
                tab === t.id ? 'bg-[color:var(--accent-soft)] text-white shadow-glow-sm' : 'text-white/65 hover:text-white'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab !== 'playlists' && (
          <div className="flex gap-1 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1 text-xs">
            {(['all', 'local', 'online'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSource(s)}
                className={cn('rounded-xl px-3 py-1.5 font-medium capitalize transition', source === s ? 'bg-white/[0.09] text-white' : 'text-white/65 hover:text-white/80')}
              >
                {s === 'all' ? 'Everything' : s === 'local' ? 'Local' : 'Online'}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === 'songs' && <SongsView songs={scoped} emptyTitle="No songs in your library" emptyDescription="Import files or folders to fill your library." emptyIcon={Disc3} emptyAction={{ label: 'Import music', onClick: () => navigate('local') }} />}

      {tab === 'albums' && (
        albums.length === 0 ? (
          <div className="glass"><EmptyState icon={Disc3} title="No albums yet" description="Albums appear here automatically from your files' tags." /></div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-7 justify-items-center">
            {albums.map((album) => (
              <AlbumCard key={album.key} album={album} />
            ))}
          </div>
        )
      )}

      {tab === 'artists' && (
        artists.length === 0 ? (
          <div className="glass"><EmptyState icon={User} title="No artists yet" description="Artists are grouped from your song tags." /></div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-7 justify-items-center">
            {artists.map((artist) => (
              <ArtistCard key={artist.name} artist={artist} />
            ))}
          </div>
        )
      )}

      {tab === 'playlists' && (
        playlists.length === 0 ? (
          <div className="glass">
            <EmptyState
              icon={ListMusic}
              title="No playlists yet"
              description="Create your first playlist and shape the perfect soundtrack for any moment."
              action={{ label: 'New playlist', icon: Plus, onClick: () => useUI.getState().openPlaylistForm({ mode: 'create' }) }}
            />
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-7 justify-items-center">
            {playlists.map((pl) => (
              <PlaylistCard key={pl.id} playlist={pl} />
            ))}
          </div>
        )
      )}

      {tab === 'recent' && (
        recents.length === 0 ? (
          <div className="glass"><EmptyState icon={Disc3} title="Nothing played yet" description="Songs you listen to appear here, newest first." /></div>
        ) : (
          <SongsView songs={recents} defaultSort="played" emptyTitle="Nothing played yet" />
        )
      )}

      {tab === 'added' && (
        added.length === 0 ? (
          <div className="glass"><EmptyState icon={Disc3} title="No songs added yet" description="New imports appear here, newest first." /></div>
        ) : (
          <SongsView songs={added} defaultSort="added" emptyTitle="No songs added yet" />
        )
      )}

      {tab === 'most' && (
        mostPlayed.length === 0 ? (
          <div className="glass"><EmptyState icon={Disc3} title="No play counts yet" description="Play a song for at least half its length and it appears here, most played first." /></div>
        ) : (
          <SongsView songs={mostPlayed} defaultSort="played" emptyTitle="No play counts yet" />
        )
      )}
    </div>
  )
}
