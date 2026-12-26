import { useCallback, useEffect, useMemo, useState } from 'react'
import { Clock, Disc3, History, ListMusic, Play, Trash2, TrendingUp, User } from 'lucide-react'
import type { HistoryEntry, ListeningStats } from '@shared/types'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { PageHeader, StatCard } from '../components/Page'
import { EmptyState } from '../components/EmptyState'
import { Artwork } from '../components/Artwork'
import { coverSrc, formatDate, formatLongDuration, formatTime, pluralize, timeAgo } from '../lib/utils'

function dayKey(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function HistoryPage(): React.JSX.Element {
  const [stats, setStats] = useState<ListeningStats | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const songs = useLibrary((s) => s.songs)
  const toast = useUI((s) => s.toast)

  const load = useCallback(async () => {
    try {
      const [st, list] = await Promise.all([window.auralis.history.stats(), window.auralis.history.list(300)])
      setStats(st)
      setHistory(list)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const off = window.auralis.library.onChanged(() => void load())
    return off
  }, [load])

  const chart = useMemo(() => {
    const days: Array<{ day: string; label: string; seconds: number }> = []
    const byDay = new Map((stats?.daily || []).map((d) => [d.day, d.seconds]))
    for (let i = 13; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = dayKey(d.getTime())
      days.push({ day: key, label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), seconds: byDay.get(key) || 0 })
    }
    const max = Math.max(1, ...days.map((d) => d.seconds))
    return { days, max }
  }, [stats])

  const grouped = useMemo(() => {
    const map = new Map<string, HistoryEntry[]>()
    for (const h of history) {
      const key = dayKey(h.playedAt)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(h)
    }
    return [...map.entries()]
  }, [history])

  const playEntry = (entry: HistoryEntry, list: HistoryEntry[]): void => {
    const playable = list.map((e) => e.song).filter((s): s is NonNullable<typeof s> => !!s)
    const idx = playable.findIndex((s) => s.id === entry.songId)
    if (idx >= 0) usePlayer.getState().playQueue(playable, idx)
    else {
      const song = songs.find((s) => s.id === entry.songId)
      if (song) usePlayer.getState().playSong(song)
      else toast('That song is no longer in your library.', 'info')
    }
  }

  return (
    <div>
      <PageHeader
        icon={History}
        title="Listening History"
        subtitle="Your listening statistics, most played tracks and a full timeline of what you heard."
        actions={
          history.length > 0 ? (
            <button
              className="btn-ghost !text-rose-300 hover:!border-rose-400/30"
              onClick={() =>
                useUI.getState().openConfirm({
                  title: 'Clear listening history?',
                  message: 'This removes every play from your history and resets play counts. It cannot be undone.',
                  confirmLabel: 'Clear history',
                  danger: true,
                  onConfirm: async () => {
                    await window.auralis.history.clear()
                    await load()
                    useUI.getState().toast('Listening history cleared.', 'success')
                  }
                })
              }
            >
              <Trash2 className="h-4 w-4" /> Clear history
            </button>
          ) : undefined
        }
      />

      {loading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="glass h-24 p-4">
              <div className="skeleton h-3 w-20 rounded" />
              <div className="skeleton mt-3 h-7 w-28 rounded-lg" />
            </div>
          ))}
        </div>
      ) : !stats || stats.totalPlays === 0 ? (
        <div className="glass">
          <EmptyState icon={Clock} title="No listening history yet" description="Play a song for a few seconds and it appears here with listening statistics." action={{ label: 'Go to Home', onClick: () => useUI.getState().navigate('home') }} />
        </div>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Total listening time" value={formatLongDuration(stats.totalSeconds)} icon={Clock} />
            <StatCard label="Total plays" value={String(stats.totalPlays)} icon={TrendingUp} />
            <StatCard label="Unique songs" value={String(stats.uniqueSongs)} icon={Disc3} />
            <StatCard label="Top artist" value={stats.topArtists[0]?.artist || '—'} sub={stats.topArtists[0] ? `${pluralize(stats.topArtists[0].plays, 'play')}` : undefined} icon={User} />
          </div>

          <div className="mb-6 grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            {/* Chart */}
            <div className="glass p-5">
              <h2 className="font-display text-[17px] font-semibold text-white">Last 14 days</h2>
              <p className="mt-0.5 text-xs text-white/65">Listening time per day</p>
              <div className="mt-5 flex h-36 items-end gap-1.5">
                {chart.days.map((d) => (
                  <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.label}: ${formatLongDuration(d.seconds)}`}>
                    <div
                      className="w-full rounded-t-md bg-gradient-to-t from-[color:var(--accent)]/50 to-sky-300/80 transition-all duration-300 group-hover:brightness-125"
                      style={{ height: `${Math.max(d.seconds > 0 ? 6 : 2, (d.seconds / chart.max) * 100)}%`, opacity: d.seconds > 0 ? 1 : 0.25 }}
                    />
                    <span className="mt-1.5 truncate text-center text-[9px] text-white/60">{d.label.split(' ')[1]}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Top artists */}
            <div className="glass p-5">
              <h2 className="font-display text-[17px] font-semibold text-white">Top artists</h2>
              <div className="mt-3 space-y-1.5">
                {stats.topArtists.slice(0, 6).map((a, i) => (
                  <button key={a.artist} onClick={() => useUI.getState().navigate(`artist/${encodeURIComponent(a.artist)}`)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.045]">
                    <span className="w-4 text-center text-xs font-semibold text-white/60">{i + 1}</span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.07] text-xs font-semibold text-white/70">{a.artist.charAt(0).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-white/90">{a.artist}</span>
                      <span className="block text-[11px] text-white/65">{pluralize(a.plays, 'play')} · {formatLongDuration(a.seconds)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Most played */}
          <div className="mb-6 grid gap-4 xl:grid-cols-2">
            <div className="glass p-5">
              <h2 className="mb-3 flex items-center gap-2 font-display text-[17px] font-semibold text-white">
                <TrendingUp className="h-4 w-4 text-[color:var(--accent)]" /> Most played songs
              </h2>
              <div className="space-y-1">
                {stats.topSongs.map((item, i) => (
                  <div key={item.song.id} className="group flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-white/[0.045]">
                    <span className="w-5 text-center text-xs font-semibold tabular-nums text-white/60">{i + 1}</span>
                    <Artwork src={coverSrc(item.song)} seed={item.song.album || item.song.title} className="h-10 w-10 rounded-lg" iconClassName="h-4 w-4" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-white/90">{item.song.title}</p>
                      <p className="truncate text-[11px] text-white/65">{item.song.artist}</p>
                    </div>
                    <span className="text-[11px] tabular-nums text-white/65">{pluralize(item.plays, 'play')}</span>
                    <button className="icon-btn h-8 w-8 opacity-0 group-hover:opacity-100" onClick={() => usePlayer.getState().playSong(item.song)} title="Play" aria-label="Play">
                      <Play className="h-4 w-4 fill-current" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="glass p-5">
              <h2 className="mb-3 flex items-center gap-2 font-display text-[17px] font-semibold text-white">
                <ListMusic className="h-4 w-4 text-[color:var(--accent)]" /> Favourite tracks
              </h2>
              {songs.filter((s) => s.favorite).length === 0 ? (
                <p className="py-8 text-center text-sm text-white/65">No favourites yet.</p>
              ) : (
                <div className="space-y-1">
                  {songs
                    .filter((s) => s.favorite)
                    .slice(0, 6)
                    .map((song) => (
                      <button key={song.id} onClick={() => usePlayer.getState().playSong(song)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.045]">
                        <Artwork src={coverSrc(song)} seed={song.album || song.title} className="h-10 w-10 rounded-lg" iconClassName="h-4 w-4" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-white/90">{song.title}</span>
                          <span className="block truncate text-[11px] text-white/65">{song.artist}</span>
                        </span>
                        <span className="text-[11px] tabular-nums text-white/60">{formatTime(song.duration)}</span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>

          {/* Timeline */}
          <div className="glass p-5">
            <h2 className="mb-3 font-display text-[17px] font-semibold text-white">Listening timeline</h2>
            <div className="max-h-[460px] space-y-5 overflow-y-auto pr-1">
              {grouped.map(([day, entries]) => (
                <div key={day}>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">
                    {day === dayKey(Date.now()) ? 'Today' : formatDate(entries[0].playedAt)} · {pluralize(entries.length, 'play')}
                  </p>
                  <div className="space-y-0.5">
                    {entries.map((entry) => (
                      <button key={entry.id} onClick={() => playEntry(entry, entries)} className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-white/[0.045]">
                        <Artwork src={coverSrc(entry.song)} seed={entry.song?.album || entry.song?.title || 'x'} className="h-9 w-9 rounded-lg" iconClassName="h-3.5 w-3.5" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-white/85">{entry.song?.title || 'Removed song'}</span>
                          <span className="block truncate text-[11px] text-white/65">{entry.song?.artist || '—'}</span>
                        </span>
                        <span className="hidden text-[11px] tabular-nums text-white/60 sm:block">{formatTime(entry.durationPlayed)} played</span>
                        <span className="w-20 text-right text-[11px] text-white/60">{timeAgo(entry.playedAt)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
