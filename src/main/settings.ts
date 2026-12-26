import { join } from 'node:path'
import type { Db } from './db'
import type { AppSettings } from '../shared/types'
import { EQ_PRESETS, normalizeBands } from '../shared/eq'
import { CROSSFADE_DEFAULT, isCrossfadeDuration, normalizeCrossfade } from '../shared/crossfade'
import { sanitizeRecentQueues } from '../shared/queue'
import { sanitizeShortcuts } from '../shared/shortcuts'
import { isVisualizerStyle } from '../shared/player-extra'

const SETTINGS_KEY = 'app'

const THEMES: AppSettings['theme'][] = ['midnight', 'violet', 'ocean', 'ember']
const REDUCED_MOTION: AppSettings['reducedMotion'][] = ['system', 'on', 'off']
const HEX_COLOR = /^#[0-9a-f]{6}$/i

export function defaultSettings(userDataDir: string): AppSettings {
  return {
    theme: 'midnight',
    accent: '#8b5cf6',
    animations: true,
    reducedMotion: 'system',
    crossfade: CROSSFADE_DEFAULT,
    gapless: true,
    recentQueues: [],
    volume: 0.8,
    muted: false,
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
    audioOutput: 'default',
    shortcuts: sanitizeShortcuts({}),
    showRemainingTime: false,
    backupDir: join(userDataDir, '..', 'Auralis Backups'),
    backupIncludeMusic: false,
    autoFetchLyrics: true,
    autoCheckUpdates: true,
    activeProfileId: null
  }
}

/**
 * Returns a valid AppSettings object. Missing or invalid values fall back to defaults,
 * so a corrupted or hand-edited settings row can never break the app.
 */
export function sanitizeSettings(input: unknown, userDataDir: string): AppSettings {
  const defaults = defaultSettings(userDataDir)
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return defaults
  const raw = input as Record<string, unknown>
  const merged = { ...defaults, ...raw } as AppSettings

  if (!THEMES.includes(merged.theme)) merged.theme = defaults.theme
  if (typeof merged.accent !== 'string' || !HEX_COLOR.test(merged.accent)) merged.accent = defaults.accent
  const boolKeys: Array<keyof AppSettings> = [
    'animations', 'eqEnabled', 'muted', 'gapless', 'showVisualizer', 'autoFetchLyrics', 'autoCheckUpdates',
    'minimizeToTray', 'closeToTray', 'startMinimized', 'launchOnStartup', 'miniAlwaysOnTop',
    'resumePlayback', 'globalShortcuts', 'syncEnabled', 'autoScanFolders', 'autoScanOnStartup', 'showRemainingTime', 'backupIncludeMusic'
  ]
  for (const key of boolKeys) {
    if (typeof merged[key] !== 'boolean') (merged as unknown as Record<string, unknown>)[key] = defaults[key]
  }
  if (!REDUCED_MOTION.includes(merged.reducedMotion)) merged.reducedMotion = defaults.reducedMotion
  if (!isVisualizerStyle(merged.visualizerStyle)) merged.visualizerStyle = defaults.visualizerStyle
  if (typeof merged.audioOutput !== 'string' || !merged.audioOutput || merged.audioOutput.length > 512) merged.audioOutput = defaults.audioOutput
  if (typeof merged.backupDir !== 'string' || !merged.backupDir || merged.backupDir.length > 1024) merged.backupDir = defaults.backupDir
  merged.shortcuts = sanitizeShortcuts(merged.shortcuts)

  merged.eqBands = normalizeBands(merged.eqBands)
  if (!Array.isArray(merged.libraryFolders)) merged.libraryFolders = []
  else merged.libraryFolders = merged.libraryFolders.filter((f): f is string => typeof f === 'string' && f.length > 0)
  if (typeof merged.customEqPresets !== 'object' || merged.customEqPresets === null || Array.isArray(merged.customEqPresets)) {
    merged.customEqPresets = {}
  } else {
    const clean: Record<string, number[]> = {}
    for (const [name, bands] of Object.entries(merged.customEqPresets)) {
      if (Array.isArray(bands)) clean[name] = normalizeBands(bands)
    }
    merged.customEqPresets = clean
  }
  if (typeof merged.eqPreset !== 'string' || !merged.eqPreset) merged.eqPreset = defaults.eqPreset
  if (typeof merged.downloadDir !== 'string' || !merged.downloadDir) merged.downloadDir = defaults.downloadDir
  if (typeof merged.syncServerUrl !== 'string' || !merged.syncServerUrl) merged.syncServerUrl = defaults.syncServerUrl

  const volume = Number(merged.volume)
  merged.volume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : defaults.volume
  merged.lastTrackId = typeof merged.lastTrackId === 'number' && Number.isFinite(merged.lastTrackId) ? merged.lastTrackId : null
  merged.lastPosition = Number.isFinite(Number(merged.lastPosition)) ? Math.max(0, Number(merged.lastPosition)) : 0
  merged.activeProfileId = typeof merged.activeProfileId === 'number' && Number.isFinite(merged.activeProfileId) ? merged.activeProfileId : null
  merged.crossfade = normalizeCrossfade(merged.crossfade)
  merged.recentQueues = sanitizeRecentQueues(merged.recentQueues)

  return merged
}

export function loadSettings(db: Db, userDataDir: string): AppSettings {
  const defaults = defaultSettings(userDataDir)
  let row: { value: string } | undefined
  try {
    row = db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [SETTINGS_KEY])
  } catch (err) {
    console.error('[settings] could not read settings', err)
    return defaults
  }
  if (!row) return defaults
  try {
    return sanitizeSettings(JSON.parse(row.value), userDataDir)
  } catch {
    console.warn('[settings] stored settings are not valid JSON, using defaults')
    return defaults
  }
}

export function saveSettings(db: Db, settings: AppSettings): void {
  db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    SETTINGS_KEY,
    JSON.stringify(settings)
  ])
}

/**
 * Merge patch into current, then validate the result.
 * A value that is invalid in the patch (wrong type, unknown theme, out-of-range number)
 * keeps the previous good value instead of resetting to the default.
 */
export function mergeAndSanitize(current: AppSettings, patch: Partial<AppSettings>, userDataDir: string): AppSettings {
  const candidate: Record<string, unknown> = { ...current }
  const validTypes: Partial<Record<keyof AppSettings, 'string' | 'boolean' | 'number' | 'object'>> = {
    theme: 'string', accent: 'string', animations: 'boolean', reducedMotion: 'string', crossfade: 'number',
    recentQueues: 'object',
    gapless: 'boolean', volume: 'number', muted: 'boolean', eqEnabled: 'boolean', eqBands: 'object', eqPreset: 'string',
    customEqPresets: 'object', libraryFolders: 'object', autoScanFolders: 'boolean', autoScanOnStartup: 'boolean',
    downloadDir: 'string', minimizeToTray: 'boolean', closeToTray: 'boolean', startMinimized: 'boolean',
    launchOnStartup: 'boolean', miniAlwaysOnTop: 'boolean', resumePlayback: 'boolean', lastTrackId: 'number',
    lastPosition: 'number', globalShortcuts: 'boolean', syncEnabled: 'boolean', syncServerUrl: 'string',
    showVisualizer: 'boolean', visualizerStyle: 'string', audioOutput: 'string', shortcuts: 'object', showRemainingTime: 'boolean',
    backupDir: 'string', backupIncludeMusic: 'boolean',
    autoFetchLyrics: 'boolean', autoCheckUpdates: 'boolean', activeProfileId: 'number'
  }
  for (const [key, value] of Object.entries(patch || {})) {
    const expected = validTypes[key as keyof AppSettings]
    if (!expected) continue
    if (value === null && (key === 'lastTrackId' || key === 'activeProfileId')) {
      candidate[key] = null
      continue
    }
    if (key === 'lastTrackId' || key === 'activeProfileId') {
      candidate[key] = typeof value === 'number' && Number.isFinite(value) ? value : current[key as keyof AppSettings]
      continue
    }
    if (typeof value !== expected) continue
    if (expected === 'number' && !Number.isFinite(value as number)) continue
    candidate[key] = value
  }
  const sanitized = sanitizeSettings(candidate, userDataDir)
  // Domain values that validate to a default but were invalid in the patch: keep the previous value.
  const patchObj = (patch || {}) as Record<string, unknown>
  if (patchObj.theme !== undefined && !THEMES.includes(patchObj.theme as AppSettings['theme'])) sanitized.theme = current.theme
  if (patchObj.accent !== undefined && (typeof patchObj.accent !== 'string' || !HEX_COLOR.test(patchObj.accent))) sanitized.accent = current.accent
  if (patchObj.reducedMotion !== undefined && !REDUCED_MOTION.includes(patchObj.reducedMotion as AppSettings['reducedMotion'])) sanitized.reducedMotion = current.reducedMotion
  if (patchObj.visualizerStyle !== undefined && !isVisualizerStyle(patchObj.visualizerStyle)) sanitized.visualizerStyle = current.visualizerStyle
  if (patchObj.audioOutput !== undefined && (typeof patchObj.audioOutput !== 'string' || !patchObj.audioOutput || patchObj.audioOutput.length > 512)) sanitized.audioOutput = current.audioOutput
  if (patchObj.backupDir !== undefined && (typeof patchObj.backupDir !== 'string' || !patchObj.backupDir || patchObj.backupDir.length > 1024)) sanitized.backupDir = current.backupDir
  if (patchObj.volume !== undefined && (typeof patchObj.volume !== 'number' || !Number.isFinite(patchObj.volume))) sanitized.volume = current.volume
  if (patchObj.crossfade !== undefined && !isCrossfadeDuration(patchObj.crossfade)) sanitized.crossfade = current.crossfade
  return sanitized
}

export class SettingStore {
  current: AppSettings
  constructor(
    private db: Db,
    private userDataDir: string
  ) {
    this.current = loadSettings(db, userDataDir)
  }

  /** Merges and validates the patch, so an invalid value never corrupts stored settings. */
  update(patch: Partial<AppSettings>): AppSettings {
    this.current = mergeAndSanitize(this.current, patch, this.userDataDir)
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

  /** Validates settings from a backup and keeps this PC's backup folder, option and signed-in profile. */
  restoreValues(raw: unknown): AppSettings {
    const input = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
    input.backupDir = this.current.backupDir
    input.backupIncludeMusic = this.current.backupIncludeMusic
    // Accounts are local to each installation and are never part of a backup.
    input.activeProfileId = this.current.activeProfileId
    return sanitizeSettings(input, this.userDataDir)
  }

  /** Uses settings that were already saved to the database (for example after a restore). */
  adopt(settings: AppSettings): void {
    this.current = settings
  }
}
