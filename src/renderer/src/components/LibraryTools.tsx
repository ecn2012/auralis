import { useState } from 'react'
import { Copy, Sparkles } from 'lucide-react'
import type { DuplicateGroup, MissingMetadataRow } from '@shared/types'
import { useUI } from '../store/ui'
import { Artwork } from './Artwork'
import { Modal } from './Modal'
import { coverSrc, pluralize } from '../lib/utils'

function DuplicatesModal({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null)
  const [busy, setBusy] = useState(false)

  const scan = async (): Promise<void> => {
    setBusy(true)
    try {
      setGroups(await window.auralis.library.findDuplicates())
    } catch (err) {
      useUI.getState().toast(`Could not check duplicates: ${(err as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Duplicate tracks"
      subtitle="This report is read-only. Auralis never deletes duplicate files automatically."
      width="max-w-2xl"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn-primary" onClick={() => void scan()} disabled={busy}>
            {busy ? 'Checking…' : groups ? 'Check again' : 'Find duplicates'}
          </button>
        </>
      }
    >
      {!groups ? (
        <p className="py-6 text-center text-sm text-white/65">Press Find duplicates to compare your local files. Nothing is changed.</p>
      ) : groups.length === 0 ? (
        <p className="py-6 text-center text-sm text-white/65">No duplicates found. Your library looks clean.</p>
      ) : (
        <div className="max-h-[46vh] space-y-3 overflow-y-auto pr-1">
          <p className="text-xs text-white/65">{pluralize(groups.length, 'group')} of tracks that look the same. Check each group and decide yourself.</p>
          {groups.map((g) => (
            <div key={g.key} className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">{g.reason === 'hash' ? 'Same file content' : 'Same size and title'}</p>
              <div className="space-y-1.5">
                {g.songs.map((s) => (
                  <div key={s.id} className="flex items-center gap-2.5">
                    <Artwork src={coverSrc(s)} seed={s.album || s.title} className="h-8 w-8 rounded-lg" iconClassName="h-3.5 w-3.5" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-white/85">{s.title}</p>
                      <p className="truncate text-[11px] text-white/65" title={s.path}>
                        {s.artist} · {s.path}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] text-white/60">{Math.round(s.size / 1024)} KB</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

function MissingMetadataModal({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const [rows, setRows] = useState<MissingMetadataRow[] | null>(null)
  const [busy, setBusy] = useState(false)

  const scan = async (): Promise<void> => {
    setBusy(true)
    try {
      setRows(await window.auralis.library.findMissingMetadata())
    } catch (err) {
      useUI.getState().toast(`Could not check metadata: ${(err as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Missing metadata"
      subtitle="Tracks with empty or unknown fields. Open a track to edit it."
      width="max-w-2xl"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn-primary" onClick={() => void scan()} disabled={busy}>
            {busy ? 'Checking…' : rows ? 'Check again' : 'Check library'}
          </button>
        </>
      }
    >
      {!rows ? (
        <p className="py-6 text-center text-sm text-white/65">Press Check library to list tracks with missing information.</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-white/65">All tracks have complete metadata.</p>
      ) : (
        <div className="max-h-[46vh] space-y-1 overflow-y-auto pr-1">
          <p className="mb-2 text-xs text-white/65">{pluralize(rows.length, 'track')} need attention.</p>
          {rows.map(({ song, missing }) => (
            <div key={song.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white/[0.045]">
              <Artwork src={coverSrc(song)} seed={song.album || song.title} className="h-8 w-8 rounded-lg" iconClassName="h-3.5 w-3.5" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-white/85">{song.title}</p>
                <p className="truncate text-[11px] text-white/65">{missing.join(', ')}</p>
              </div>
              <button
                className="btn-ghost !py-1 !text-[11px]"
                onClick={() => {
                  onClose()
                  useUI.getState().openMetadataEditor(song.id)
                }}
              >
                Edit
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

export function LibraryTools({ compact = false }: { compact?: boolean }): React.JSX.Element {
  const [mode, setMode] = useState<'duplicates' | 'missing' | null>(null)
  return (
    <>
      <button className={compact ? 'icon-btn h-10 w-10' : 'btn-ghost'} onClick={() => setMode('duplicates')} title="Find duplicate tracks">
        <Copy className="h-4 w-4" /> {!compact && 'Duplicates'}
      </button>
      <button className={compact ? 'icon-btn h-10 w-10' : 'btn-ghost'} onClick={() => setMode('missing')} title="Find missing metadata">
        <Sparkles className="h-4 w-4" /> {!compact && 'Missing metadata'}
      </button>
      <DuplicatesModal open={mode === 'duplicates'} onClose={() => setMode(null)} />
      <MissingMetadataModal open={mode === 'missing'} onClose={() => setMode(null)} />
    </>
  )
}
