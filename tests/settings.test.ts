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
