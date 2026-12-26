import { useMemo, useState } from 'react'
import { Clock, Disc3, FolderOpen, FolderPlus, HardDrive, ScanLine, Upload, X } from 'lucide-react'
import { useLibrary } from '../store/library'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { PageHeader, StatCard, InfoNote } from '../components/Page'
import { SongsView } from './SongsView'
import { formatBytes, formatLongDuration, pluralize } from '../lib/utils'

export function LocalMusicPage(): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const settings = useSettings((s) => s.settings)
  const update = useSettings((s) => s.update)
  const toast = useUI((s) => s.toast)
  const scanProgress = useUI((s) => s.scanProgress)
  const [busy, setBusy] = useState<string | null>(null)

  const local = useMemo(() => songs.filter((s) => s.source === 'local'), [songs])
  const totalSeconds = useMemo(() => local.reduce((acc, s) => acc + (s.duration || 0), 0), [local])
  const totalSize = useMemo(() => local.reduce((acc, s) => acc + (s.size || 0), 0), [local])
  const folders = settings?.libraryFolders || []

  const addFolder = async (): Promise<void> => {
    setBusy('add')
    try {
      const res = await window.auralis.library.addFolder()
      if (res) {
        await useSettings.getState().load()
        toast(`Added folder · ${res.result.added} new tracks imported.`, 'success')
      }
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const scan = async (): Promise<void> => {
    setBusy('scan')
    try {
      const res = await window.auralis.library.scanFolders()
      toast(res.added ? `Scan complete · ${res.added} new tracks imported.` : 'Scan complete · library is up to date.', res.added ? 'success' : 'info')
      if (res.errors.length) toast(`${res.errors.length} items could not be read.`, 'error')
    } catch (err) {
      toast((err as Error).message || 'The scan could not be completed.', 'error')
    } finally {
      setBusy(null)
      useUI.getState().setScanProgress(null)
    }
  }

  const cancelScan = (): void => {
    void window.auralis.library.cancelScan()
  }

  const removeFolder = async (folder: string): Promise<void> => {
    await window.auralis.library.removeFolder(folder)
    await useSettings.getState().load()
    toast('Folder removed from auto-scan. Its songs stay in your library.', 'info')
  }

  return (
    <div>
      <PageHeader
        icon={HardDrive}
        title="Local Music"
        subtitle="Your files, your library. Auralis reads tags and embedded artwork and never uploads your files."
        actions={
          <>
            <button
              className="btn-ghost"
              onClick={async () => {
                setBusy('files')
                const res = await window.auralis.library.importFiles()
                if (res) toast(res.added ? `Imported ${res.added} tracks.` : 'No new tracks were added.', res.added ? 'success' : 'info')
                setBusy(null)
              }}
              disabled={busy !== null}
            >
              <Upload className="h-4 w-4" /> Import files
            </button>
            <button className="btn-primary" onClick={() => void addFolder()} disabled={busy !== null}>
              <FolderPlus className="h-4 w-4" /> {busy === 'add' ? 'Importing…' : 'Add folder'}
            </button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Local tracks" value={String(local.length)} icon={Disc3} />
        <StatCard label="Listening time" value={formatLongDuration(totalSeconds)} icon={Clock} />
        <StatCard label="Disk size" value={formatBytes(totalSize)} icon={HardDrive} />
        <StatCard label="Watched folders" value={String(folders.length)} sub={settings?.autoScanFolders ? 'Auto-scan is on' : 'Auto-scan is off'} icon={FolderOpen} />
      </div>

      {/* Library folders */}
      <div className="glass mb-6 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[17px] font-semibold text-white">Music library folders</h2>
            <p className="mt-0.5 text-xs text-white/65">New audio files added to these folders are imported automatically while Auralis runs.</p>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-white/55">
              <input type="checkbox" className="accent-[color:var(--accent)]" checked={!!settings?.autoScanOnStartup} onChange={(e) => void update({ autoScanOnStartup: e.target.checked })} />
              Scan on startup
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-white/55">
              <input type="checkbox" className="accent-[color:var(--accent)]" checked={!!settings?.autoScanFolders} onChange={(e) => void update({ autoScanFolders: e.target.checked })} />
              Watch for new files
            </label>
            {scanProgress ? (
              <button className="btn-ghost !px-3 !py-1.5 !text-xs" onClick={cancelScan} title="Stop the background scan">
                Cancel scan
              </button>
            ) : (
              <button className="btn-ghost !px-3 !py-1.5 !text-xs" onClick={() => void scan()} disabled={!folders.length || busy !== null}>
                <ScanLine className="h-3.5 w-3.5" /> {busy === 'scan' ? 'Scanning…' : 'Scan now'}
              </button>
            )}
          </div>
        </div>
        {scanProgress && (
          <p className="mb-3 text-[11px] text-white/65">
            Scanning {scanProgress.folder.split(/[\\/]/).pop() || scanProgress.folder}: {scanProgress.phase === 'discovering' ? `${scanProgress.found} audio files found` : `${scanProgress.processed} of ${scanProgress.found} processed`}. You can keep using Auralis while this runs.
          </p>
        )}
        {folders.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-white/12 px-4 py-7 text-center">
            <FolderPlus className="h-7 w-7 text-white/55" />
            <p className="text-sm font-medium text-white/70">No library folders yet</p>
            <p className="max-w-md text-xs text-white/65">Add a folder to import its music now and watch it for new files. You can also drag and drop files or folders into this window.</p>
            <button className="btn-primary mt-2 !py-1.5 !text-xs" onClick={() => void addFolder()}>
              <FolderPlus className="h-3.5 w-3.5" /> Add music folder
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {folders.map((folder) => (
              <div key={folder} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5">
                <FolderOpen className="h-4 w-4 shrink-0 text-[color:var(--accent)]" />
                <span className="selectable min-w-0 flex-1 truncate text-[13px] text-white/80" title={folder}>
                  {folder}
                </span>
                <button className="icon-btn h-7 w-7" onClick={() => void window.auralis.app.openPath(folder)} title="Open folder in Explorer" aria-label={`Open ${folder} in Explorer`}>
                  <FolderOpen className="h-3.5 w-3.5" />
                </button>
                <button className="icon-btn h-7 w-7 hover:!text-rose-300" onClick={() => void removeFolder(folder)} title="Remove folder from library watch list" aria-label={`Remove ${folder} from library watch list`}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mb-5">
        <InfoNote>
          Supported formats: MP3, WAV, FLAC, AAC, M4A, OGG and OPUS (format support depends on the audio codec built into Chromium). Drop files or folders anywhere in the window to import them. Removed songs keep their original files unless you explicitly confirm deletion.
        </InfoNote>
      </div>

      <SongsView
        songs={local}
        emptyIcon={HardDrive}
        emptyTitle="No local music yet"
        emptyDescription="Import individual files or add a whole folder. Tags, duration and cover art are read automatically."
        emptyAction={{ label: 'Add music folder', onClick: () => void addFolder() }}
        sourceLabel={`${pluralize(local.length, 'local track')} · ${formatBytes(totalSize)}`}
      />
    </div>
  )
}
