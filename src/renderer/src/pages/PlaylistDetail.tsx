import { useEffect, useMemo, useState } from 'react'
import { Camera, Check, Copy, ExternalLink, ListMusic, Pencil, Play, Plus, Search, Shuffle, Trash2, X } from 'lucide-react'
import type { PlaylistFolder, Song } from '@shared/types'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { Artwork } from '../components/Artwork'
import { EmptyState } from '../components/EmptyState'
import { Modal } from '../components/Modal'
import { SongRow } from '../components/SongRow'
import { playlistCover } from '../components/Cards'
import { cn, coverSrc, formatLongDuration, platformLabel, pluralize } from '../lib/utils'
import { platformColor } from '../lib/utils'

function AddSongsModal({ playlistId, existingIds, open, onClose }: { playlistId: number; existingIds: Set<number>; open: boolean; onClose: () => void }): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) {
      setQuery('')
      setSelected(new Set())
    }
  }, [open])

  const available = useMemo(() => {
    const q = query.trim().toLowerCase()
    return songs.filter((s) => !existingIds.has(s.id) && (!q || `${s.title} ${s.artist} ${s.album}`.toLowerCase().includes(q)))
  }, [songs, existingIds, query])

  const toggle = (id: number): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const add = async (): Promise<void> => {
    if (!selected.size) return
    setBusy(true)
    try {
      await window.auralis.playlists.addSongs(playlistId, [...selected])
      useUI.getState().toast(`Added ${pluralize(selected.size, 'song')} to the playlist.`, 'success')
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add songs to playlist"
      subtitle="Select songs from your library, then press Add selected."
      width="max-w-xl"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void add()} disabled={!selected.size || busy}>
            {busy ? 'Adding…' : `Add selected${selected.size ? ` (${selected.size})` : ''}`}
          </button>
        </>
      }
    >
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
        <input className="input !pl-10" autoFocus aria-label="Search your library" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your library…" />
      </div>
      <div className="max-h-[42vh] space-y-1 overflow-y-auto pr-1">
        {available.length === 0 ? (
          <p className="py-8 text-center text-sm text-white/65">{songs.length === existingIds.size ? 'Every song in your library is already in this playlist.' : 'No songs match your search.'}</p>
        ) : (
          available.map((song) => {
            const isSelected = selected.has(song.id)
            return (
              <button key={song.id} onClick={() => toggle(song.id)} className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition', isSelected ? 'bg-[color:var(--accent-soft)]' : 'hover:bg-white/[0.045]')}>
                <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition', isSelected ? 'border-transparent accent-gradient text-white' : 'border-white/20 text-transparent')}>
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                <Artwork src={coverSrc(song)} seed={song.album || song.title} className="h-9 w-9 rounded-lg" iconClassName="h-3.5 w-3.5" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-white/90">{song.title}</span>
                  <span className="block truncate text-[11px] text-white/65">{song.artist}</span>
                </span>
              </button>
            )
          })
        )}
      </div>
    </Modal>
  )
}

export function PlaylistDetailPage({ id }: { id: number }): React.JSX.Element {
  const playlists = useLibrary((s) => s.playlists)
  const playlist = playlists.find((p) => p.id === id) || null
  const navigate = useUI((s) => s.navigate)
  const [addOpen, setAddOpen] = useState(false)
  const [bulk, setBulk] = useState(false)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [folders, setFolders] = useState<PlaylistFolder[]>([])
  useEffect(() => {
    let alive = true
    void window.auralis.playlists.folders().then((list) => {
      if (alive) setFolders(list)
    })
    return () => {
      alive = false
    }
  }, [playlist?.folderId])
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [coverBusy, setCoverBusy] = useState(false)

  const songs = playlist?.songs || []
  const existingIds = useMemo(() => new Set(songs.map((s) => s.id)), [songs])
  const totalDuration = useMemo(() => songs.reduce((acc, s) => acc + (s.duration || 0), 0), [songs])

  if (!playlist) {
    return (
      <div className="glass">
        <EmptyState icon={ListMusic} title="Playlist not found" description="This playlist may have been deleted or removed by a sync from another device." action={{ label: 'Back to playlists', onClick: () => navigate('playlists') }} />
      </div>
    )
  }

  const cover = playlistCover(playlist)

  const play = (shuffle = false): void => {
    if (!songs.length) return
    usePlayer.getState().playQueue(songs, 0, { shuffle })
  }

  const moveToFolder = async (value: string): Promise<void> => {
    const folderId = value === 'none' ? null : Number(value)
    await window.auralis.playlists.moveToFolder(playlist.id, folderId)
    useUI.getState().toast(folderId === null ? 'Moved to the top level.' : 'Playlist moved to folder.', 'success')
  }

  const togglePicked = (id: number): void => {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const removePicked = async (): Promise<void> => {
    if (!picked.size) return
    setBulk(false)
    await window.auralis.playlists.removeSongs(playlist.id, [...picked])
    useUI.getState().toast(`Removed ${pluralize(picked.size, 'song')} from the playlist.`, 'success')
    setPicked(new Set())
  }

  const handleDrop = async (targetIndex: number): Promise<void> => {
    if (dragIndex === null || dragIndex === targetIndex) {
      setDragIndex(null)
      setOverIndex(null)
      return
    }
    const ids = songs.map((s) => s.id)
    const [moved] = ids.splice(dragIndex, 1)
    ids.splice(targetIndex, 0, moved)
    setDragIndex(null)
    setOverIndex(null)
    await window.auralis.playlists.reorder(playlist.id, ids)
  }

  const changeCover = async (): Promise<void> => {
    setCoverBusy(true)
    try {
      const updated = await window.auralis.playlists.setCover(playlist.id)
      if (updated) useUI.getState().toast('Playlist artwork updated.', 'success')
    } catch (err) {
      useUI.getState().toast((err as Error).message || 'Could not update playlist artwork.', 'error')
    } finally {
      setCoverBusy(false)
    }
  }

  const duplicate = async (): Promise<void> => {
    const copy = await window.auralis.playlists.duplicate(playlist.id)
    if (copy) {
      useUI.getState().toast(`Duplicated as “${copy.name}”.`, 'success')
      navigate(`playlist/${copy.id}`)
    }
  }

  const remove = (): void => {
    useUI.getState().openConfirm({
      title: 'Delete this playlist?',
      message: `“${playlist.name}” and its ${pluralize(songs.length, 'track')} list will be deleted. Your music files and library songs are not affected.`,
      confirmLabel: 'Delete playlist',
      danger: true,
      onConfirm: async () => {
        await window.auralis.playlists.remove(playlist.id)
        useUI.getState().toast('Playlist deleted.', 'success')
        navigate('playlists')
      }
    })
  }

  return (
    <div>
      {/* Hero */}
      <div className="relative mb-7 overflow-hidden rounded-[28px] border border-white/[0.08] bg-gradient-to-br from-white/[0.07] to-transparent p-7 shadow-panel">
        <div className="pointer-events-none absolute -left-20 -top-28 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(var(--accent-rgb),0.4),transparent_65%)] blur-2xl" />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-end">
          <div className="group relative shrink-0">
            <Artwork src={coverSrc(cover)} seed={playlist.name} className="h-[196px] w-[196px] rounded-3xl shadow-[0_30px_70px_-24px_rgba(0,0,0,0.9)] ring-1 ring-white/10" iconClassName="h-16 w-16" />
            <button onClick={() => void changeCover()} disabled={coverBusy} className="absolute bottom-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/65 text-white opacity-0 backdrop-blur-md transition-all duration-200 hover:bg-black/85 focus-visible:opacity-100 group-hover:opacity-100" title="Change playlist artwork" aria-label="Change playlist artwork">
              <Camera className="h-4 w-4" />
            </button>
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/65">Playlist</span>
              {playlist.source === 'platform' && (
                <span className="chip !border-transparent" style={{ color: platformColor(playlist.platform), backgroundColor: `${platformColor(playlist.platform)}1a` }}>
                  Imported from {platformLabel(playlist.platform)}
                </span>
              )}
            </div>
            <h1 className="text-gradient font-display text-[34px] font-semibold leading-tight tracking-tight">{playlist.name}</h1>
            {playlist.description && <p className="mt-1.5 max-w-xl text-sm text-white/65">{playlist.description}</p>}
            <p className="mt-2 text-xs text-white/65">
              {pluralize(songs.length, 'song')} · {formatLongDuration(totalDuration)}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button className="btn-primary !rounded-full !px-5" onClick={() => play(false)} disabled={!songs.length}>
                <Play className="h-4 w-4 fill-current" /> Play
              </button>
              <button className="btn-ghost !rounded-full !px-5" onClick={() => play(true)} disabled={!songs.length}>
                <Shuffle className="h-4 w-4" /> Shuffle
              </button>
              <button className="btn-ghost !rounded-full !px-4" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" /> Add songs
              </button>
              {songs.length > 0 && (
                <button
                  aria-pressed={bulk}
                  className={cn('btn-ghost !rounded-full !px-4', bulk && '!border-[color:var(--accent)]/50 !bg-[color:var(--accent-soft)] !text-white')}
                  onClick={() => {
                    setBulk((v) => !v)
                    setPicked(new Set())
                  }}
                >
                  <Check className="h-4 w-4" /> {bulk ? 'Done' : 'Select tracks'}
                </button>
              )}
              {folders.length > 0 && (
                <select
                  className="input !w-40 !rounded-full !py-2"
                  value={playlist.folderId === null ? 'none' : String(playlist.folderId)}
                  onChange={(e) => void moveToFolder(e.target.value)}
                  aria-label="Move playlist to folder"
                >
                  <option value="none" className="bg-[#140f2c]">Top level</option>
                  {folders.map((f) => (
                    <option key={f.id} value={String(f.id)} className="bg-[#140f2c]">
                      {f.name}
                    </option>
                  ))}
                </select>
              )}
              <button className="icon-btn !h-10 !w-10" onClick={() => useUI.getState().openPlaylistForm({ mode: 'rename', playlist })} title="Rename playlist" aria-label="Rename playlist">
                <Pencil className="h-4 w-4" />
              </button>
              <button className="icon-btn !h-10 !w-10" onClick={() => void duplicate()} title="Duplicate playlist" aria-label="Duplicate playlist">
                <Copy className="h-4 w-4" />
              </button>
              {playlist.externalUrl && (
                <button className="icon-btn !h-10 !w-10" onClick={() => void window.auralis.app.openExternal(playlist.externalUrl!)} title="Open on original platform" aria-label="Open on original platform">
                  <ExternalLink className="h-4 w-4" />
                </button>
              )}
              <button className="icon-btn !h-10 !w-10 hover:!text-rose-300" onClick={remove} title="Delete playlist" aria-label="Delete playlist">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Songs with drag reordering */}
      {songs.length === 0 ? (
        <div className="glass">
          <EmptyState
            icon={ListMusic}
            title="This playlist is empty"
            description="Add songs from your library to bring it to life. You can reorder them by dragging."
            action={{ label: 'Add songs', icon: Plus, onClick: () => setAddOpen(true) }}
          />
        </div>
      ) : (
        <div className="glass overflow-hidden p-2">
          <div className="flex items-center justify-between px-3 py-2 text-[11px] text-white/60">
            <span>{bulk ? 'Choose tracks to remove, or select all' : 'Drag the handle or the row to reorder'}</span>
            {bulk ? (
              <span className="flex items-center gap-2">
                <button
                  className="btn-ghost !py-1 !text-[11px]"
                  onClick={() => setPicked(picked.size === songs.length ? new Set() : new Set(songs.map((s) => s.id)))}
                >
                  {picked.size === songs.length ? 'Select none' : 'Select all'}
                </button>
                <button className="btn-danger !py-1 !text-[11px]" disabled={!picked.size} onClick={() => void removePicked()}>
                  Remove selected{picked.size ? ` (${picked.size})` : ''}
                </button>
              </span>
            ) : (
              <span>{pluralize(songs.length, 'track')}</span>
            )}
          </div>
          <div className="space-y-0.5">
            {songs.map((song: Song, i: number) => (
              <SongRow
                key={song.id}
                song={song}
                index={i}
                queue={songs}
                showIndex
                draggable
                playlistId={playlist.id}
                isDragging={dragIndex === i}
                dropIndicator={overIndex === i && dragIndex !== null && dragIndex !== i ? (dragIndex < i ? 'below' : 'above') : null}
                onDragStart={(e) => {
                  if (bulk) {
                    e.preventDefault()
                    return
                  }
                  setDragIndex(i)
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', String(i))
                }}
                onDragOver={(e) => {
                  if (bulk) return
                  e.preventDefault()
                  setOverIndex(i)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  void handleDrop(i)
                }}
                onDragEnd={() => {
                  setDragIndex(null)
                  setOverIndex(null)
                }}
                trailing={
                  bulk ? (
                    <button
                      className={cn('flex h-5 w-5 items-center justify-center rounded-md border transition', picked.has(song.id) ? 'border-transparent accent-gradient text-white' : 'border-white/20 text-transparent')}
                      onClick={(e) => {
                        e.stopPropagation()
                        togglePicked(song.id)
                      }}
                      title="Select track" aria-label="Select track"
                    >
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </button>
                  ) : (
                    <button
                      className="icon-btn h-8 w-8 opacity-0 hover:!text-rose-300 group-hover:opacity-100"
                      onClick={(e) => {
                        e.stopPropagation()
                        void window.auralis.playlists.removeSong(playlist.id, song.id)
                      }}
                      title="Remove from playlist" aria-label="Remove from playlist"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )
                }
              />
            ))}
          </div>
        </div>
      )}

      <AddSongsModal playlistId={playlist.id} existingIds={existingIds} open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  )
}
