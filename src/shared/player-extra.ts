// Pure helpers for Phase 4 player features: remaining time, visualiser styles and output devices.

import { EQ_PRESETS } from './eq'

export type VisualizerStyle = 'bars' | 'wave' | 'circular' | 'spectrum' | 'mirror' | 'particles'

export const VISUALIZER_STYLES: Array<{ id: VisualizerStyle; label: string }> = [
  { id: 'bars', label: 'Bars' },
  { id: 'wave', label: 'Wave' },
  { id: 'circular', label: 'Circle' },
  { id: 'spectrum', label: 'Spectrum' },
  { id: 'mirror', label: 'Mirror' },
  { id: 'particles', label: 'Particles' }
]

export function isVisualizerStyle(value: unknown): value is VisualizerStyle {
  return typeof value === 'string' && VISUALIZER_STYLES.some((s) => s.id === value)
}

/** Remaining time in seconds, never negative. */
export function remainingTime(elapsed: number, duration: number): number {
  const d = Number.isFinite(duration) && duration > 0 ? duration : 0
  const e = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0
  return Math.max(0, d - e)
}

export interface OutputDevice {
  deviceId: string
  label: string
}

export const DEFAULT_OUTPUT_DEVICE = 'default'

/** Cleans the list from enumerateDevices(). Unnamed outputs get a stable readable name. */
export function normalizeOutputDevices(list: unknown): OutputDevice[] {
  if (!Array.isArray(list)) return []
  const out: OutputDevice[] = []
  const seen = new Set<string>()
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const d = item as { deviceId?: unknown; kind?: unknown; label?: unknown }
    if (d.kind !== 'audiooutput') continue
    if (typeof d.deviceId !== 'string' || !d.deviceId || d.deviceId === 'default') continue
    if (seen.has(d.deviceId)) continue
    seen.add(d.deviceId)
    const label = typeof d.label === 'string' && d.label.trim() ? d.label.trim() : `Output ${out.length + 1}`
    out.push({ deviceId: d.deviceId, label })
  }
  return out
}

/** A stored device id is only valid while that device is still in the list. */
export function resolveOutputDevice(stored: string | null | undefined, devices: OutputDevice[]): string {
  if (!stored || stored === DEFAULT_OUTPUT_DEVICE) return DEFAULT_OUTPUT_DEVICE
  return devices.some((d) => d.deviceId === stored) ? stored : DEFAULT_OUTPUT_DEVICE
}

/** Label for a device id: the device name, "Default" or a clear "Unavailable device" note. */
export function outputDeviceLabel(deviceId: string | null | undefined, devices: OutputDevice[]): string {
  const id = deviceId || DEFAULT_OUTPUT_DEVICE
  if (id === DEFAULT_OUTPUT_DEVICE) return 'System default'
  return devices.find((d) => d.deviceId === id)?.label || 'Unavailable device'
}

/** First valid visualiser style, or the default "bars". */
export function normalizeVisualizer(value: unknown): VisualizerStyle {
  return isVisualizerStyle(value) ? value : 'bars'
}

/** Equaliser preset names and custom presets merged for a dropdown list. */
export function allEqPresets(custom: Record<string, number[]> | undefined | null): string[] {
  return Array.from(new Set([...Object.keys(EQ_PRESETS), ...Object.keys(custom || {})]))
}
