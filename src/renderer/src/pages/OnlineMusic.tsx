import { useMemo, useState } from 'react'
import { ExternalLink, Globe2, Link2, Plug } from 'lucide-react'
import { useLibrary } from '../store/library'
import { useUI } from '../store/ui'
import { usePlatforms } from '../store/features'
import { PageHeader, InfoNote } from '../components/Page'
import { PlaylistCard } from '../components/Cards'
import { EmptyState } from '../components/EmptyState'
import { Artwork } from '../components/Artwork'
import { coverSrc, formatTime, platformColor, platformLabel, pluralize } from '../lib/utils'

export function OnlineMusicPage(): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const playlists = useLibrary((s) => s.playlists)
  const platforms = usePlatforms((s) => s.platforms)
  const navigate = useUI((s) => s.navigate)
  const [source, setSource] = useState<string>('all')

  const onlineSongs = useMemo(() => songs.filter((s) => s.source === 'platform'), [songs])
  const onlinePlaylists = useMemo(() => playlists.filter((p) => p.source === 'platform'), [playlists])
  const sources = useMemo(() => [...new Set(onlineSongs.map((s) => s.platform).filter(Boolean))] as string[], [onlineSongs])
  const filteredSongs = useMemo(() => (source === 'all' ? onlineSongs : onlineSongs.filter((s) => s.platform === source)), [onlineSongs, source])
  const connected = platforms.filter((p) => p.connected)

  return (
    <div>
      <PageHeader
        icon={Globe2}
        title="Online Music"
        subtitle="Music you imported from connected platforms. Tracks stay linked to their origin and play on the original platform."
        actions={
          <>
            <button className="btn-ghost" onClick={() => navigate('platforms')}>
              <Plug className="h-4 w-4" /> Connected platforms
            </button>
            <button className="btn-primary" onClick={() => navigate('import')}>
              <Link2 className="h-4 w-4" /> Import from link
            </button>
          </>
        }
      />

      <div className="mb-5">
        <InfoNote>
          {connected.length > 0
            ? `Connected: ${connected.map((p) => p.name).join(', ')}. Online tracks are metadata and links — Auralis opens them in the platform for authorised playback and never downloads protected streams.`
            : 'No platform is connected yet. You can still paste public links to import track information. Connect accounts in Settings → Connected Platforms for playlists and search.'}
        </InfoNote>
      </div>

      {onlineSongs.length === 0 && onlinePlaylists.length === 0 ? (
        <div className="glass">
          <EmptyState
            icon={Globe2}
            title="No online music yet"
            description="Paste a Spotify, YouTube Music, SoundCloud, Apple Music or Audiomack link in Import Music to bring its information into Auralis."
            action={{ label: 'Import from link', icon: Link2, onClick: () => navigate('import') }}
            secondaryAction={{ label: 'Connect a platform', onClick: () => navigate('platforms') }}
          />
        </div>
      ) : (
        <>
          {onlinePlaylists.length > 0 && (
            <section className="mb-8">
              <h2 className="mb-3.5 font-display text-[19px] font-semibold text-white">Imported playlists & albums</h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-7 justify-items-center">
                {onlinePlaylists.map((pl) => (
                  <PlaylistCard key={pl.id} playlist={pl} />
                ))}
              </div>
            </section>
          )}

          {onlineSongs.length > 0 && (
            <section>
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-[19px] font-semibold text-white">Imported tracks <span className="ml-1 text-sm font-normal text-white/35">{pluralize(onlineSongs.length, 'song')}</span></h2>
                <div className="flex gap-1 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1 text-xs">
                  {['all', ...sources].map((s) => (
                    <button
                      key={s}
                      onClick={() => setSource(s)}
                      className={`rounded-xl px-3 py-1.5 font-medium transition ${source === s ? 'bg-white/[0.09] text-white' : 'text-white/40 hover:text-white/80'}`}
                    >
                      {s === 'all' ? 'All platforms' : platformLabel(s)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="glass overflow-hidden p-2">
                {filteredSongs.map((song) => (
                  <div key={song.id} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-white/[0.045]">
                    <Artwork src={coverSrc(song)} seed={song.album || song.title} className="h-11 w-11 rounded-lg" iconClassName="h-4 w-4" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-white/90">{song.title}</p>
                      <p className="truncate text-xs text-white/45">
                        {song.artist}
                        {song.album ? ` · ${song.album}` : ''}
                      </p>
                    </div>
                    <span className="chip shrink-0 !border-transparent !text-[10px]" style={{ color: platformColor(song.platform), backgroundColor: `${platformColor(song.platform)}1a` }}>
                      {platformLabel(song.platform)}
                    </span>
                    <span className="w-10 text-right text-xs tabular-nums text-white/35">{formatTime(song.duration)}</span>
                    <button
                      className="btn-ghost !px-3 !py-1.5 !text-xs"
                      onClick={() => song.externalUrl && void window.auralis.app.openExternal(song.externalUrl)}
                      title={`Open on ${platformLabel(song.platform)}`}
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open
                    </button>
                  </div>
                ))}
              </div>
              <p className="mt-3 px-1 text-[11px] text-white/30">Stream-only tracks: pressing play opens the original platform in your browser. To listen offline, use that platform’s official offline feature.</p>
            </section>
          )}
        </>
      )}
    </div>
  )
}
