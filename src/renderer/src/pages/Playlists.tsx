import { useEffect, useMemo, useState } from 'react'
import { ArrowDownWideNarrow, ChevronDown, ChevronRight, Folder, FolderPlus, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { motion } from 'framer-motion'
import type { PlaylistFolder, PlaylistSortKey, PlaylistWithSongs } from '@shared/types'
import { useLibrary } from '../store/library'
import { useUI } from '../store/ui'
import { PageHeader } from '../components/Page'
import { PlaylistCard } from '../components/Cards'
import { EmptyState } from '../components/EmptyState'
import { cn, pluralize } from '../lib/utils'

const SORT_LABELS: Record<PlaylistSortKey, string> = {
  manual: 'Manual order',
  name: 'Name',
  created: 'Newest first',
  updated: 'Recently changed',
  tracks: 'Most tracks'
}

function sortList(list: PlaylistWithSongs[], key: PlaylistSortKey): PlaylistWithSongs[] {
  const copy = [...list]
  switch (key) {
    case 'name':
      return copy.sort((a, b) => a.name.localeCompare(b.name))
    case 'created':
      return copy.sort((a, b) => b.createdAt - a.createdAt)
    case 'updated':
      return copy.sort((a, b) => b.updatedAt - a.updatedAt)
    case 'tracks':
      return copy.sort((a, b) => b.songs.length - a.songs.length)
    default:
      return copy
  }
}

export function PlaylistsPage(): React.JSX.Element {
  const playlists = useLibrary((s) => s.playlists)
  const openForm = useUI((s) => s.openPlaylistForm)
  const [folders, setFolders] = useState<PlaylistFolder[]>([])
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const [sortKey, setSortKey] = useState<PlaylistSortKey>('manual')
  const [query, setQuery] = useState('')
  const [dragId, setDragId] = useState<number | null>(null)
  const [overId, setOverId] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    void window.auralis.playlists.folders().then((list) => {
      if (alive) setFolders(list)
    })
    return () => {
      alive = false
    }
  }, [playlists])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return playlists
    return playlists.filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(q))
  }, [playlists, query])

  const topLevel = useMemo(() => sortList(filtered.filter((p) => p.folderId === null), sortKey), [filtered, sortKey])
  const inFolder = (folderId: number): PlaylistWithSongs[] => sortList(filtered.filter((p) => p.folderId === folderId), sortKey)

  const toggleFolder = (id: number): void => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const deleteFolder = (folder: PlaylistFolder): void => {
    useUI.getState().openConfirm({
      title: 'Delete this folder?',
      message: `“${folder.name}” will be removed. Playlists inside it go back to the top level. No playlist or song is deleted.`,
      confirmLabel: 'Delete folder',
      danger: true,
      onConfirm: async () => {
        await window.auralis.playlists.deleteFolder(folder.id)
        setFolders((prev) => prev.filter((f) => f.id !== folder.id))
        useUI.getState().toast('Folder deleted. Playlists moved to the top level.', 'success')
      }
    })
  }

  const moveToFolder = async (id: number, folderId: number | null): Promise<void> => {
    await window.auralis.playlists.moveToFolder(id, folderId)
    setDragId(null)
    setOverId(null)
  }

  const reorderWithin = async (list: PlaylistWithSongs[], targetId: number): Promise<void> => {
    if (dragId === null || dragId === targetId) {
      setDragId(null)
      setOverId(null)
      return
    }
    const ids = list.map((p) => p.id)
    const from = ids.indexOf(dragId)
    const to = ids.indexOf(targetId)
    if (from < 0 || to < 0) return
    const [moved] = ids.splice(from, 1)
    ids.splice(to, 0, moved)
    await window.auralis.playlists.setSortOrder(ids)
    setSortKey('manual')
    setDragId(null)
    setOverId(null)
  }

  const card = (pl: PlaylistWithSongs, list: PlaylistWithSongs[]): React.JSX.Element => (
    <div
      key={pl.id}
      draggable
      onDragStart={(e) => {
        setDragId(pl.id)
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', String(pl.id))
      }}
      onDragOver={(e) => {
        e.preventDefault()
        setOverId(pl.id)
      }}
      onDrop={(e) => {
        e.preventDefault()
        void reorderWithin(list, pl.id)
      }}
      onDragEnd={() => {
        setDragId(null)
        setOverId(null)
      }}
      className={cn('rounded-2xl transition', dragId === pl.id && 'opacity-40', overId === pl.id && dragId !== pl.id && 'ring-2 ring-[color:var(--accent)]/60')}
    >
      <PlaylistCard playlist={pl} />
    </div>
  )

  return (
    <div>
      <PageHeader
        title="Playlists"
        subtitle="Organise playlists into folders, reorder by dragging, and keep every list in the order you like."
        actions={
          <>
            <button className="btn-ghost" onClick={() => openForm({ mode: 'folder' })}>
              <FolderPlus className="h-4 w-4" /> New folder
            </button>
            <button className="btn-primary" onClick={() => openForm({ mode: 'create' })}>
              <Plus className="h-4 w-4" /> New playlist
            </button>
          </>
        }
      />

      {playlists.length === 0 && folders.length === 0 ? (
        <div className="glass">
          <EmptyState
            icon={Plus}
            title="Create your first playlist"
            description="Group songs for a mood, a workout or a long drive. You can also build a playlist from selected songs in your library."
            action={{ label: 'New playlist', icon: Plus, onClick: () => openForm({ mode: 'create' }) }}
          />
        </div>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
              <input className="input !pl-10" aria-label="Search playlists" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search playlists…" />
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3">
              <ArrowDownWideNarrow className="h-4 w-4 text-white/60" />
              <select className="bg-transparent py-2.5 text-sm text-white/75 outline-none" value={sortKey} onChange={(e) => setSortKey(e.target.value as PlaylistSortKey)} aria-label="Sort playlists">
                {(Object.keys(SORT_LABELS) as PlaylistSortKey[]).map((k) => (
                  <option key={k} value={k} className="bg-[#140f2c]">
                    Sort: {SORT_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {folders.map((folder) => {
            const list = inFolder(folder.id)
            const isCollapsed = collapsed.has(folder.id)
            return (
              <section
                key={folder.id}
                className="mb-6 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  if (dragId !== null) void moveToFolder(dragId, folder.id)
                }}
              >
                <div className="mb-3 flex items-center gap-2 px-1">
                  <button onClick={() => toggleFolder(folder.id)} className="flex items-center gap-2 text-left text-sm font-semibold text-white/85" title={isCollapsed ? 'Show folder' : 'Hide folder'} aria-expanded={!isCollapsed} aria-label={`${isCollapsed ? 'Show' : 'Hide'} folder ${folder.name}`}>
                    {isCollapsed ? <ChevronRight className="h-4 w-4 text-white/65" /> : <ChevronDown className="h-4 w-4 text-white/65" />}
                    <Folder className="h-4 w-4 text-[color:var(--accent)]" />
                    {folder.name}
                  </button>
                  <span className="text-xs text-white/60">{pluralize(list.length, 'playlist')}</span>
                  <div className="ml-auto flex items-center gap-1">
                    <button className="icon-btn h-8 w-8" title="Rename folder" aria-label="Rename folder" onClick={() => openForm({ mode: 'folder', folder })}>
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button className="icon-btn h-8 w-8 hover:!text-rose-300" title="Delete folder" aria-label="Delete folder" onClick={() => deleteFolder(folder)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {!isCollapsed && (
                  <>
                    {list.length === 0 ? (
                      <p className="px-2 pb-2 text-xs text-white/60">No playlists here yet. Drag a playlist onto this folder to add it.</p>
                    ) : (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-7 justify-items-center">
                        {list.map((pl) => card(pl, list))}
                      </div>
                    )}
                  </>
                )}
              </section>
            )
          })}

          {topLevel.length > 0 && (
            <motion.div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-7 justify-items-center">
              <motion.button
                whileHover={{ y: -4 }}
                onClick={() => openForm({ mode: 'create' })}
                className="group flex aspect-square w-[168px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] text-white/65 transition-all duration-300 hover:border-[color:var(--accent)]/60 hover:bg-[color:var(--accent-soft)] hover:text-white"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.06] transition-transform duration-300 group-hover:scale-110">
                  <Plus className="h-5 w-5" />
                </span>
                <span className="text-[13px] font-medium">New playlist</span>
              </motion.button>
              {topLevel.map((pl) => card(pl, topLevel))}
            </motion.div>
          )}
          {filtered.length === 0 && playlists.length > 0 && (
            <div className="glass">
              <EmptyState icon={Search} title="No playlists match this search" description="Try another name or clear the search." compact />
            </div>
          )}
        </>
      )}
    </div>
  )
}
