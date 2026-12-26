import { motion } from 'framer-motion'
import {
  Compass,
  Download,
  Globe2,
  HardDrive,
  Heart,
  History,
  Home,
  Library,
  Link2,
  ListMusic,
  Plug,
  Settings,
  User
} from 'lucide-react'
import { Logo } from './Logo'
import { useUI } from '../store/ui'
import { useLibrary } from '../store/library'
import { cn, formatLongDuration } from '../lib/utils'

const NAV = [
  { id: 'home', label: 'Home', icon: Home, route: 'home' },
  { id: 'discover', label: 'Discover', icon: Compass, route: 'discover' },
  { id: 'library', label: 'Your Library', icon: Library, route: 'library' },
  { id: 'local', label: 'Local Music', icon: HardDrive, route: 'local' },
  { id: 'online', label: 'Online Music', icon: Globe2, route: 'online' },
  { id: 'import', label: 'Import Music', icon: Link2, route: 'import' },
  { id: 'platforms', label: 'Connected Platforms', icon: Plug, route: 'platforms' },
  { id: 'downloads', label: 'Downloads', icon: Download, route: 'downloads' },
  { id: 'playlists', label: 'Playlists', icon: ListMusic, route: 'playlists' },
  { id: 'favorites', label: 'Favourites', icon: Heart, route: 'favorites' },
  { id: 'history', label: 'Listening History', icon: History, route: 'history' },
  { id: 'profile', label: 'Profile', icon: User, route: 'profile' },
  { id: 'settings', label: 'Settings', icon: Settings, route: 'settings' }
] as const

function isActive(route: string, id: string): boolean {
  if (route === id || route.startsWith(`${id}/`)) return true
  if (id === 'library' && (route.startsWith('album/') || route.startsWith('artist/'))) return true
  if (id === 'playlists' && route.startsWith('playlist/')) return true
  return false
}

export function Sidebar(): React.JSX.Element {
  const route = useUI((s) => s.route)
  const navigate = useUI((s) => s.navigate)
  const collapsed = useUI((s) => s.sidebarCollapsed)
  const toggle = useUI((s) => s.toggleSidebar)
  const songs = useLibrary((s) => s.songs)
  const totalSeconds = songs.reduce((acc, s) => acc + (s.duration || 0), 0)

  return (
    <aside
      className={cn(
        'relative z-20 flex shrink-0 flex-col border-r border-white/[0.06] bg-[#070512]/55 backdrop-blur-2xl transition-[width] duration-300',
        collapsed ? 'w-[76px]' : 'w-[248px]'
      )}
    >
      {/* Brand */}
      <div className={cn('flex items-center gap-3 px-5 pb-5 pt-6', collapsed && 'justify-center px-0')}>
        <button onClick={() => navigate('home')} className="group relative shrink-0" title="Auralis — Home" aria-label="Auralis — Home">
          <div className="absolute -inset-2 rounded-2xl bg-[radial-gradient(circle,var(--accent-glow),transparent_70%)] opacity-0 blur-md transition-opacity duration-300 group-hover:opacity-70" />
          <Logo size={38} className="relative transition-transform duration-300 group-hover:scale-105" />
        </button>
        {!collapsed && (
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold leading-none tracking-[0.18em] text-white">AURALIS</p>
            <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.22em] text-white/60">Music, elevated</p>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {NAV.map((item) => {
          const active = isActive(route, item.id)
          return (
            <motion.button
              key={item.id}
              onClick={() => navigate(item.route)}
              whileHover={{ x: collapsed ? 0 : 3 }}
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 500, damping: 32 }}
              title={collapsed ? item.label : undefined}
              aria-label={collapsed ? item.label : undefined}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors duration-200',
                collapsed && 'justify-center px-0',
                active ? 'text-white' : 'text-white/65 hover:bg-white/[0.05] hover:text-white/90'
              )}
            >
              {active && (
                <motion.span
                  layoutId="nav-active"
                  className="absolute inset-0 rounded-xl border border-white/10"
                  style={{ background: 'linear-gradient(90deg, rgba(var(--accent-rgb), 0.28), rgba(var(--accent-rgb), 0.08))' }}
                  transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                >
                  <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[color:var(--accent)] shadow-[0_0_12px_var(--accent-glow)]" />
                </motion.span>
              )}
              <item.icon
                className={cn('relative h-[18px] w-[18px] shrink-0 transition-all duration-200', active ? 'text-[color:var(--accent)] drop-shadow-[0_0_8px_var(--accent-glow)]' : 'group-hover:scale-110')}
                strokeWidth={active ? 2.2 : 1.8}
              />
              {!collapsed && <span className="relative truncate">{item.label}</span>}
            </motion.button>
          )
        })}
      </nav>

      {/* Footer */}
      {!collapsed && (
        <div className="mx-4 mb-4 rounded-2xl border border-white/[0.07] bg-gradient-to-br from-white/[0.06] to-white/[0.01] p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-white/65">
            <span>Your library</span>
            <span className="tabular-nums text-white/60">{songs.length} tracks</span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.07]">
            <div className="h-full rounded-full accent-gradient" style={{ width: `${Math.min(100, Math.max(4, songs.length * 2))}%` }} />
          </div>
          <p className="mt-2 text-[11px] text-white/60">{formatLongDuration(totalSeconds)} of music</p>
        </div>
      )}

      <button
        onClick={toggle}
        className="mx-3 mb-4 flex items-center justify-center rounded-xl border border-white/[0.06] py-2 text-white/60 transition hover:border-white/15 hover:text-white/75"
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-pressed={collapsed}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cn('transition-transform duration-300', collapsed && 'rotate-180')}>
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M9 4v16" />
        </svg>
      </button>
    </aside>
  )
}
