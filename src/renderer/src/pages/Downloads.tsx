import { useState } from 'react'
import { AlertCircle, CheckCircle2, Download, ExternalLink, FolderOpen, Loader2, Pause, Play, RotateCcw, Trash2, X } from 'lucide-react'
import type { DownloadItem } from '@shared/types'
import { useDownloads } from '../store/features'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { PageHeader, InfoNote } from '../components/Page'
import { EmptyState } from '../components/EmptyState'
import { cn, formatBytes, formatDateTime, platformLabel } from '../lib/utils'

function StatusChip({ status }: { status: DownloadItem['status'] }): React.JSX.Element {
  const map: Record<DownloadItem['status'], { label: string; cls: string }> = {
    queued: { label: 'Queued', cls: 'border-white/10 bg-white/[0.05] text-white/55' },
    downloading: { label: 'Downloading', cls: 'border-sky-400/25 bg-sky-400/10 text-sky-200' },
    paused: { label: 'Paused', cls: 'border-amber-400/25 bg-amber-400/10 text-amber-200' },
    completed: { label: 'Completed', cls: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200' },
    cancelled: { label: 'Cancelled', cls: 'border-white/10 bg-white/[0.04] text-white/65' },
    error: { label: 'Failed', cls: 'border-rose-400/25 bg-rose-400/10 text-rose-200' }
  }
  const s = map[status]
  return <span className={cn('shrink-0 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold', s.cls)}>{s.label}</span>
}

export function DownloadsPage(): React.JSX.Element {
  const items = useDownloads((s) => s.items)
  const settings = useSettings((s) => s.settings)
  const toast = useUI((s) => s.toast)
  const [url, setUrl] = useState('')
  const [starting, setStarting] = useState(false)

  const start = async (): Promise<void> => {
    const value = url.trim()
    if (!value) return
    setStarting(true)
    try {
      const res = await window.auralis.downloads.start({ url: value })
      if (res.ok) {
        setUrl('')
        toast('Download queued. It is added to your library when complete.', 'success')
      } else {
        toast(res.error || 'The download could not start.', 'error')
      }
    } finally {
      setStarting(false)
    }
  }

  const changeDir = async (): Promise<void> => {
    const dir = await window.auralis.downloads.chooseDir()
    if (dir) {
      await useSettings.getState().load()
      toast(`Downloads now save to ${dir}`, 'success')
    }
  }

  const active = items.filter((d) => d.status === 'downloading' || d.status === 'queued' || d.status === 'paused')
  const history = items.filter((d) => d.status === 'completed' || d.status === 'cancelled' || d.status === 'error')

  const actions = (d: DownloadItem): React.JSX.Element => (
    <div className="flex shrink-0 items-center gap-1">
      {d.status === 'downloading' && (
        <button className="icon-btn h-8 w-8" onClick={() => void window.auralis.downloads.pause(d.id)} title="Pause download" aria-label="Pause download">
          <Pause className="h-4 w-4" />
        </button>
      )}
      {(d.status === 'paused' || d.status === 'error') && (
        <button className="icon-btn h-8 w-8" onClick={() => void window.auralis.downloads.resume(d.id)} title={d.status === 'error' ? 'Retry download' : 'Resume download'} aria-label={d.status === 'error' ? 'Retry download' : 'Resume download'}>
          {d.status === 'error' ? <RotateCcw className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
      )}
      {(d.status === 'downloading' || d.status === 'paused' || d.status === 'queued') && (
        <button className="icon-btn h-8 w-8 hover:!text-rose-300" onClick={() => void window.auralis.downloads.cancel(d.id)} title="Cancel download" aria-label="Cancel download">
          <X className="h-4 w-4" />
        </button>
      )}
      {d.status === 'completed' && (
        <>
          <button className="btn-ghost !px-2.5 !py-1.5 !text-[11px]" onClick={() => void window.auralis.app.openPath(d.destination)} title="Open the downloaded file">
            <ExternalLink className="h-3.5 w-3.5" /> Open
          </button>
          <button className="icon-btn h-8 w-8" onClick={() => window.auralis.app.showItemInFolder(d.destination)} title="Show in folder" aria-label="Show in folder">
            <FolderOpen className="h-4 w-4" />
          </button>
          {d.songId && (
            <button
              className="icon-btn h-8 w-8"
              title="Play from library" aria-label="Play from library"
              onClick={() => {
                const song = useLibrary.getState().songs.find((s) => s.id === d.songId)
                if (song) usePlayer.getState().playSong(song)
                else toast('The track is not in your library yet. Refresh in a moment.', 'info')
              }}
            >
              <Play className="h-4 w-4" />
            </button>
          )}
        </>
      )}
      {d.status !== 'downloading' && (
        <button className="icon-btn h-8 w-8 hover:!text-rose-300" onClick={() => void window.auralis.downloads.remove(d.id)} title="Remove from list" aria-label="Remove from list">
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  )

  const renderRow = (d: DownloadItem): React.JSX.Element => {
    const pct = d.totalBytes > 0 ? Math.min(100, (d.receivedBytes / d.totalBytes) * 100) : d.status === 'completed' ? 100 : 0
    return (
      <div key={d.id} className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3.5">
        <div className="flex items-center gap-3.5">
          <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10', d.status === 'completed' ? 'bg-emerald-400/10 text-emerald-300' : d.status === 'error' ? 'bg-rose-400/10 text-rose-300' : 'bg-[color:var(--accent-soft)] text-[color:var(--accent)]')}>
            {d.status === 'downloading' ? <Loader2 className="h-5 w-5 animate-spin" /> : d.status === 'completed' ? <CheckCircle2 className="h-5 w-5" /> : d.status === 'error' ? <AlertCircle className="h-5 w-5" /> : <Download className="h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[13.5px] font-semibold text-white/90" title={d.filename}>
                {d.title || d.filename}
              </p>
              <StatusChip status={d.status} />
              <span className="chip !py-0.5 !text-[10px]">{platformLabel(d.platform)}</span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-white/60" title={d.url}>
              {d.filename} · {formatBytes(d.receivedBytes)}{d.totalBytes > 0 ? ` / ${formatBytes(d.totalBytes)}` : ''} · {formatDateTime(d.createdAt)}
            </p>
            {(d.status === 'downloading' || d.status === 'paused' || d.status === 'queued') && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                <div className="h-full rounded-full accent-gradient transition-[width] duration-200" style={{ width: `${Math.max(2, pct)}%` }} />
              </div>
            )}
            {d.error && <p className="mt-1.5 text-[11px] text-rose-300/85">{d.error}</p>}
          </div>
          {actions(d)}
        </div>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        icon={Download}
        title="Downloads"
        subtitle="Download audio files you are allowed to save. Direct links and openly downloadable audio only."
        actions={
          <>
            <button className="btn-ghost" onClick={() => void changeDir()}>
              <FolderOpen className="h-4 w-4" /> Change folder
            </button>
            <button className="btn-ghost" onClick={() => void window.auralis.app.openPath(settings?.downloadDir || '')}>
              <ExternalLink className="h-4 w-4" /> Open folder
            </button>
          </>
        }
      />

      {/* Destination */}
      <div className="glass mb-4 flex flex-wrap items-center gap-3 px-5 py-3.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-white/65">Save to</span>
        <span className="selectable min-w-0 flex-1 truncate font-mono text-xs text-white/70" title={settings?.downloadDir}>
          {settings?.downloadDir || '—'}
        </span>
        <span className="chip">Completed files import to your library automatically</span>
      </div>

      {/* Add URL */}
      <div className="glass mb-4 p-5">
        <div className="flex flex-wrap gap-2.5">
          <div className="relative min-w-[240px] flex-1">
            <Download className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
            <input
              className="input !rounded-2xl !py-3.5 !pl-11"
              aria-label="Direct audio file URL"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void start()}
              placeholder="https://example.com/track.mp3 — direct link to an audio file"
              spellCheck={false}
            />
          </div>
          <button className="btn-primary !rounded-2xl !px-6" onClick={() => void start()} disabled={!url.trim() || starting}>
            {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download
          </button>
        </div>
        <div className="mt-3">
          <InfoNote tone="warn">
            <strong className="font-semibold text-white/80">What you can and cannot download:</strong> direct audio-file links (MP3, WAV, FLAC, M4A, AAC, OGG, OPUS) and sources that officially allow downloads work here. Spotify, YouTube Music, SoundCloud, Apple Music and Audiomack links are rejected — those services protect their streams. Auralis only imports their metadata as links, and offline listening happens inside those platforms’ own apps.
          </InfoNote>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="glass">
          <EmptyState icon={Download} title="No downloads yet" description="Paste a direct audio link above, or use “Download file” on a direct audio link in Import Music." />
        </div>
      ) : (
        <div className="space-y-6">
          {active.length > 0 && (
            <section>
              <h2 className="mb-3 font-display text-[17px] font-semibold text-white">In progress <span className="ml-1 text-xs font-normal text-white/60">{active.length}</span></h2>
              <div className="space-y-2">{active.map(renderRow)}</div>
            </section>
          )}
          {history.length > 0 && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-[17px] font-semibold text-white">History <span className="ml-1 text-xs font-normal text-white/60">{history.length}</span></h2>
                <button className="btn-ghost !px-3 !py-1.5 !text-xs" onClick={() => void window.auralis.downloads.clearCompleted()}>
                  Clear completed
                </button>
              </div>
              <div className="space-y-2">{history.map(renderRow)}</div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
