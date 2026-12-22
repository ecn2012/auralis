import { create } from 'zustand'
import type { AppSettings } from '@shared/types'
import { applyAccent, hexToRgb } from '../lib/utils'
import { engine } from '../lib/audio'

interface SettingsState {
  settings: AppSettings | null
  loaded: boolean
  load: () => Promise<void>
  update: (patch: Partial<AppSettings>) => Promise<AppSettings | null>
}

function applyToDocument(s: AppSettings, prefersReduced: boolean): void {
  const root = document.documentElement
  root.dataset.theme = s.theme
  applyAccent(s.accent)
  const reduced = s.reducedMotion === 'on' ? true : s.reducedMotion === 'off' ? false : prefersReduced
  root.dataset.reducedMotion = reduced || !s.animations ? 'true' : 'false'
}

export const useSettings = create<SettingsState>()((set, get) => ({
  settings: null,
  loaded: false,
  async load() {
    const settings = await window.auralis.settings.get()
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    applyToDocument(settings, prefersReduced)
    engine.setEqEnabled(settings.eqEnabled)
    engine.setEqBands(settings.eqBands)
    engine.audio.volume = settings.volume
    set({ settings, loaded: true })
  },
  async update(patch) {
    const next = await window.auralis.settings.update(patch)
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    applyToDocument(next, prefersReduced)
    if ('eqEnabled' in patch || 'eqBands' in patch) {
      engine.setEqEnabled(next.eqEnabled)
      engine.setEqBands(next.eqBands)
    }
    if ('volume' in patch) engine.audio.volume = next.volume
    set({ settings: next })
    return next
  }
}))

/** True when motion should be reduced (OS setting or the in-app preference). */
export function motionReduced(): boolean {
  const s = useSettings.getState().settings
  if (!s) return false
  if (!s.animations || s.reducedMotion === 'on') return true
  if (s.reducedMotion === 'off') return false
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

export function isAccentValid(hex: string): boolean {
  return !!hexToRgb(hex)
}
