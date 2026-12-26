import { create } from 'zustand'
import type { PlaylistFolder, PlaylistWithSongs, Song } from '@shared/types'

export interface Toast {
  id: number
  message: string
  kind: 'info' | 'success' | 'error'
}

export interface ContextMenuState {
  x: number
  y: number
  song: Song
  playlistId?: number
}

export interface PlaylistFormState {
  mode: 'create' | 'rename' | 'folder'
  playlist?: PlaylistWithSongs
  folder?: PlaylistFolder
  songIds?: number[]
}

export interface ConfirmState {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => void | Promise<void>
}

interface UIState {
  route: string
  navigating: boolean
  navigate(route: string): void
  setRouteFromHash(): void

  scanProgress: { folder: string; phase: 'discovering' | 'importing' | 'done'; found: number; processed: number } | null
  setScanProgress(progress: { folder: string; phase: 'discovering' | 'importing' | 'done'; found: number; processed: number } | null): void

  toasts: Toast[]
  toast(message: string, kind?: Toast['kind']): void
  dismissToast(id: number): void

  queueOpen: boolean
  nowPlayingOpen: boolean
  searchOpen: boolean
  eqOpen: boolean
  shortcutsOpen: boolean
  sidebarCollapsed: boolean
  setPanel(panel: 'queueOpen' | 'nowPlayingOpen' | 'searchOpen' | 'eqOpen' | 'shortcutsOpen', value: boolean): void
  closeOverlays(): void
  toggleSidebar(): void

  contextMenu: ContextMenuState | null
  openContextMenu(state: ContextMenuState | null): void

  playlistForm: PlaylistFormState | null
  openPlaylistForm(state: PlaylistFormState | null): void

  playlistPicker: { songIds: number[]; title?: string } | null
  openPlaylistPicker(state: { songIds: number[]; title?: string } | null): void

  metadataSongId: number | null
  openMetadataEditor(songId: number | null): void
  lyricsEditorSongId: number | null
  openLyricsEditor(songId: number | null): void

  confirm: ConfirmState | null
  openConfirm(state: ConfirmState | null): void
}

let toastSeq = 1

function routeFromHash(): string {
  const raw = (window.location.hash || '').replace(/^#\/?/, '').trim()
  return raw || 'home'
}

export const useUI = create<UIState>()((set, get) => ({
  route: routeFromHash(),
  navigating: false,
  navigate(route) {
    const clean = route.replace(/^#?\/?/, '') || 'home'
    if (clean === get().route) return
    set({ navigating: true })
    window.location.hash = `#/${clean}`
    setTimeout(() => set({ navigating: false }), 450)
  },
  setRouteFromHash() {
    set({ route: routeFromHash() })
  },

  scanProgress: null,
  setScanProgress(progress) {
    set({ scanProgress: progress })
  },

  toasts: [],
  toast(message, kind = 'info') {
    const id = toastSeq++
    set({ toasts: [...get().toasts.slice(-3), { id, message, kind }] })
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 6000 : 3800)
  },
  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  },

  queueOpen: false,
  nowPlayingOpen: false,
  searchOpen: false,
  eqOpen: false,
  shortcutsOpen: false,
  sidebarCollapsed: false,
  setPanel(panel, value) {
    set({ [panel]: value } as Partial<UIState>)
  },
  closeOverlays() {
    set({ queueOpen: false, nowPlayingOpen: false, searchOpen: false, eqOpen: false, shortcutsOpen: false, contextMenu: null })
  },
  toggleSidebar() {
    set({ sidebarCollapsed: !get().sidebarCollapsed })
  },

  contextMenu: null,
  openContextMenu(state) {
    set({ contextMenu: state })
  },

  playlistForm: null,
  openPlaylistForm(state) {
    set({ playlistForm: state })
  },

  playlistPicker: null,
  openPlaylistPicker(state) {
    set({ playlistPicker: state })
  },

  metadataSongId: null,
  openMetadataEditor(songId) {
    set({ metadataSongId: songId })
  },
  lyricsEditorSongId: null,
  openLyricsEditor(songId) {
    set({ lyricsEditorSongId: songId })
  },

  confirm: null,
  openConfirm(state) {
    set({ confirm: state })
  }
}))
