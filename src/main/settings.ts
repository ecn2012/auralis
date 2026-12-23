import { join } from 'node:path'
import type { Db } from './db'
import type { AppSettings } from '../shared/types'
import { EQ_PRESETS, normalizeBands } from '../shared/eq'

const SETTINGS_KEY = 'app'

export function defaultSettings(userDataDir: string): AppSettings {
  return {
    theme: 'midnight',
    accent: '#8b5cf6',
    animations: true,
    reducedMotion: 'system',
    crossfade: 0,
    gapless: true,
    volume: 0.8,
    eqEnabled: false,
    eqBands: [...EQ_PRESETS.Flat],
    eqPreset: 'Flat',
    customEqPresets: {},
    libraryFolders: [],
    autoScanFolders: true,
    autoScanOnStartup: true,
    downloadDir: join(userDataDir, '..', 'Auralis Downloads'),
    minimizeToTray: true,
    closeToTray: false,
    startMinimized: false,
    launchOnStartup: false,
    miniAlwaysOnTop: true,
    resumePlayback: true,
    lastTrackId: null,
    lastPosition: 0,
    globalShortcuts: true,
    syncEnabled: false,
    syncServerUrl: 'http://127.0.0.1:8787',
    showVisualizer: true,
    visualizerStyle: 'bars',
    autoFetchLyrics: true,
    autoCheckUpdates: true,
    activeProfileId: null
  }
}

export function loadSettings(db: Db, userDataDir: string): AppSettings {
  const defaults = defaultSettings(userDataDir)
  const row = db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [SETTINGS_KEY])
  if (!row) return defaults
  try {
    const parsed = JSON.parse(row.value) as Partial<AppSettings>
    const merged = { ...defaults, ...parsed }
    merged.eqBands = normalizeBands(merged.eqBands)
    if (!Array.isArray(merged.libraryFolders)) merged.libraryFolders = []
    if (typeof merged.customEqPresets !== 'object' || merged.customEqPresets === null) merged.customEqPresets = {}
    merged.volume = Math.max(0, Math.min(1, Number(merged.volume) || 0))
    return merged
  } catch {
    return defaults
  }
}

export function saveSettings(db: Db, settings: AppSettings): void {
  db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    SETTINGS_KEY,
    JSON.stringify(settings)
  ])
}

export class SettingStore {
  current: AppSettings
  constructor(
    private db: Db,
    private userDataDir: string
  ) {
    this.current = loadSettings(db, userDataDir)
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this.current = { ...this.current, ...patch }
    this.current.eqBands = normalizeBands(this.current.eqBands)
    this.current.volume = Math.max(0, Math.min(1, Number(this.current.volume) || 0))
    saveSettings(this.db, this.current)
    this.db.run('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
      'settings.updatedAt',
      String(Date.now())
    ])
    return this.current
  }

  setKey<K extends keyof AppSettings>(key: K, value: AppSettings[K]): AppSettings {
    return this.update({ [key]: value } as Partial<AppSettings>)
  }
}
