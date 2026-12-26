import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { UploadCloud } from 'lucide-react'
import { isAudioFile } from '@shared/url-detect'
import { effectiveShortcuts, matchShortcut } from '@shared/shortcuts'
import { retimeLine } from '@shared/lrc'
import type { Song } from '@shared/types'
import { useUI } from './store/ui'
import { computeMotionReduced, useSettings } from './store/settings'
import { initLibrarySubscriptions, useLibrary } from './store/library'
import { usePlayer } from './store/player'
import {
  initDownloadSubscriptions,
  initPlatformSubscriptions,
  initSyncSubscriptions,
  initUpdateSubscriptions,
  useAppInfo,
  useAuth,
  useDownloads,
  usePlatforms
} from './store/features'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { PlayerBar } from './components/PlayerBar'
import { Splash } from './components/Splash'
import { Toasts } from './components/Toasts'
import { NowPlaying } from './components/NowPlaying'
import { QueuePanel } from './components/QueuePanel'
import { SearchOverlay } from './components/SearchOverlay'
import { Overlays } from './components/Overlays'
import { EqualizerModal } from './components/Equalizer'
import { MiniPlayer } from './components/MiniPlayer'
import { HomePage } from './pages/Home'
import { DiscoverPage } from './pages/Discover'
import { LibraryPage } from './pages/Library'
import { LocalMusicPage } from './pages/LocalMusic'
import { OnlineMusicPage } from './pages/OnlineMusic'
import { ImportMusicPage } from './pages/ImportMusic'
import { PlatformsPage } from './pages/Platforms'
import { DownloadsPage } from './pages/Downloads'
import { PlaylistsPage } from './pages/Playlists'
import { PlaylistDetailPage } from './pages/PlaylistDetail'
import { FavoritesPage } from './pages/Favourites'
import { HistoryPage } from './pages/History'
import { ProfilePage } from './pages/Profile'
import { SettingsPage } from './pages/Settings'
import { AlbumDetailPage, ArtistDetailPage } from './pages/CollectionDetail'
import { coverSrc } from './lib/utils'

function renderRoute(route: string): { key: string; element: React.ReactNode } {
  const [head, ...rest] = route.split('/')
  const param = decodeURIComponent(rest.join('/') || '')
  switch (head) {
    case 'home':
      return { key: 'home', element: <HomePage /> }
    case 'discover':
      return { key: 'discover', element: <DiscoverPage /> }
    case 'library':
      return { key: 'library', element: <LibraryPage /> }
    case 'local':
      return { key: 'local', element: <LocalMusicPage /> }
    case 'online':
      return { key: 'online', element: <OnlineMusicPage /> }
    case 'import':
      return { key: 'import', element: <ImportMusicPage /> }
    case 'platforms':
      return { key: 'platforms', element: <PlatformsPage /> }
    case 'downloads':
      return { key: 'downloads', element: <DownloadsPage /> }
    case 'playlists':
      return { key: 'playlists', element: <PlaylistsPage /> }
    case 'playlist':
      return { key: `playlist-${param}`, element: <PlaylistDetailPage id={Number(param) || -1} /> }
    case 'favorites':
      return { key: 'favorites', element: <FavoritesPage /> }
    case 'history':
      return { key: 'history', element: <HistoryPage /> }
    case 'profile':
      return { key: 'profile', element: <ProfilePage /> }
    case 'settings':
      return { key: 'settings', element: <SettingsPage /> }
    case 'album':
      return { key: `album-${param}`, element: <AlbumDetailPage albumKey={param} /> }
    case 'artist':
      return { key: `artist-${param}`, element: <ArtistDetailPage artistName={param} /> }
    default:
      return { key: 'home', element: <HomePage /> }
  }
}

function BootSkeleton(): React.JSX.Element {
  return (
    <div className="space-y-6 pt-2">
      <div className="h-48 skeleton rounded-[28px]" />
      <div className="flex gap-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="w-[168px] shrink-0">
            <div className="skeleton aspect-square w-full rounded-2xl" />
            <div className="skeleton mt-3 h-3.5 w-3/4 rounded" />
            <div className="skeleton mt-2 h-3 w-1/2 rounded" />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="skeleton h-12 w-full rounded-xl" />
        ))}
      </div>
    </div>
  )
}

// Songs already looked up online in this session (avoids repeated requests on replay).
const attemptedLyricFetches = new Set<number>()
let updateToastShownFor: string | null = null

export default function App(): React.JSX.Element {
  const isMini = useMemo(() => (window.location.hash || '').replace(/^#\/?/, '').trim() === 'mini', [])
  const [showSplash, setShowSplash] = useState(true)
  const [booted, setBooted] = useState(false)
  const [dragging, setDragging] = useState(false)
  const reduceMotion = useSettings((s) => computeMotionReduced(s.settings))
  const route = useUI((s) => s.route)
  const current = usePlayer((s) => s.current)
  const isPlaying = usePlayer((s) => s.isPlaying)
  const lyricLookupId = usePlayer((s) => (s.current && s.current.source === 'local' && !s.current.lyrics ? s.current.id : null))

  // ---------- Initialisation (main window only) ----------
  useEffect(() => {
    if (isMini) return
    let cancelled = false
    const init = async (): Promise<void> => {
      try {
        await useSettings.getState().load()
      } catch (err) {
        console.error('[app] settings load failed', err)
      }
      initLibrarySubscriptions()
      void useAuth.getState().load()
      initPlatformSubscriptions()
      initDownloadSubscriptions()
      initSyncSubscriptions(() => {
        void useSettings.getState().load()
        void useLibrary.getState().refresh()
        useUI.getState().toast('Synced changes from your other devices.', 'info')
      })
      initUpdateSubscriptions((status) => {
        if (updateToastShownFor === status.latestVersion) return
        updateToastShownFor = status.latestVersion
        useUI.getState().toast(`Auralis ${status.latestVersion} is available. Open Settings → About to get it.`, 'info')
      })
      void window.auralis.updates.status().then((status) => {
        if (status?.available && updateToastShownFor !== status.latestVersion) {
          updateToastShownFor = status.latestVersion
          useUI.getState().toast(`Auralis ${status.latestVersion} is available. Open Settings → About to get it.`, 'info')
        }
      }).catch(() => {})
      void useAppInfo.getState().load()
      await useLibrary.getState().refresh()
      if (cancelled) return
      const settings = useSettings.getState().settings
      if (settings) usePlayer.getState().restoreSession(useLibrary.getState().songs, settings)
      setBooted(true)
    }
    void init()
    return () => {
      cancelled = true
    }
  }, [isMini])

  // ---------- Hash routing ----------
  useEffect(() => {
    if (isMini) return
    const onHash = (): void => useUI.getState().setRouteFromHash()
    window.addEventListener('hashchange', onHash)
    onHash()
    return () => window.removeEventListener('hashchange', onHash)
  }, [isMini])

  // ---------- Mini player commands from the mini window / tray / media keys ----------
  useEffect(() => {
    if (isMini) return
    const off = window.auralis.mini.onCommand((cmd) => {
      const p = usePlayer.getState()
      try {
        switch (cmd.type) {
          case 'toggle':
            p.toggle()
            break
          case 'play':
            p.play()
            break
          case 'pause':
            p.pause()
            break
          case 'next':
            p.next()
            break
          case 'prev':
            p.prev()
            break
          case 'seek':
            p.seek(Number(cmd.time) || 0)
            break
          case 'volume':
            p.setVolume(Number(cmd.value) || 0)
            break
          case 'shuffle':
            p.toggleShuffle()
            break
          case 'repeat':
            p.cycleRepeat()
            break
          case 'favorite': {
            const c = p.current
            if (c) void window.auralis.library.setFavorite(c.id, !c.favorite)
            break
          }
        }
      } catch (err) {
        console.warn('[app] player command failed', err)
      }
    })
    return off
  }, [isMini])

  // ---------- Auto-fetch lyrics when a local song without lyrics starts ----------
  useEffect(() => {
    if (isMini || !lyricLookupId) return
    if (attemptedLyricFetches.has(lyricLookupId)) return
    if (!useSettings.getState().settings?.autoFetchLyrics) return
    attemptedLyricFetches.add(lyricLookupId)
    let cancelled = false
    void window.auralis.lyrics
      .fetch(lyricLookupId)
      .then((updated) => {
        if (!cancelled && updated?.lyrics) usePlayer.getState().syncSong(updated)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [lyricLookupId, isMini])

  // ---------- Report player state to the mini player window ----------
  // Throttled: only meaningful changes are sent at once, progress at most once per second.
  useEffect(() => {
    if (isMini) return
    let lastKey = ''
    let lastSentAt = 0
    const send = (force: boolean): void => {
      const st = usePlayer.getState()
      const key = JSON.stringify([st.current?.id ?? null, st.isPlaying, st.shuffle, st.repeat, st.volume, st.muted, !!st.current?.favorite])
      const now = Date.now()
      if (!force && key === lastKey && now - lastSentAt < 950) return
      lastKey = key
      lastSentAt = now
      window.auralis.mini.reportState({
        song: st.current,
        isPlaying: st.isPlaying,
        currentTime: st.currentTime,
        duration: st.duration,
        shuffle: st.shuffle,
        repeat: st.repeat,
        volume: st.volume,
        muted: st.muted,
        favorite: !!st.current?.favorite
      })
    }
    send(true)
    const unsubscribe = usePlayer.subscribe(() => send(false))
    const timer = setInterval(() => {
      if (usePlayer.getState().isPlaying) send(false)
    }, 1000)
    return () => {
      unsubscribe()
      clearInterval(timer)
    }
  }, [isMini])

  // ---------- Library scan progress (background scans started from Local Music or at startup) ----------
  useEffect(() => {
    if (isMini) return
    const off = window.auralis.library.onScanProgress((progress) => {
      if (progress.phase === 'done') {
        useUI.getState().setScanProgress(null)
      } else {
        useUI.getState().setScanProgress({ folder: progress.folder, phase: progress.phase, found: progress.found, processed: progress.processed })
      }
    })
    return off
  }, [isMini])

  // ---------- Sleep timer tick ----------
  useEffect(() => {
    if (isMini) return
    const timer = setInterval(() => usePlayer.getState().tickSleep(), 1000)
    return () => clearInterval(timer)
  }, [isMini])

  // ---------- Media Session integration (Windows system media controls) ----------
  useEffect(() => {
    if (isMini || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    try {
      ms.setActionHandler('play', () => usePlayer.getState().play())
      ms.setActionHandler('pause', () => usePlayer.getState().pause())
      ms.setActionHandler('previoustrack', () => usePlayer.getState().prev())
      ms.setActionHandler('nexttrack', () => usePlayer.getState().next())
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') usePlayer.getState().seek(details.seekTime)
      })
    } catch {}
    return () => {
      // Remove the handlers as well as the metadata so no stale handler outlives the window.
      try {
        ms.setActionHandler('play', null)
        ms.setActionHandler('pause', null)
        ms.setActionHandler('previoustrack', null)
        ms.setActionHandler('nexttrack', null)
        ms.setActionHandler('seekto', null)
      } catch {}
      try {
        ms.metadata = null
      } catch {}
    }
  }, [isMini])

  useEffect(() => {
    if (isMini || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    try {
      if (current) {
        const art = coverSrc(current)
        ms.metadata = new MediaMetadata({
          title: current.title,
          artist: current.artist,
          album: current.album || 'Auralis',
          artwork: art ? [{ src: art, sizes: '512x512' }] : []
        })
      } else {
        ms.metadata = null
      }
      ms.playbackState = isPlaying ? 'playing' : 'paused'
    } catch {}
  }, [current, isPlaying, isMini])

  // ---------- Keyboard shortcuts ----------
  // The key combinations are configurable (Settings → Keyboard Shortcuts). Text fields keep their keys.
  useEffect(() => {
    if (isMini) return
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      const ui = useUI.getState()
      const p = usePlayer.getState()
      if (e.key === 'Escape') {
        if (ui.contextMenu) ui.openContextMenu(null)
        else if (ui.searchOpen || ui.queueOpen || ui.nowPlayingOpen || ui.eqOpen || ui.shortcutsOpen) ui.closeOverlays()
        return
      }
      if (typing) return
      const action = matchShortcut(e, useSettings.getState().settings?.shortcuts || {})
      if (!action) return
      e.preventDefault()
      const settings = useSettings.getState().settings
      switch (action) {
        case 'toggle':
          p.toggle()
          break
        case 'next':
          p.next()
          break
        case 'prev':
          p.prev()
          break
        case 'volumeUp':
          p.adjustVolume(0.05)
          break
        case 'volumeDown':
          p.adjustVolume(-0.05)
          break
        case 'mute':
          p.toggleMute()
          break
        case 'shuffle':
          p.toggleShuffle()
          break
        case 'repeat':
          p.cycleRepeat()
          break
        case 'queue':
          ui.setPanel('queueOpen', !ui.queueOpen)
          break
        case 'nowPlaying':
          ui.setPanel('nowPlayingOpen', !ui.nowPlayingOpen)
          break
        case 'equalizer':
          ui.setPanel('eqOpen', !ui.eqOpen)
          break
        case 'visualizer':
          if (!settings) break
          void useSettings.getState().update({ showVisualizer: !settings.showVisualizer })
          ui.toast(settings.showVisualizer ? 'Visualiser hidden.' : 'Visualiser shown.', 'info')
          break
        case 'shortcuts':
          ui.setPanel('shortcutsOpen', !ui.shortcutsOpen)
          break
        case 'favorite': {
          const c = p.current
          if (c) void window.auralis.library.setFavorite(c.id, !c.favorite)
          break
        }
        case 'search':
          ui.setPanel('searchOpen', true)
          break
        case 'settings':
          ui.navigate('settings')
          break
        case 'importFiles':
          void window.auralis.library.importFiles().then((res) => {
            if (res) ui.toast(res.added ? 'Imported ' + res.added + ' tracks.' : 'No new tracks were added.', res.added ? 'success' : 'info')
          })
          break
        case 'importFolder':
          void window.auralis.library.importFolder().then((res) => {
            if (res) ui.toast(res.added ? 'Imported ' + res.added + ' tracks from the folder.' : 'No new tracks found in that folder.', res.added ? 'success' : 'info')
          })
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMini])

  // ---------- Drag & drop import ----------
  useEffect(() => {
    if (isMini) return
    let depth = 0
    const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types || []).includes('Files')

    const onEnter = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth++
      setDragging(true)
    }
    const onOver = (e: DragEvent): void => {
      if (hasFiles(e)) e.preventDefault()
    }
    const onLeave = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const onDrop = async (e: DragEvent): Promise<void> => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      const files = Array.from(e.dataTransfer?.files || [])
      if (!files.length) return
      const ui = useUI.getState()
      const paths = files.map((f) => window.auralis.app.pathForFile(f)).filter(Boolean)
      if (!paths.length) {
        ui.toast('Could not read the dropped files.', 'error')
        return
      }
      const audio = paths.filter((p) => isAudioFile(p))
      const others = paths.filter((p) => !isAudioFile(p))
      try {
        let added = 0
        let errors = 0
        if (audio.length) {
          const res = await window.auralis.library.importFiles(audio)
          if (res) {
            added += res.added
            errors += res.errors.length
          }
        }
        for (const folder of others) {
          const res = await window.auralis.library.importFolder(folder)
          if (res) {
            added += res.added
            errors += res.errors.length
          }
        }
        if (added > 0) ui.toast(`Imported ${added} track${added === 1 ? '' : 's'} from the drop.`, 'success')
        else if (errors > 0) ui.toast('Some dropped items could not be imported.', 'error')
        else ui.toast('No new audio files found in the drop.', 'info')
      } catch (err) {
        ui.toast((err as Error).message || 'Import failed.', 'error')
      }
    }

    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [isMini])

  // ---------- Automated test hooks (used by the smoke-test harness) ----------
  useEffect(() => {
    if (isMini) return
    const api = {
      go: (r: string): void => useUI.getState().navigate(r),
      playSong: (id: number): void => {
        const song = useLibrary.getState().songs.find((s) => s.id === id)
        if (song) usePlayer.getState().playSong(song)
      },
      playQueue: (ids: number[], startIndex = 0): void => {
        const songs = ids.map((id) => useLibrary.getState().songs.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s)
        if (songs.length) usePlayer.getState().playQueue(songs, startIndex)
      },
      playerState: (): Record<string, unknown> => {
        const st = usePlayer.getState()
        return {
          isPlaying: st.isPlaying,
          currentTime: st.currentTime,
          duration: st.duration,
          volume: st.volume,
          muted: st.muted,
          outputDevice: st.outputDevice,
          shuffle: st.shuffle,
          repeat: st.repeat,
          error: st.error,
          crossfading: st.crossfading,
          queue: st.queue.map((s) => ({ id: s.id, title: s.title })),
          queueIndex: st.index,
          song: st.current ? { id: st.current.id, title: st.current.title } : null
        }
      },
      pause: (): void => usePlayer.getState().pause(),
      seek: (t: number): void => usePlayer.getState().seek(t),
      setVolume: (v: number): void => usePlayer.getState().setVolume(v),
      toggleMute: (): void => usePlayer.getState().toggleMute(),
      adjustVolume: (delta: number): void => usePlayer.getState().adjustVolume(delta),
      setOutputDevice: (id: string): Promise<boolean> => usePlayer.getState().setOutputDevice(id),
      shortcuts: (): Record<string, string> => effectiveShortcuts(useSettings.getState().settings?.shortcuts || {}),
      openShortcuts: (): void => useUI.setState({ shortcutsOpen: true }),
      retimeLyric: async (songId: number, lineIndex: number, time: number): Promise<Song | null> => {
        await useLibrary.getState().refresh()
        const song = useLibrary.getState().songs.find((x) => x.id === songId)
        if (!song?.lyrics) return null
        const next = retimeLine(song.lyrics, lineIndex, time)
        if (!next) return null
        const updated = await window.auralis.lyrics.save(song.id, next, true)
        if (updated) usePlayer.getState().syncSong(updated)
        return updated
      },
      next: (): void => usePlayer.getState().next(),
      prev: (): void => usePlayer.getState().prev(),
      toggleShuffle: (): void => usePlayer.getState().toggleShuffle(),
      cycleRepeat: (): void => usePlayer.getState().cycleRepeat(),
      addToQueue: (id: number, playNext = false): void => {
        const song = useLibrary.getState().songs.find((s) => s.id === id)
        if (song) usePlayer.getState().addToQueue(song, playNext)
      },
      removeFromQueue: (i: number): void => usePlayer.getState().removeFromQueue(i),
      reorderQueue: (from: number, to: number): void => usePlayer.getState().reorderQueue(from, to),
      clearQueue: (): void => usePlayer.getState().clearQueue(),
      jumpTo: (i: number): void => usePlayer.getState().jumpTo(i),
      saveQueueAsPlaylist: (name?: string): Promise<void> => usePlayer.getState().saveQueueAsPlaylist(name),
      restoreRecentQueue: (index: number): Promise<void> => {
        const entry = (useSettings.getState().settings?.recentQueues || [])[index]
        return entry ? usePlayer.getState().restoreRecentQueue(entry) : Promise.resolve()
      },
      openNowPlaying: (): void => useUI.setState({ nowPlayingOpen: true }),
      closeOverlays: (): void => useUI.getState().closeOverlays(),
      reloadAll: async (): Promise<void> => {
        await useSettings.getState().load()
        await Promise.all([useLibrary.getState().refresh(), usePlatforms.getState().refresh(), useDownloads.getState().refresh(), useAuth.getState().load()])
      }
    }
    ;(window as unknown as { __auralis: typeof api }).__auralis = api
  }, [isMini])

  if (isMini) return <MiniPlayer />

  const { key, element } = renderRoute(route)

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'never'}>
      <AnimatePresence>{showSplash && <Splash onDone={() => setShowSplash(false)} />}</AnimatePresence>

      <div className="relative flex h-full flex-col overflow-hidden">
        <div className="app-bg" />
        <div className="relative z-10 flex min-h-0 flex-1">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <TitleBar />
            <main className="relative min-h-0 flex-1 overflow-y-auto px-8 pb-4">
              {!booted ? (
                <BootSkeleton />
              ) : (
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={key}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {element}
                  </motion.div>
                </AnimatePresence>
              )}
            </main>
          </div>
        </div>
        <PlayerBar />
      </div>

      <NowPlaying />
      <QueuePanel />
      <SearchOverlay />
      <Overlays />
      <EqualizerModal />
      <Toasts />

      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-0 z-[110] flex items-center justify-center bg-[#05030c]/80 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.94 }}
              animate={{ scale: 1 }}
              className="flex flex-col items-center gap-3 rounded-[32px] border-2 border-dashed border-[color:var(--accent)]/70 bg-[color:var(--accent-soft)] px-16 py-12 text-center"
            >
              <UploadCloud className="h-12 w-12 text-[color:var(--accent)]" />
              <p className="font-display text-2xl font-semibold text-white">Drop to import</p>
              <p className="text-sm text-white/55">Audio files and folders are added to your library. Nothing is uploaded.</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
