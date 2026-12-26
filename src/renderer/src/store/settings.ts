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

function osPrefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/**
 * Single source of truth for reduced motion: the in-app preference (on / off / system),
 * the animations master switch and the Windows reduced-motion setting.
 */
export function computeMotionReduced(s: AppSettings | null | undefined, prefersReduced?: boolean): boolean {
  const osReduced = prefersReduced ?? osPrefersReducedMotion()
  if (!s) return osReduced
  if (!s.animations || s.reducedMotion === 'on') return true
  if (s.reducedMotion === 'off') return false
  return osReduced
}

function applyToDocument(s: AppSettings, prefersReduced: boolean): void {
  const root = document.documentElement
  root.dataset.theme = s.theme
  applyAccent(s.accent)
  // "system" leaves the attribute unset while Windows is not reducing motion, so the CSS media query stays the fallback.
  if (!s.animations || s.reducedMotion === 'on' || (s.reducedMotion === 'system' && prefersReduced)) root.dataset.reducedMotion = 'true'
  else if (s.reducedMotion === 'off') root.dataset.reducedMotion = 'false'
  else delete root.dataset.reducedMotion
}

let motionListenerBound = false

/** Keeps the settings store in step when Windows turns "Show animations" on or off while Auralis is running. */
function bindMotionPreference(): void {
  if (motionListenerBound || typeof window.matchMedia !== 'function') return
  const query = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (!query.addEventListener) return
  motionListenerBound = true
  query.addEventListener('change', (event) => {
    const current = useSettings.getState().settings
    if (!current) return
    applyToDocument(current, event.matches)
    useSettings.setState({ settings: { ...current } })
  })
}

export const useSettings = create<SettingsState>()((set) => ({
  settings: null,
  loaded: false,
  async load() {
    const settings = await window.auralis.settings.get()
    applyToDocument(settings, osPrefersReducedMotion())
    engine.setEqEnabled(settings.eqEnabled)
    engine.setEqBands(settings.eqBands)
    engine.setVolume(settings.volume, false)
    set({ settings, loaded: true })
    bindMotionPreference()
  },
  async update(patch) {
    const next = await window.auralis.settings.update(patch)
    applyToDocument(next, osPrefersReducedMotion())
    if ('eqEnabled' in patch || 'eqBands' in patch) {
      engine.setEqEnabled(next.eqEnabled)
      engine.setEqBands(next.eqBands)
    }
    set({ settings: next })
    return next
  }
}))

/** True when motion should be reduced (OS setting or the in-app preference). */
export function motionReduced(): boolean {
  return computeMotionReduced(useSettings.getState().settings)
}

export function isAccentValid(hex: string): boolean {
  return !!hexToRgb(hex)
}
