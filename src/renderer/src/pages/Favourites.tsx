import { useMemo } from 'react'
import { Heart, Play, Shuffle } from 'lucide-react'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { PageHeader } from '../components/Page'
import { SongsView } from './SongsView'
import { formatLongDuration, pluralize } from '../lib/utils'

export function FavoritesPage(): React.JSX.Element {
  const songs = useLibrary((s) => s.songs)
  const favorites = useMemo(() => songs.filter((s) => s.favorite).sort((a, b) => a.title.localeCompare(b.title)), [songs])
  const totalSeconds = useMemo(() => favorites.reduce((acc, s) => acc + (s.duration || 0), 0), [favorites])

  return (
    <div>
      <PageHeader
        icon={Heart}
        title="Favourites"
        subtitle={favorites.length ? `${pluralize(favorites.length, 'loved song')} · ${formatLongDuration(totalSeconds)}` : 'Every song you mark with a heart lands here.'}
        actions={
          <>
            <button className="btn-primary" disabled={!favorites.length} onClick={() => usePlayer.getState().playQueue(favorites, 0)}>
              <Play className="h-4 w-4 fill-current" /> Play all
            </button>
            <button className="btn-ghost" disabled={!favorites.length} onClick={() => usePlayer.getState().playQueue(favorites, 0, { shuffle: true })}>
              <Shuffle className="h-4 w-4" /> Shuffle
            </button>
          </>
        }
      />
      <SongsView
        songs={favorites}
        emptyIcon={Heart}
        emptyTitle="No favourites yet"
        emptyDescription="Tap the heart on any song to keep it close. Favourites sync across your devices when cloud sync is on."
      />
    </div>
  )
}
