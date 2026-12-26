import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, Minus, Search, Square, X } from 'lucide-react'
import { useUI } from '../store/ui'

export function TitleBar(): React.JSX.Element {
  const [maximized, setMaximized] = useState(false)
  const openSearch = useUI((s) => s.setPanel)
  const [canBack, setCanBack] = useState(false)
  const [canForward, setCanForward] = useState(false)

  useEffect(() => {
    void window.auralis.app.isMaximized().then(setMaximized)
    const off = window.auralis.app.onMaximizeChange(setMaximized)
    const update = (): void => {
      setCanBack(window.history.length > 1)
      setCanForward(false)
    }
    update()
    window.addEventListener('hashchange', update)
    return () => {
      off()
      window.removeEventListener('hashchange', update)
    }
  }, [])

  return (
    <header className="drag relative z-30 flex h-[52px] shrink-0 items-center gap-2 px-4">
      <div className="no-drag flex items-center gap-1">
        <button className="icon-btn h-8 w-8" onClick={() => window.history.back()} disabled={!canBack} title="Back" aria-label="Back">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button className="icon-btn h-8 w-8" onClick={() => window.history.forward()} disabled={!canForward} title="Forward" aria-label="Forward">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <button
        onClick={() => openSearch('searchOpen', true)}
        className="no-drag group mx-auto flex h-9 w-full max-w-md items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.035] px-3.5 text-[13px] text-white/65 backdrop-blur-xl transition-all duration-200 hover:border-white/15 hover:bg-white/[0.06] hover:text-white/70"
      >
        <Search className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
        <span className="flex-1 text-left">Search songs, artists, albums, playlists…</span>
        <kbd className="rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-white/65">Ctrl K</kbd>
      </button>

      <div className="no-drag ml-auto flex items-center gap-1">
        <button className="icon-btn h-8 w-8" onClick={() => window.auralis.app.minimize()} title="Minimise" aria-label="Minimise">
          <Minus className="h-4 w-4" />
        </button>
        <button className="icon-btn h-8 w-8" onClick={() => window.auralis.app.toggleMaximize()} title={maximized ? 'Restore' : 'Maximise'} aria-label={maximized ? 'Restore' : 'Maximise'}>
          {maximized ? <Copy className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
        </button>
        <button
          className="icon-btn h-8 w-8 hover:!bg-rose-500/80 hover:!text-white"
          onClick={() => window.auralis.app.close()}
          title="Close"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </header>
  )
}
