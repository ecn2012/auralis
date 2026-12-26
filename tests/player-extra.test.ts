import { describe, expect, it } from 'vitest'
import {
  DEFAULT_OUTPUT_DEVICE,
  VISUALIZER_STYLES,
  allEqPresets,
  isVisualizerStyle,
  normalizeOutputDevices,
  normalizeVisualizer,
  outputDeviceLabel,
  remainingTime,
  resolveOutputDevice
} from '../src/shared/player-extra'

describe('remainingTime', () => {
  it('returns the time left and never goes negative', () => {
    expect(remainingTime(30, 100)).toBe(70)
    expect(remainingTime(0, 100)).toBe(100)
    expect(remainingTime(120, 100)).toBe(0)
    expect(remainingTime(0, 0)).toBe(0)
  })

  it('handles invalid numbers safely', () => {
    expect(remainingTime(Number.NaN, 50)).toBe(50)
    expect(remainingTime(10, Number.NaN)).toBe(0)
    expect(remainingTime(Number.POSITIVE_INFINITY, 50)).toBe(50)
  })
})

describe('visualiser styles', () => {
  it('offers six styles including mirror and particles', () => {
    expect(VISUALIZER_STYLES.map((s) => s.id)).toEqual(['bars', 'wave', 'circular', 'spectrum', 'mirror', 'particles'])
    expect(isVisualizerStyle('mirror')).toBe(true)
    expect(isVisualizerStyle('particles')).toBe(true)
    expect(isVisualizerStyle('spiral')).toBe(false)
    expect(isVisualizerStyle(null)).toBe(false)
  })

  it('normalizes unknown styles to bars', () => {
    expect(normalizeVisualizer('wave')).toBe('wave')
    expect(normalizeVisualizer('particles')).toBe('particles')
    expect(normalizeVisualizer('spiral')).toBe('bars')
    expect(normalizeVisualizer(null)).toBe('bars')
  })
})

describe('output devices', () => {
  const raw = [
    { deviceId: 'default', kind: 'audiooutput', label: 'Default' },
    { deviceId: 'spk1', kind: 'audiooutput', label: 'Speakers (Realtek)' },
    { deviceId: 'hp1', kind: 'audiooutput', label: '   ' },
    { deviceId: 'spk1', kind: 'audiooutput', label: 'Duplicate' },
    { deviceId: 'mic1', kind: 'audioinput', label: 'Microphone' },
    { deviceId: '', kind: 'audiooutput', label: 'Empty' },
    null
  ]

  it('keeps real outputs and drops default, inputs, empty and duplicate entries', () => {
    expect(normalizeOutputDevices(raw)).toEqual([
      { deviceId: 'spk1', label: 'Speakers (Realtek)' },
      { deviceId: 'hp1', label: 'Output 2' }
    ])
    expect(normalizeOutputDevices(null)).toEqual([])
    expect(normalizeOutputDevices('x')).toEqual([])
  })

  it('resolves stored ids and falls back to the system default', () => {
    const list = normalizeOutputDevices(raw)
    expect(resolveOutputDevice('spk1', list)).toBe('spk1')
    expect(resolveOutputDevice('gone', list)).toBe(DEFAULT_OUTPUT_DEVICE)
    expect(resolveOutputDevice('default', list)).toBe(DEFAULT_OUTPUT_DEVICE)
    expect(resolveOutputDevice(null, list)).toBe(DEFAULT_OUTPUT_DEVICE)
  })

  it('labels devices, the default and unavailable ids', () => {
    const list = normalizeOutputDevices(raw)
    expect(outputDeviceLabel('default', list)).toBe('System default')
    expect(outputDeviceLabel('spk1', list)).toBe('Speakers (Realtek)')
    expect(outputDeviceLabel('gone', list)).toBe('Unavailable device')
  })
})

describe('allEqPresets', () => {
  it('merges built-in and custom preset names without duplicates', () => {
    const names = allEqPresets({ Studio: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], Flat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1] })
    expect(names).toContain('Studio')
    expect(names).toContain('Flat')
    expect(names.filter((n) => n === 'Flat').length).toBe(1)
    expect(allEqPresets(null)).toContain('Bass Boost')
  })
})
