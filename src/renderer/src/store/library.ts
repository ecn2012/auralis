import { create } from 'zustand'
import type { PlaylistWithSongs, Song } from '@shared/types'
import { usePlayer } from './player'

interface LibraryState {
  songs: Song[]
  playlists: PlaylistWithSongs[]
  loading: boolean
  initialized: boolean
  refresh(): Promise<void>
  refreshSongs(): Promise<void>
  refreshPlaylists(): Promise<void>
}

let refreshTimer: NodeJS.Timeout | null = null
let subscribed = false

function scheduleRefresh(): void {
  if (refreshTimer) return
  refreshTimer = setTimeout(() => {
    refreshTimer = null
    void useLibrary.getState().refresh()
  }, 120)
}

export const useLibrary = create<LibraryState>()((set, get) => ({
  songs: [],
  playlists: [],
  loading: true,
  initialized: false,

  async refresh() {
    try {
      const [songs, playlists] = await Promise.all([window.auralis.library.list(), window.auralis.playlists.list()])
      set({ songs, playlists, loading: false, initialized: true })
      const current = usePlayer.getState().current
      if (current) {
        const updated = songs.find((s) => s.id === current.id)
        if (updated && (updated.favorite !== current.favorite || updated.title !== current.title || updated.artist !== current.artist || updated.lyrics !== current.lyrics)) {
          usePlayer.getState().syncSong(updated)
        }
      }
    } catch (err) {
      console.error('[library] refresh failed', err)
      set({ loading: false, initialized: true })
    }
  },

  async refreshSongs() {
    const songs = await window.auralis.library.list()
    set({ songs })
  },

  async refreshPlaylists() {
    const playlists = await window.auralis.playlists.list()
    set({ playlists })
  }
}))

export function initLibrarySubscriptions(): void {
  if (subscribed) return
  subscribed = true
  window.auralis.library.onChanged(scheduleRefresh)
  window.auralis.playlists.onChanged(scheduleRefresh)
  window.addEventListener('focus', scheduleRefresh)
  void useLibrary.getState().refresh()
}

export function getSongById(id: number | null | undefined): Song | undefined {
  if (!id) return undefined
  return useLibrary.getState().songs.find((s) => s.id === id)
}
