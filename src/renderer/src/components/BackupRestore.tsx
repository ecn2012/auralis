import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  CheckCircle2,
  FolderOpen,
  HardDriveDownload,
  Heart,
  ListMusic,
  Loader2,
  Music2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload
} from 'lucide-react'
import {
  BACKUP_CATEGORY_LABELS,
  emptyRestoreCounts,
  type BackupSummary,
  type RestoreCounts,
  type RestoreMode,
  type RestorePreview,
  type RestoreProgress,
  type RestoreResult
} from '@shared/backup'
import { useSettings } from '../store/settings'
import { useAppInfo } from '../store/features'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { engine } from '../lib/audio'
import { Modal } from './Modal'
import { cn, formatBytes, formatDateTime } from '../lib/utils'

function SectionCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="glass mb-4 p-5">
      <h2 className="font-display text-[17px] font-semibold text-white">{title}</h2>
      {description && <p className="mt-1 text-xs leading-relaxed text-white/65">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Toggle({ checked, onChange, title, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: string; description?: string; disabled?: boolean }): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5">
      <div className="min-w-0">
        <p className="text-[13.5px] font-medium text-white/90">{title}</p>
        {description && <p className="mt-0.5 text-xs leading-relaxed text-white/65">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50', checked ? 'accent-gradient shadow-glow-sm' : 'bg-white/10')}
      >
        <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-200', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
    </div>
  )
}

function summaryLine(summary: BackupSummary): string {
  const m = summary.manifest
  if (!m) return ''
  const c = m.counts
  const parts = [
    `${c.songs} track${c.songs === 1 ? '' : 's'}`,
    `${c.playlists} playlist${c.playlists === 1 ? '' : 's'}`,
    `${c.playlistFolders} folder${c.playlistFolders === 1 ? '' : 's'}`,
    `${c.history} history entr${c.history === 1 ? 'y' : 'ies'}`
  ]
  return parts.join(' · ')
}

const COUNT_ROWS: Array<{ key: keyof RestoreCounts; label: string }> = [
  { key: 'songsAdded', label: 'Tracks added' },
  { key: 'songsUpdated', label: 'Tracks updated' },
  { key: 'favouritesAdded', label: 'Favourites added' },
  { key: 'favouritesRemoved', label: 'Favourites removed' },
  { key: 'lyricsAdded', label: 'Lyrics added' },
  { key: 'metadataUpdated', label: 'Track details updated' },
  { key: 'playlistsAdded', label: 'Playlists added' },
  { key: 'playlistsUpdated', label: 'Playlists updated' },
  { key: 'playlistsRemoved', label: 'Playlists removed' },
  { key: 'playlistTracksAdded', label: 'Playlist tracks added' },
  { key: 'foldersAdded', label: 'Playlist folders added' },
  { key: 'foldersRemoved', label: 'Playlist folders removed' },
  { key: 'historyAdded', label: 'History entries added' },
  { key: 'historyReplaced', label: 'History entries replaced' },
  { key: 'coversRestored', label: 'Artwork files restored' },
  { key: 'musicFilesRestored', label: 'Music files restored' },
  { key: 'skipped', label: 'Items skipped' }
]

function CountRows({ counts, forResult = false }: { counts: RestoreCounts; forResult?: boolean }): React.JSX.Element {
  const rows = COUNT_ROWS.filter((row) => Number(counts[row.key]) > 0)
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {rows.map((row) => (
        <div key={row.key} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2">
          <span className="text-xs text-white/55">{row.label}</span>
          <span className="text-xs font-semibold text-white/90">{String(counts[row.key])}</span>
        </div>
      ))}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2">
        <span className="text-xs text-white/55">Track details</span>
        <span className="text-xs font-semibold text-white/90">{counts.songsUnchanged > 0 && !counts.songsAdded && !counts.songsUpdated ? 'Already up to date' : counts.songsUnchanged > 0 ? `${counts.songsUnchanged} unchanged` : '—'}</span>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2">
        <span className="text-xs text-white/55">Settings and preferences</span>
        <span className="text-xs font-semibold text-white/90">{counts.settingsReplaced ? (forResult ? 'Replaced' : 'Will be replaced') : 'Kept'}</span>
      </div>
      {counts.missingFiles > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3.5 py-2 sm:col-span-2">
          <span className="text-xs text-amber-100/85">Tracks without a file on this PC</span>
          <span className="text-xs font-semibold text-amber-100">{counts.missingFiles} kept as missing</span>
        </div>
      )}
    </div>
  )
}

async function refreshAfterRestore(): Promise<void> {
  await useSettings.getState().load()
  await Promise.all([useLibrary.getState().refresh(), useAppInfo.getState().load()])
  const fresh = useSettings.getState().settings
  if (fresh) {
    usePlayer.setState({ volume: fresh.volume, muted: !!fresh.muted })
    engine.setVolume(fresh.volume, !!fresh.muted)
    const ok = await usePlayer.getState().setOutputDevice(fresh.audioOutput || 'default')
    if (!ok) usePlayer.setState({ outputDevice: 'default' })
  }
  const ids = new Set(useLibrary.getState().songs.map((s) => s.id))
  const st = usePlayer.getState()
  const currentId = st.current?.id ?? null
  if (currentId !== null && !ids.has(currentId)) {
    st.pause()
    usePlayer.setState({ current: null, queue: [], baseQueue: [], index: 0, isPlaying: false, loading: false, currentTime: 0, duration: 0 })
  } else {
    const queue = st.queue.filter((s) => ids.has(s.id))
    const baseQueue = st.baseQueue.filter((s) => ids.has(s.id))
    if (queue.length !== st.queue.length) {
      const index = Math.max(0, queue.findIndex((s) => s.id === currentId))
      usePlayer.setState({ queue, baseQueue: baseQueue.length ? baseQueue : queue, index })
    }
    if (st.current) {
      const updated = useLibrary.getState().songs.find((s) => s.id === st.current?.id)
      if (updated) usePlayer.getState().syncSong(updated)
    }
  }
}

function StatusBadge({ ok, children }: { ok: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold', ok ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200' : 'border-rose-400/25 bg-rose-400/10 text-rose-200')}>
      {ok ? <ShieldCheck className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
      {children}
    </span>
  )
}

export function BackupRestoreSection(): React.JSX.Element {
  const settings = useSettings((st) => st.settings)!
  const updateSettings = useSettings((st) => st.update)
  const toast = useUI((st) => st.toast)

  const [backups, setBackups] = useState<BackupSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [restoreTarget, setRestoreTarget] = useState<{ path: string; summary: BackupSummary | null } | null>(null)
  const [mode, setMode] = useState<RestoreMode>('merge')
  const [preview, setPreview] = useState<RestorePreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [stage, setStage] = useState<'preview' | 'progress' | 'result'>('preview')
  const [progress, setProgress] = useState<RestoreProgress | null>(null)
  const [result, setResult] = useState<RestoreResult | null>(null)

  const loadBackups = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const list = await window.auralis.backup.list()
      setBackups(list || [])
    } catch (err) {
      console.error('[backup] could not list backups', err)
      toast('Could not read the backup folder.', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void loadBackups()
  }, [loadBackups, settings.backupDir])

  useEffect(() => {
    const off = window.auralis.backup.onProgress((p) => setProgress(p))
    return off
  }, [])

  useEffect(() => {
    if (!restoreTarget || stage !== 'preview') return
    let cancelled = false
    setPreviewLoading(true)
    setPreview(null)
    window.auralis.backup
      .preview(restoreTarget.path, mode)
      .then((res) => {
        if (cancelled) return
        setPreview(res)
        setPreviewLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setPreview({ ok: false, error: (err as Error).message || 'Could not check this backup.', mode, manifest: null, counts: emptyRestoreCounts(), warnings: [] })
        setPreviewLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [restoreTarget, mode, stage])

  const chooseFolder = async (): Promise<void> => {
    try {
      const dir = await window.auralis.backup.chooseFolder()
      if (!dir) return
      await useSettings.getState().load()
      toast('Backup folder updated.', 'success')
      await loadBackups()
    } catch (err) {
      toast((err as Error).message || 'Could not change the backup folder.', 'error')
    }
  }

  const createBackup = async (): Promise<void> => {
    setCreating(true)
    try {
      const res = await window.auralis.backup.create({ includeMusic: !!settings.backupIncludeMusic })
      if (!res.ok) {
        toast(res.error || 'Could not create the backup.', 'error')
        return
      }
      await loadBackups()
      const m = res.summary?.manifest
      const summary = m ? ` (${m.counts.songs} tracks, ${m.counts.playlists} playlists)` : ''
      toast(`Backup created${summary}.`, 'success')
      if (res.warnings.length) toast(res.warnings[0], 'info')
    } catch (err) {
      toast((err as Error).message || 'Could not create the backup.', 'error')
    } finally {
      setCreating(false)
    }
  }

  const openRestore = (path: string, summary: BackupSummary | null): void => {
    setRestoreTarget({ path, summary })
    setMode('merge')
    setPreview(null)
    setResult(null)
    setProgress(null)
    setStage('preview')
  }

  const chooseRestoreFile = async (): Promise<void> => {
    try {
      const file = await window.auralis.backup.chooseFile()
      if (!file) return
      openRestore(file, null)
    } catch (err) {
      toast((err as Error).message || 'Could not open the backup file.', 'error')
    }
  }

  const closeRestore = (): void => {
    if (stage === 'progress') return
    setRestoreTarget(null)
    setResult(null)
    setProgress(null)
  }

  const startRestore = async (): Promise<void> => {
    if (!restoreTarget || !preview?.ok) return
    setStage('progress')
    setResult(null)
    setProgress({ step: 'validate', label: 'Starting restore…', percent: 4 })
    try {
      const res = await window.auralis.backup.restore(restoreTarget.path, mode)
      setResult(res)
      setStage('result')
      if (res.ok) {
        await refreshAfterRestore()
        await loadBackups()
        toast(res.mode === 'merge' ? 'Backup merged into your library.' : 'Library replaced from the backup.', 'success')
      }
    } catch (err) {
      setResult({
        ok: false,
        error: (err as Error).message || 'The restore could not be completed.',
        mode,
        recoveryPath: null,
        rolledBack: false,
        counts: emptyRestoreCounts(),
        warnings: []
      })
      setStage('result')
    }
  }

  const deleteBackup = (summary: BackupSummary): void => {
    useUI.getState().openConfirm({
      title: 'Delete this backup?',
      message: `“${summary.fileName}” will be removed from disk${summary.includesMusicFiles ? ', together with its copied music folder' : ''}. This cannot be undone. Your current library is not changed.`,
      confirmLabel: 'Delete backup',
      danger: true,
      onConfirm: async () => {
        const res = await window.auralis.backup.remove(summary.path)
        if (res.ok) {
          toast('Backup deleted.', 'success')
          await loadBackups()
        } else {
          toast(res.error || 'Could not delete the backup.', 'error')
        }
      }
    })
  }

  const listHasMusic = backups.some((b) => b.includesMusicFiles)

  return (
    <>
      <SectionCard title="Create a backup" description="Save your settings, playlists, favourites, listening history, lyrics and track details in one file. Backups stay on your PC.">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-medium text-white/90">Backup folder</p>
              <p className="selectable mt-0.5 truncate font-mono text-[11px] text-white/65" title={settings.backupDir}>{settings.backupDir || 'No folder chosen'}</p>
            </div>
            <button type="button" className="btn-ghost !py-1.5 !text-xs" onClick={() => void chooseFolder()}>
              <FolderOpen className="h-3.5 w-3.5" /> Choose folder
            </button>
            <button type="button" className="btn-ghost !py-1.5 !text-xs" onClick={() => settings.backupDir && void window.auralis.app.openPath(settings.backupDir)}>
              Open
            </button>
          </div>
          <Toggle
            checked={!!settings.backupIncludeMusic}
            onChange={(v) => void updateSettings({ backupIncludeMusic: v })}
            disabled={creating}
            title="Include music files"
            description="Also copy the audio files of your local tracks into a folder next to the backup. Off by default: normal backups never duplicate music files."
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary !py-2 !text-xs" onClick={() => void createBackup()} disabled={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <HardDriveDownload className="h-4 w-4" />}
              {creating ? 'Creating backup…' : 'Create backup'}
            </button>
            <p className="text-[11px] leading-relaxed text-white/60">
              Each backup checks its own contents and stores a SHA-256 integrity hash. Files are named with the date and time.
            </p>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Backups" description="Every backup in your backup folder. Each file is checked when this list loads.">
        <div className="space-y-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-white/65">
              {loading ? 'Checking backups…' : `${backups.length} backup${backups.length === 1 ? '' : 's'} in this folder`}
              {!loading && listHasMusic ? ' · some include music files' : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost !py-1.5 !text-xs" onClick={() => void loadBackups()} disabled={loading}>
                <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} /> Refresh
              </button>
              <button type="button" className="btn-ghost !py-1.5 !text-xs" onClick={() => void chooseRestoreFile()}>
                <Upload className="h-3.5 w-3.5" /> Restore from file…
              </button>
            </div>
          </div>

          {!loading && backups.length === 0 && (
            <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center">
              <Archive className="mx-auto h-8 w-8 text-white/55" />
              <p className="mt-2 text-xs text-white/65">No backups yet. Click “Create backup” to protect your data.</p>
            </div>
          )}

          {backups.map((b) => (
            <div key={b.path} className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-4 transition-colors hover:border-white/10">
              <div className="flex flex-wrap items-start gap-3">
                <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border', b.valid ? 'border-[color:var(--accent)]/25 bg-[color:var(--accent-soft)] text-[color:var(--accent)]' : 'border-rose-400/20 bg-rose-400/10 text-rose-300')}>
                  {b.valid ? <ArchiveRestore className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="selectable truncate text-[13px] font-semibold text-white/90" title={b.fileName}>{b.fileName}</p>
                  <p className="mt-0.5 text-[11px] text-white/65">
                    {b.createdAt ? `Created ${formatDateTime(b.createdAt)}` : 'Creation date unknown'} · {formatBytes(b.sizeBytes)}
                    {b.appVersion ? ` · Auralis ${b.appVersion}` : ''}
                    {b.manifest ? ` · Format v${b.manifest.formatVersion}` : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <StatusBadge ok={b.valid}>{b.valid ? 'Valid backup' : 'Invalid backup'}</StatusBadge>
                    {b.includesMusicFiles && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 text-[10.5px] font-semibold text-sky-200">
                        <Music2 className="h-3 w-3" /> Music files included{b.musicFilesMissing > 0 ? ` (${b.musicFilesAvailable}/${b.musicFilesAvailable + b.musicFilesMissing} found)` : ''}
                      </span>
                    )}
                    {b.valid && b.manifest && <span className="text-[11px] text-white/65">{summaryLine(b)}</span>}
                  </div>
                  {!b.valid && b.error && <p className="mt-2 rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-3 py-2 text-[11px] leading-relaxed text-rose-200/90">{b.error}</p>}
                  {b.warnings.map((w) => (
                    <p key={w} className="mt-1.5 text-[11px] leading-relaxed text-amber-200/80">{w}</p>
                  ))}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button type="button" className="btn-primary !px-3 !py-1.5 !text-xs" disabled={!b.valid} onClick={() => openRestore(b.path, b)} title={b.valid ? 'Preview and restore this backup' : b.error || 'This backup is not valid'} aria-label={b.valid ? 'Preview and restore this backup' : b.error || 'This backup is not valid'}>
                    <ArchiveRestore className="h-3.5 w-3.5" /> Restore
                  </button>
                  <button type="button" className="icon-btn h-8 w-8 hover:!text-rose-300" onClick={() => deleteBackup(b)} title="Delete backup" aria-label={`Delete backup ${b.fileName}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Merge or Replace?" description="Both modes create a recovery backup of your current data first. Nothing is changed if that backup cannot be made and verified.">
        <div className="grid gap-2.5 md:grid-cols-2">
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-4">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-200"><ListMusic className="h-4 w-4" /> Merge</p>
            <p className="mt-1.5 text-xs leading-relaxed text-white/65">
              Combines the backup with your current data. Missing tracks, playlists, favourites, history and lyrics are added. Existing items stay, playlists are combined without duplicates, and newer track details win. Your current settings are kept.
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-4">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-amber-200"><RefreshCw className="h-4 w-4" /> Replace</p>
            <p className="mt-1.5 text-xs leading-relaxed text-white/65">
              Replaces your settings, playlists, playlist folders, favourites, listening history, lyrics and track details with the backup. Library tracks that are not in the backup stay in your library. You can undo a replace by restoring the recovery backup made just before it.
            </p>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-white/60">
          Missing files: Auralis does not assume music files are at their old paths. Library entries are kept and marked as missing, so playlists and history are never lost. Merging never deletes your current data.
        </p>
      </SectionCard>

      <SectionCard title="What is in a backup" description="Library data only — small, portable and safe to move to another PC.">
        <div className="flex flex-wrap gap-1.5">
          {(['settings', 'playlists', 'playlistFolders', 'favourites', 'history', 'lyrics', 'metadata', 'artwork', 'libraryOrganisation'] as const).map((cat) => (
            <span key={cat} className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-[11px] text-white/55">
              {BACKUP_CATEGORY_LABELS[cat]}
            </span>
          ))}
        </div>
        <ul className="mt-3 list-inside list-disc space-y-1.5 text-xs leading-relaxed text-white/65">
          <li>Settings and preferences, equaliser presets, shortcuts, library folders and saved queues.</li>
          <li>Playlists with their folders, order and artwork references, plus favourites, listening history and play counts.</li>
          <li>Plain and synced lyrics, edited track metadata and cached cover artwork.</li>
          <li>Not included: local account passwords, connected platform tokens, cloud sync credentials and the database file itself.</li>
          <li>Music files are never included unless you turn on “Include music files” before creating the backup.</li>
        </ul>
      </SectionCard>

      <Modal
        open={!!restoreTarget}
        onClose={closeRestore}
        title={stage === 'preview' ? 'Restore backup' : stage === 'progress' ? 'Restoring backup' : result?.ok ? 'Restore complete' : 'Restore failed'}
        subtitle={stage === 'preview' && restoreTarget ? restoreTarget.path.split(/[\\/]/).pop() : undefined}
        width="max-w-2xl"
        footer={
          stage === 'preview' ? (
            <>
              <button type="button" className="btn-ghost" onClick={closeRestore}>Cancel</button>
              <button type="button" className={cn('btn-primary', mode === 'replace' && '!bg-amber-500/90 hover:!bg-amber-500')} disabled={previewLoading || !preview?.ok} onClick={() => void startRestore()}>
                {mode === 'merge' ? 'Restore with merge' : 'Replace with backup'}
              </button>
            </>
          ) : stage === 'result' ? (
            <button type="button" className="btn-primary" onClick={closeRestore}>Close</button>
          ) : undefined
        }
      >
        {stage === 'preview' && (
          <div className="space-y-4">
            {previewLoading && (
              <div className="flex items-center gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-6 text-xs text-white/55">
                <Loader2 className="h-4 w-4 animate-spin" /> Checking the backup and comparing it with your library…
              </div>
            )}
            {!previewLoading && preview && !preview.ok && (
              <div className="rounded-2xl border border-rose-400/25 bg-rose-400/[0.08] px-4 py-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-rose-200"><AlertTriangle className="h-4 w-4" /> This backup cannot be restored</p>
                <p className="mt-1.5 text-xs leading-relaxed text-rose-100/80">{preview.error || 'The backup is invalid or incomplete.'}</p>
                <p className="mt-2 text-[11px] leading-relaxed text-white/65">Your data has not been changed.</p>
              </div>
            )}
            {!previewLoading && preview?.ok && preview.manifest && (
              <>
                <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-white/65">
                    <span className="font-semibold text-white/75">Auralis {preview.manifest.appVersion}</span>
                    <span>Created {formatDateTime(Date.parse(preview.manifest.createdAt))}</span>
                    <span>Format v{preview.manifest.formatVersion}</span>
                    <span>{preview.manifest.counts.songs} tracks · {preview.manifest.counts.playlists} playlists</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {preview.manifest.categories.map((cat) => (
                      <span key={cat} className="rounded-full border border-white/[0.06] bg-black/20 px-2 py-0.5 text-[10px] text-white/65">{BACKUP_CATEGORY_LABELS[cat]}</span>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">Restore mode</p>
                  <div role="radiogroup" aria-label="Restore mode" className="grid gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'merge'}
                      onClick={() => setMode('merge')}
                      className={cn('rounded-2xl border p-3.5 text-left transition-all', mode === 'merge' ? 'border-emerald-400/40 bg-emerald-400/[0.08] shadow-glow-sm' : 'border-white/[0.07] bg-white/[0.02] hover:border-white/20')}
                    >
                      <p className={cn('flex items-center gap-2 text-[13px] font-semibold', mode === 'merge' ? 'text-emerald-200' : 'text-white/75')}>
                        <ListMusic className="h-4 w-4" /> Merge
                        {mode === 'merge' && <CheckCircle2 className="ml-auto h-4 w-4" />}
                      </p>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-white/65">
                        Adds what is missing and combines playlists, favourites and history. Keeps your current settings and never deletes current items.
                      </p>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'replace'}
                      onClick={() => setMode('replace')}
                      className={cn('rounded-2xl border p-3.5 text-left transition-all', mode === 'replace' ? 'border-amber-400/45 bg-amber-400/[0.08] shadow-glow-sm' : 'border-white/[0.07] bg-white/[0.02] hover:border-white/20')}
                    >
                      <p className={cn('flex items-center gap-2 text-[13px] font-semibold', mode === 'replace' ? 'text-amber-200' : 'text-white/75')}>
                        <RefreshCw className="h-4 w-4" /> Replace
                        {mode === 'replace' && <CheckCircle2 className="ml-auto h-4 w-4" />}
                      </p>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-white/65">
                        Replaces settings, playlists, folders, favourites, history, lyrics and track details with the backup. Tracks that are not in the backup stay in your library.
                      </p>
                    </button>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">What will change</p>
                  <CountRows counts={preview.counts} />
                </div>

                {preview.warnings.length > 0 && (
                  <div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3">
                    <p className="flex items-center gap-2 text-xs font-semibold text-amber-100/90"><AlertTriangle className="h-3.5 w-3.5" /> Notes</p>
                    <ul className="mt-1.5 list-inside list-disc space-y-1 text-[11px] leading-relaxed text-amber-100/70">
                      {preview.warnings.map((w) => <li key={w}>{w}</li>)}
                    </ul>
                  </div>
                )}

                <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.04] px-4 py-3">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  <p className="text-[11px] leading-relaxed text-white/55">
                    A recovery backup of your current data is created and verified before anything changes. The database update runs in one transaction, so a failure rolls everything back. {mode === 'replace' ? 'Replace can remove playlists and history that are not in this backup — the recovery backup keeps them safe.' : 'No current data is deleted in merge mode.'}
                  </p>
                </div>
              </>
            )}
          </div>
        )}

        {stage === 'progress' && (
          <div className="py-6">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[color:var(--accent)]/30 bg-[color:var(--accent-soft)]">
                <Loader2 className="h-7 w-7 animate-spin text-[color:var(--accent)]" />
              </div>
              <p className="mt-4 text-sm font-semibold text-white">{progress?.label || 'Working…'}</p>
              <p className="mt-1 text-xs text-white/65">Keep Auralis open until the restore finishes.</p>
            </div>
            <div className="mx-auto mt-5 h-2 w-full max-w-md overflow-hidden rounded-full bg-white/[0.07]">
              <div className="h-full rounded-full accent-gradient transition-all duration-300" style={{ width: `${Math.max(4, Math.min(100, progress?.percent ?? 4))}%` }} />
            </div>
            <div className="mx-auto mt-4 grid max-w-md gap-1.5">
              {[
                { key: 'validate', label: 'Check backup and integrity' },
                { key: 'recovery', label: 'Create and verify recovery backup' },
                { key: 'prepare', label: 'Prepare artwork and files' },
                { key: 'database', label: 'Restore library data in one transaction' },
                { key: 'done', label: 'Finish' }
              ].map((step) => {
                const order = ['validate', 'recovery', 'prepare', 'database', 'done']
                const current = order.indexOf(progress?.step || 'validate')
                const idx = order.indexOf(step.key)
                const done = idx < current || progress?.step === 'done'
                return (
                  <div key={step.key} className="flex items-center gap-2 text-[11px]">
                    {done ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> : idx === current ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[color:var(--accent)]" /> : <span className="h-3.5 w-3.5 rounded-full border border-white/15" />}
                    <span className={done ? 'text-white/65' : idx === current ? 'text-white/85' : 'text-white/60'}>{step.label}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {stage === 'result' && result && (
          <div className="space-y-4">
            {result.ok ? (
              <div className="flex items-start gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.06] px-4 py-3.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
                <div>
                  <p className="text-sm font-semibold text-emerald-100">Backup restored</p>
                  <p className="mt-1 text-xs leading-relaxed text-white/65">
                    {result.mode === 'merge' ? 'The backup was merged with your library.' : 'Your library data was replaced with the backup.'} The app has reloaded the restored library.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-2xl border border-rose-400/25 bg-rose-400/[0.08] px-4 py-3.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
                <div>
                  <p className="text-sm font-semibold text-rose-100">Restore did not complete</p>
                  <p className="mt-1 text-xs leading-relaxed text-rose-100/75">{result.error || 'An unknown error stopped the restore.'}</p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-white/65">
                    {result.rolledBack ? 'Every database change was rolled back. Your library and settings are unchanged.' : 'No data was changed.'}
                  </p>
                </div>
              </div>
            )}

            {result.ok && (
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">Restore summary</p>
                <CountRows counts={result.counts} forResult />
              </div>
            )}

            {result.warnings.length > 0 && (
              <div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3">
                <p className="flex items-center gap-2 text-xs font-semibold text-amber-100/90"><AlertTriangle className="h-3.5 w-3.5" /> Notes</p>
                <ul className="mt-1.5 list-inside list-disc space-y-1 text-[11px] leading-relaxed text-amber-100/70">
                  {result.warnings.map((w) => <li key={w}>{w}</li>)}
                </ul>
              </div>
            )}

            {result.recoveryPath && (
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] px-4 py-3">
                <p className="flex items-center gap-2 text-xs font-semibold text-white/75"><ShieldCheck className="h-3.5 w-3.5 text-emerald-300" /> Recovery backup of your previous data</p>
                <p className="selectable mt-1.5 break-all font-mono text-[10.5px] leading-relaxed text-white/65">{result.recoveryPath}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button type="button" className="btn-ghost !py-1.5 !text-xs" onClick={() => result.recoveryPath && window.auralis.app.showItemInFolder(result.recoveryPath)}>
                    <FolderOpen className="h-3.5 w-3.5" /> Show recovery backup
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-white/60">
                  {result.ok ? 'You can restore this recovery backup at any time with “Restore from file…”.' : 'Your data is safe. You can restore this recovery backup with “Restore from file…”.'}
                </p>
              </div>
            )}
            {!result.ok && !result.recoveryPath && (
              <p className="text-[11px] leading-relaxed text-white/65">No recovery backup was created. Your data is unchanged.</p>
            )}
            <p className="flex items-center gap-1.5 text-[11px] text-white/60"><Heart className="h-3 w-3" /> Backups contain library data only. Music files stay where they are.</p>
          </div>
        )}
      </Modal>
    </>
  )
}
