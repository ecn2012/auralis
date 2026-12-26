import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb, type Db } from '../src/main/db'
import { SettingStore, defaultSettings, loadSettings, sanitizeSettings } from '../src/main/settings'
import { EQ_PRESETS } from '../src/shared/eq'

let dir = ''
let db: Db | null = null
const musicDir = join(tmpdir(), 'auralis-settings-music')

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'auralis-settings-test-'))
  db = await openDb(join(dir, 'settings.db'))
})

afterAll(() => {
  db?.close()
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {}
})

describe('settings persistence and validation', () => {
  it('returns defaults when nothing is stored', () => {
    const loaded = loadSettings(db!, musicDir)
    expect(loaded).toEqual(defaultSettings(musicDir))
    expect(loaded.theme).toBe('midnight')
    expect(loaded.volume).toBe(0.8)
  })

  it('saves and reloads preferences across a restart', () => {
    const store = new SettingStore(db!, musicDir)
    store.update({
      theme: 'ember',
      accent: '#22d3ee',
      volume: 0.42,
      eqEnabled: true,
      eqBands: [4, 3, 2, 1, 0, -1, -2, -3, -4, -5],
      eqPreset: 'Bass Boost',
      customEqPresets: { Studio: [1, 1, 1, 0, 0, 0, 0, 0, 0, 1] },
      gapless: false,
      showVisualizer: false,
      visualizerStyle: 'wave',
      minimizedToTray: undefined as never,
      libraryFolders: ['C:/Music'],
      autoFetchLyrics: false,
      reducedMotion: 'on',
      miniAlwaysOnTop: false
    })
    const reloaded = loadSettings(db!, musicDir)
    expect(reloaded.theme).toBe('ember')
    expect(reloaded.accent).toBe('#22d3ee')
    expect(reloaded.volume).toBeCloseTo(0.42)
    expect(reloaded.eqEnabled).toBe(true)
    expect(reloaded.eqBands).toEqual([4, 3, 2, 1, 0, -1, -2, -3, -4, -5])
    expect(reloaded.eqPreset).toBe('Bass Boost')
    expect(reloaded.customEqPresets.Studio).toEqual([1, 1, 1, 0, 0, 0, 0, 0, 0, 1])
    expect(reloaded.gapless).toBe(false)
    expect(reloaded.showVisualizer).toBe(false)
    expect(reloaded.visualizerStyle).toBe('wave')
    expect(reloaded.libraryFolders).toEqual(['C:/Music'])
    expect(reloaded.autoFetchLyrics).toBe(false)
    expect(reloaded.reducedMotion).toBe('on')
    expect(reloaded.miniAlwaysOnTop).toBe(false)
  })

  it('replaces invalid stored values with safe defaults', () => {
    const clean = sanitizeSettings(
      {
        theme: 'neon',
        accent: 'not-a-colour',
        volume: 99,
        reducedMotion: 'sometimes',
        visualizerStyle: 'spiral',
        eqBands: ['a', 3, null],
        libraryFolders: ['C:/Music', 5, ''],
        customEqPresets: { Bad: 'x', Good: [1, 2, 3] },
        animations: 'yes',
        lastTrackId: 'abc'
      },
      musicDir
    )
    const d = defaultSettings(musicDir)
    expect(clean.theme).toBe(d.theme)
    expect(clean.accent).toBe(d.accent)
    expect(clean.volume).toBe(1)
    expect(clean.reducedMotion).toBe('system')
    expect(clean.visualizerStyle).toBe('bars')
    expect(clean.eqBands.length).toBe(EQ_PRESETS.Flat.length)
    expect(clean.libraryFolders).toEqual(['C:/Music'])
    expect(clean.customEqPresets.Bad).toBeUndefined()
    expect(clean.customEqPresets.Good.length).toBe(EQ_PRESETS.Flat.length)
    expect(clean.animations).toBe(true)
    expect(clean.lastTrackId).toBeNull()
  })

  it('survives corrupted JSON in the settings row', () => {
    db!.run("INSERT INTO settings (key, value) VALUES ('app', '{broken') ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    expect(loadSettings(db!, musicDir)).toEqual(defaultSettings(musicDir))
  })

  it('update() validates patches so a bad value never corrupts stored settings', () => {
    const store = new SettingStore(db!, musicDir)
    store.update({ theme: 'ocean', volume: 0.5 })
    const after = store.update({ theme: 'bogus' as never, volume: Number.NaN as never })
    expect(after.theme).toBe('ocean')
    expect(after.volume).toBe(0.5)
    expect(loadSettings(db!, musicDir).theme).toBe('ocean')
  })

  it('crossfade is off by default and persists only the allowed durations', () => {
    const fresh = defaultSettings(musicDir)
    expect(fresh.crossfade).toBe(0)
    const store = new SettingStore(db!, musicDir)
    for (const sec of [2, 3, 5, 8, 10, 0]) {
      store.update({ crossfade: sec })
      expect(loadSettings(db!, musicDir).crossfade).toBe(sec)
    }
    // An invalid patch keeps the previous good value.
    store.update({ crossfade: 8 })
    expect(store.update({ crossfade: 4 }).crossfade).toBe(8)
    expect(store.update({ crossfade: -3 }).crossfade).toBe(8)
    expect(store.update({ crossfade: Number.NaN }).crossfade).toBe(8)
    expect(store.update({ crossfade: '5' as never }).crossfade).toBe(8)
    expect(loadSettings(db!, musicDir).crossfade).toBe(8)
    // Stored invalid values (hand-edited or from an older version) load as off.
    expect(sanitizeSettings({ crossfade: 7 }, musicDir).crossfade).toBe(0)
    expect(sanitizeSettings({ crossfade: 'loud' }, musicDir).crossfade).toBe(0)
    expect(sanitizeSettings({ crossfade: null }, musicDir).crossfade).toBe(0)
    expect(sanitizeSettings({ crossfade: 10 }, musicDir).crossfade).toBe(10)
    store.update({ crossfade: 0 })
  })

  it('recent queues persist and are cleaned on load', () => {
    const store = new SettingStore(db!, musicDir)
    const recent = [{ playlistId: 4, name: 'Night drive', songIds: [3, 1, 2], at: 1700000000000 }]
    store.update({ recentQueues: recent })
    expect(loadSettings(db!, musicDir).recentQueues).toEqual(recent)
    const clean = sanitizeSettings(
      {
        recentQueues: [
          { playlistId: 1, name: 'ok', songIds: [1, 2], at: 5 },
          { playlistId: 'no', name: 'bad', songIds: [1], at: 6 },
          { playlistId: 2, name: 'empty', songIds: [], at: 7 }
        ]
      },
      musicDir
    )
    expect(clean.recentQueues.length).toBe(1)
    expect(clean.recentQueues[0].playlistId).toBe(1)
    store.update({ recentQueues: [] })
  })

  it('playback preferences saved by Phase 1 still load with the new keys added', () => {
    // A settings row written before Phase 2 has no recentQueues key and a plain number crossfade.
    db!.run("INSERT INTO settings (key, value) VALUES ('app', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [
      JSON.stringify({ theme: 'ocean', volume: 0.6, gapless: false, crossfade: 3, resumePlayback: false, eqBands: [1, 1, 1, 0, 0, 0, 0, 0, 0, 0] })
    ])
    const loaded = loadSettings(db!, musicDir)
    expect(loaded.theme).toBe('ocean')
    expect(loaded.volume).toBeCloseTo(0.6)
    expect(loaded.gapless).toBe(false)
    expect(loaded.crossfade).toBe(3)
    expect(loaded.resumePlayback).toBe(false)
    expect(loaded.recentQueues).toEqual([])
  })
})

describe('Phase 4 settings', () => {
  it('has safe defaults for mute, remaining time, visualiser styles, output device and shortcuts', () => {
    const defaults = defaultSettings(musicDir)
    expect(defaults.audioOutput).toBe('default')
    expect(defaults.showRemainingTime).toBe(false)
    expect(defaults.muted).toBe(false)
    expect(defaults.shortcuts.toggle).toBe('Space')
    expect(defaults.shortcuts.search).toBe('Ctrl+K')
  })

  it('saves and reloads the new keys and cleans shortcut values', () => {
    const store = new SettingStore(db!, musicDir)
    const saved = store.update({
      muted: true,
      showRemainingTime: true,
      visualizerStyle: 'mirror',
      audioOutput: 'device-123',
      shortcuts: { mute: 'Ctrl+Alt+M', toggle: 'Ctrl+Alt+P', shuffle: 'Ctrl+Alt+P', volumeUp: 'nonsense' }
    })
    expect(saved.muted).toBe(true)
    expect(saved.shortcuts.mute).toBe('Ctrl+Alt+M')
    expect(saved.shortcuts.toggle).toBe('Ctrl+Alt+P')
    expect(saved.shortcuts.shuffle).toBe('S')
    expect(saved.shortcuts.volumeUp).toBe('Ctrl+Up')
    const loaded = loadSettings(db!, musicDir)
    expect(loaded.muted).toBe(true)
    expect(loaded.showRemainingTime).toBe(true)
    expect(loaded.visualizerStyle).toBe('mirror')
    expect(loaded.audioOutput).toBe('device-123')
    expect(loaded.shortcuts.mute).toBe('Ctrl+Alt+M')
    expect(loaded.shortcuts.toggle).toBe('Ctrl+Alt+P')
    expect(loaded.shortcuts.search).toBe('Ctrl+K')
    store.update({ muted: false, showRemainingTime: false, visualizerStyle: 'bars', audioOutput: 'default', shortcuts: {} })
  })

  it('rejects invalid Phase 4 values and keeps the previous good value', () => {
    const store = new SettingStore(db!, musicDir)
    store.update({ visualizerStyle: 'particles', audioOutput: 'device-ok' })
    const kept = store.update({ visualizerStyle: 'spiral' as never, audioOutput: '' })
    expect(kept.visualizerStyle).toBe('particles')
    expect(kept.audioOutput).toBe('device-ok')
    expect(store.update({ audioOutput: 42 as never }).audioOutput).toBe('device-ok')
    expect(store.update({ audioOutput: 'x'.repeat(600) }).audioOutput).toBe('device-ok')
    expect(store.update({ showRemainingTime: 'yes' as never }).showRemainingTime).toBe(false)
    expect(store.update({ muted: 'yes' as never }).muted).toBe(false)
    store.update({ visualizerStyle: 'bars', audioOutput: 'default' })
  })

  it('loads settings stored before Phase 4 with the new defaults', () => {
    db!.run("INSERT INTO settings (key, value) VALUES ('app', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [
      JSON.stringify({ theme: 'violet', volume: 0.4, visualizerStyle: 'circular' })
    ])
    const loaded = loadSettings(db!, musicDir)
    expect(loaded.theme).toBe('violet')
    expect(loaded.visualizerStyle).toBe('circular')
    expect(loaded.volume).toBeCloseTo(0.4)
    expect(loaded.audioOutput).toBe('default')
    expect(loaded.showRemainingTime).toBe(false)
    expect(loaded.muted).toBe(false)
    expect(loaded.shortcuts.toggle).toBe('Space')
    expect(loaded.shortcuts.search).toBe('Ctrl+K')
    db!.run("DELETE FROM settings WHERE key = 'app'")
  })
})

describe('Phase 5 settings', () => {
  it('has a backup folder and keeps music-file copying off by default', () => {
    const defaults = defaultSettings(musicDir)
    expect(defaults.backupIncludeMusic).toBe(false)
    expect(defaults.backupDir).toBe(join(musicDir, '..', 'Auralis Backups'))
  })

  it('saves backup settings, rejects invalid values and upgrades old settings rows', () => {
    const store = new SettingStore(db!, musicDir)
    store.update({ backupDir: 'C:/Auralis Backups', backupIncludeMusic: true })
    const loaded = loadSettings(db!, musicDir)
    expect(loaded.backupDir).toBe('C:/Auralis Backups')
    expect(loaded.backupIncludeMusic).toBe(true)
    // Invalid patches keep the previous good value.
    expect(store.update({ backupDir: '' }).backupDir).toBe('C:/Auralis Backups')
    expect(store.update({ backupDir: 'x'.repeat(1100) }).backupDir).toBe('C:/Auralis Backups')
    expect(store.update({ backupDir: 42 as never }).backupDir).toBe('C:/Auralis Backups')
    expect(store.update({ backupIncludeMusic: 'yes' as never }).backupIncludeMusic).toBe(true)
    // Old or hand-edited settings load with safe backup defaults.
    expect(sanitizeSettings({ theme: 'violet' }, musicDir).backupIncludeMusic).toBe(false)
    expect(sanitizeSettings({ backupDir: '', backupIncludeMusic: 'yes' }, musicDir).backupIncludeMusic).toBe(false)
    expect(sanitizeSettings({ backupDir: '' }, musicDir).backupDir).toBe(defaultSettings(musicDir).backupDir)
    store.update({ backupDir: join(musicDir, '..', 'Auralis Backups'), backupIncludeMusic: false })
  })
})
