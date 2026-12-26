import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, Clock3, GripVertical, ListMusic, Play, Save, Trash2, X } from 'lucide-react'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { useSettings } from '../store/settings'
import { Artwork } from './Artwork'
import { EmptyState } from './EmptyState'
import { cn, coverSrc, formatTime } from '../lib/utils'
import { useFocusTrap } from '../lib/focus'

export function QueuePanel(): React.JSX.Element {
  const open = useUI((s) => s.queueOpen)
  const close = (): void => useUI.getState().setPanel('queueOpen', false)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const current = usePlayer((s) => s.current)
  const isPlaying = usePlayer((s) => s.isPlaying)
  const crossfading = usePlayer((s) => s.crossfading)
  const recentQueues = useSettings((s) => s.settings?.recentQueues) || []
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [queueName, setQueueName] = useState('')
  const [busy, setBusy] = useState(false)
  const panelRef = useRef<HTMLElement | null>(null)
  // Keeps keyboard focus inside the queue panel while it is open and returns it on close.
  useFocusTrap(panelRef, open)

  const upNext = queue.map((s, i) => ({ song: s, queueIndex: i })).filter((x) => x.queueIndex > index)
  const totalSeconds = queue.reduce((acc, s) => acc + (s.duration || 0), 0)

  const save = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await usePlayer.getState().saveQueueAsPlaylist(queueName.trim() || undefined)
      setSaving(false)
      setQueueName('')
    } finally {
      setBusy(false)
    }
  }

  const restore = async (entry: (typeof recentQueues)[number]): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await usePlayer.getState().restoreRecentQueue(entry)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[65]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={close} aria-hidden="true" />
          <motion.aside
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Play queue"
            tabIndex={-1}
            initial={{ x: 420 }}
            animate={{ x: 0 }}
            exit={{ x: 420 }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            className="absolute right-0 top-0 flex h-full w-[400px] flex-col border-l border-white/10 bg-[#0b0820]/95 shadow-panel outline-none backdrop-blur-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-5">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-white">
                  <ListMusic className="h-5 w-5 text-[color:var(--accent)]" /> Play queue
                  {crossfading && <span className="rounded-full bg-[color:var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--accent)]">Crossfading</span>}
                </h2>
                <p className="mt-0.5 text-xs text-white/65">
                  {queue.length} {queue.length === 1 ? 'track' : 'tracks'} · {formatTime(totalSeconds)}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button className="btn-ghost !px-3 !py-1.5 !text-xs" onClick={() => setSaving((v) => !v)} disabled={!queue.length} title="Save this queue as a playlist">
                  <Save className="h-3.5 w-3.5" /> Save
                </button>
                <button className="btn-ghost !px-3 !py-1.5 !text-xs" onClick={() => usePlayer.getState().clearQueue()} disabled={queue.length <= 1} title="Keep only the current track">
                  Clear
                </button>
                <button className="icon-btn" onClick={close} aria-label="Close queue">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <AnimatePresence>
              {saving && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-b border-white/[0.06]">
                  <div className="flex items-center gap-2 px-6 py-3">
                    <input
                      className="input !py-1.5 !text-xs"
                      autoFocus
                      value={queueName}
                      onChange={(e) => setQueueName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void save()
                        if (e.key === 'Escape') setSaving(false)
                      }}
                      placeholder="Playlist name (optional)"
                      aria-label="Playlist name"
                    />
                    <button className="btn-primary !px-3 !py-1.5 !text-xs" onClick={() => void save()} disabled={busy}>
                      <Check className="h-3.5 w-3.5" /> Save
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              {!current || !queue.length ? (
                <EmptyState compact icon={ListMusic} title="The queue is empty" description="Play a song or use “Add to queue” to plan what plays next. Drag tracks to reorder them." />
              ) : (
                <>
                  <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">Now playing</p>
                  <div className="mb-5 flex items-center gap-3 rounded-2xl border border-[color:var(--accent)]/25 bg-[color:var(--accent-soft)] p-3">
                    <Artwork src={coverSrc(current)} seed={current.album || current.title} className="h-12 w-12 rounded-xl" iconClassName="h-5 w-5" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{current.title}</p>
                      <p className="truncate text-xs text-white/65">{current.artist}</p>
                    </div>
                    <span className={cn('eq-bars flex h-4 items-end gap-[2px] text-[color:var(--accent)]', !isPlaying && 'opacity-40')}>
                      <span style={{ height: 14, animationPlayState: isPlaying ? 'running' : 'paused' }} />
                      <span style={{ height: 14, animationPlayState: isPlaying ? 'running' : 'paused' }} />
                      <span style={{ height: 14, animationPlayState: isPlaying ? 'running' : 'paused' }} />
                    </span>
                  </div>

                  <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">Next up · drag to reorder</p>
                  {upNext.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs text-white/60">
                      Nothing queued after this track. Use “Play next” or “Add to queue” on any song, or restore a saved queue below.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {upNext.map(({ song, queueIndex }) => (
                        <motion.div
                          key={`${song.id}-${queueIndex}`}
                          layout
                          draggable
                          onDragStart={(e) => {
                            setDragIdx(queueIndex)
                            ;(e as unknown as React.DragEvent).dataTransfer?.setData('text/plain', String(queueIndex))
                          }}
                          onDragOver={(e) => {
                            e.preventDefault()
                            setOverIdx(queueIndex)
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            if (dragIdx !== null && dragIdx !== queueIndex) usePlayer.getState().reorderQueue(dragIdx, queueIndex)
                            setDragIdx(null)
                            setOverIdx(null)
                          }}
                          onDragEnd={() => {
                            setDragIdx(null)
                            setOverIdx(null)
                          }}
                          className={cn(
                            'group flex cursor-grab items-center gap-2 rounded-xl border border-transparent px-2 py-2 transition-colors hover:border-white/[0.08] hover:bg-white/[0.04] active:cursor-grabbing',
                            dragIdx === queueIndex && 'opacity-40',
                            overIdx === queueIndex && dragIdx !== null && dragIdx !== queueIndex && 'border-t-2 border-t-[color:var(--accent)]'
                          )}
                        >
                          <GripVertical className="h-4 w-4 shrink-0 text-white/55 group-hover:text-white/65" />
                          <button onClick={() => usePlayer.getState().jumpTo(queueIndex)} className="flex min-w-0 flex-1 items-center gap-3 text-left" title="Play this track" aria-label="Play this track">
                            <Artwork src={coverSrc(song)} seed={song.album || song.title} className="h-10 w-10 rounded-lg" iconClassName="h-4 w-4" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-medium text-white/90">{song.title}</p>
                              <p className="truncate text-[11px] text-white/65">{song.artist}</p>
                            </div>
                          </button>
                          <span className="text-[11px] tabular-nums text-white/60">{formatTime(song.duration)}</span>
                          <button className="icon-btn h-7 w-7 opacity-0 group-hover:opacity-100" onClick={() => usePlayer.getState().removeFromQueue(queueIndex)} title="Remove from queue" aria-label={`Remove ${song.title} from queue`}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </motion.div>
                      ))}
                    </div>
                  )}

                  {index > 0 && (
                    <>
                      <p className="mb-2 mt-6 px-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">Played earlier in queue</p>
                      <div className="space-y-1 opacity-75">
                        {queue.slice(0, index).map((song, i) => (
                          <button key={`${song.id}-${i}`} onClick={() => usePlayer.getState().jumpTo(i)} className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-white/[0.05]">
                            <Play className="h-3.5 w-3.5 text-white/65" />
                            <span className="min-w-0 flex-1 truncate text-xs text-white/65">{song.title}</span>
                            <span className="text-[11px] tabular-nums text-white/60">{formatTime(song.duration)}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}

              <div className="mt-6">
                <p className="mb-2 flex items-center gap-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">
                  <Clock3 className="h-3 w-3" /> Recent queues
                  <span className="ml-auto font-normal normal-case tracking-normal text-white/55">only playlists</span>
                </p>
                {recentQueues.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-white/60">
                    Saved queues appear here. Use “Save” above to keep this queue as a playlist and restore it with one click.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {recentQueues.map((entry) => (
                      <div key={entry.playlistId} className="group flex items-center gap-2 rounded-xl px-2 py-2 transition hover:bg-white/[0.04]">
                        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => void restore(entry)} title="Open queue in this playlist">
                          <ListMusic className="h-4 w-4 shrink-0 text-white/60" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-white/85">{entry.name}</span>
                            <span className="block text-[11px] text-white/65">{entry.songIds.length} {entry.songIds.length === 1 ? 'track' : 'tracks'}</span>
                          </span>
                        </button>
                        <button className="btn-ghost !px-2.5 !py-1 !text-[11px]" onClick={() => void restore(entry)} disabled={busy} title="Play this saved queue in its saved order">
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
