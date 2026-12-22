import { Plus } from 'lucide-react'
import { motion } from 'framer-motion'
import { useLibrary } from '../store/library'
import { useUI } from '../store/ui'
import { PageHeader } from '../components/Page'
import { PlaylistCard } from '../components/Cards'
import { EmptyState } from '../components/EmptyState'

export function PlaylistsPage(): React.JSX.Element {
  const playlists = useLibrary((s) => s.playlists)
  const openForm = useUI((s) => s.openPlaylistForm)

  return (
    <div>
      <PageHeader
        title="Playlists"
        subtitle="Collections you create, import and shape. Drag songs to reorder them inside any playlist."
        actions={
          <button className="btn-primary" onClick={() => openForm({ mode: 'create' })}>
            <Plus className="h-4 w-4" /> New playlist
          </button>
        }
      />
      {playlists.length === 0 ? (
        <div className="glass">
          <EmptyState
            icon={Plus}
            title="Create your first playlist"
            description="Group songs for a mood, a workout or a long drive. You can also build a playlist from selected songs in your library."
            action={{ label: 'New playlist', icon: Plus, onClick: () => openForm({ mode: 'create' }) }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-7 justify-items-center">
          <motion.button
            whileHover={{ y: -4 }}
            onClick={() => openForm({ mode: 'create' })}
            className="group flex aspect-square w-[168px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] text-white/40 transition-all duration-300 hover:border-[color:var(--accent)]/60 hover:bg-[color:var(--accent-soft)] hover:text-white"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.06] transition-transform duration-300 group-hover:scale-110">
              <Plus className="h-5 w-5" />
            </span>
            <span className="text-[13px] font-medium">New playlist</span>
          </motion.button>
          {playlists.map((pl) => (
            <PlaylistCard key={pl.id} playlist={pl} />
          ))}
        </div>
      )}
    </div>
  )
}
