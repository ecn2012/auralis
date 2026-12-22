import { create } from 'zustand'
import type { Account, AppInfo, DownloadItem, PlatformStatus, SyncStatus } from '@shared/types'

// ---------------- Auth ----------------

interface AuthState {
  account: Account | null
  loading: boolean
  load(): Promise<void>
  setAccount(account: Account | null): void
}

export const useAuth = create<AuthState>()((set) => ({
  account: null,
  loading: true,
  async load() {
    try {
      const account = await window.auralis.auth.current()
      set({ account, loading: false })
    } catch {
      set({ account: null, loading: false })
    }
  },
  setAccount(account) {
    set({ account, loading: false })
  }
}))

// ---------------- Platforms ----------------

interface PlatformState {
  platforms: PlatformStatus[]
  loading: boolean
  connecting: string | null
  refresh(): Promise<void>
}

let platformSubscribed = false

export const usePlatforms = create<PlatformState>()((set) => ({
  platforms: [],
  loading: true,
  connecting: null,
  async refresh() {
    try {
      const platforms = await window.auralis.platforms.list()
      set({ platforms, loading: false })
    } catch {
      set({ loading: false })
    }
  }
}))

export function initPlatformSubscriptions(): void {
  if (platformSubscribed) return
  platformSubscribed = true
  window.auralis.platforms.onChanged(() => void usePlatforms.getState().refresh())
  void usePlatforms.getState().refresh()
}

// ---------------- Downloads ----------------

interface DownloadState {
  items: DownloadItem[]
  loading: boolean
  refresh(): Promise<void>
}

let downloadSubscribed = false
let downloadTimer: NodeJS.Timeout | null = null

export const useDownloads = create<DownloadState>()((set) => ({
  items: [],
  loading: true,
  async refresh() {
    try {
      const items = await window.auralis.downloads.list()
      set({ items, loading: false })
    } catch {
      set({ loading: false })
    }
  }
}))

export function initDownloadSubscriptions(): void {
  if (downloadSubscribed) return
  downloadSubscribed = true
  window.auralis.downloads.onUpdate(() => {
    if (downloadTimer) return
    downloadTimer = setTimeout(() => {
      downloadTimer = null
      void useDownloads.getState().refresh()
    }, 120)
  })
  void useDownloads.getState().refresh()
}

// ---------------- Sync ----------------

interface SyncState {
  status: SyncStatus
  busy: boolean
  refresh(): Promise<void>
}

let syncSubscribed = false

export const useSync = create<SyncState>()((set) => ({
  status: { enabled: false, state: 'disabled', lastSyncAt: null, message: 'Cloud sync is turned off.' },
  busy: false,
  async refresh() {
    try {
      const status = await window.auralis.sync.status()
      set({ status })
    } catch {}
  }
}))

export function initSyncSubscriptions(onApplied: () => void): void {
  if (syncSubscribed) return
  syncSubscribed = true
  window.auralis.sync.onStatus((status) => useSync.setState({ status }))
  window.auralis.sync.onApplied(onApplied)
  void useSync.getState().refresh()
}

// ---------------- App info ----------------

interface AppInfoState {
  info: AppInfo | null
  load(): Promise<void>
}

export const useAppInfo = create<AppInfoState>()((set) => ({
  info: null,
  async load() {
    try {
      set({ info: await window.auralis.app.info() })
    } catch {}
  }
}))
