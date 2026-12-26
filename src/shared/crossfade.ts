// Crossfade rules, shared by the player store, the settings screen and the unit tests.

/** Crossfade durations the user can choose, in seconds. 0 means crossfade is off. */
export const CROSSFADE_OPTIONS = [0, 2, 3, 5, 8, 10] as const

export type CrossfadeDuration = (typeof CROSSFADE_OPTIONS)[number]

export const CROSSFADE_DEFAULT: CrossfadeDuration = 0
/** Shortest crossfade used when a track is shorter than twice the chosen duration. */
export const CROSSFADE_MIN = 0.5
/** A track shorter than this is never crossfaded: it just plays to its end. */
export const CROSSFADE_SHORTEST_TRACK = 3
/** How often the fade curve is updated, in milliseconds. */
export const CROSSFADE_TICK_MS = 30
/** If the incoming track has not started after this long, the old track stops and state is reset. */
export const CROSSFADE_START_TIMEOUT_MS = 4000

/** True when the value is one of the choices offered in Settings. */
export function isCrossfadeDuration(value: unknown): value is CrossfadeDuration {
  return typeof value === 'number' && (CROSSFADE_OPTIONS as readonly number[]).includes(value)
}

/**
 * Clean a stored crossfade value: only the offered choices are valid; anything else is 0 (off).
 * Keeps settings saved by older versions safe.
 */
export function normalizeCrossfade(value: unknown): CrossfadeDuration {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return isCrossfadeDuration(n) ? n : CROSSFADE_DEFAULT
}

/**
 * Real crossfade length for one track change.
 * Returns 0 when crossfade is off or the outgoing track is too short to fade at all.
 * Otherwise it is the chosen duration, shortened for short tracks so the fade finishes
 * before the track ends and never lasts longer than a quarter of the track.
 */
export function crossfadeSeconds(setting: number, trackDuration: number): number {
  const wanted = normalizeCrossfade(setting)
  if (wanted <= 0) return 0
  const dur = Number.isFinite(trackDuration) ? Math.max(0, trackDuration) : 0
  if (dur < CROSSFADE_SHORTEST_TRACK) return 0
  const limit = Math.min(dur * 0.25, dur - CROSSFADE_MIN)
  if (limit <= 0) return 0
  return Math.max(CROSSFADE_MIN, Math.min(wanted, limit))
}

/**
 * Fade-out gain for the outgoing track. `progress` runs from 0 (fade starts) to 1 (fade ends).
 * Uses an equal-power curve so the total loudness stays even: no sudden jump, and the two
 * tracks together do not sound louder or quieter than one.
 */
export function fadeOutGain(progress: number): number {
  const p = clamp(progress)
  return Math.cos((p * Math.PI) / 2)
}

/** Fade-in gain for the incoming track (equal-power partner of fadeOutGain). */
export function fadeInGain(progress: number): number {
  const p = clamp(progress)
  return Math.sin((p * Math.PI) / 2)
}

/**
 * Start time for a crossfade on a track: `duration - seconds`, but never earlier than the point
 * where the track has played long enough (at least one second, or half the fade for very short tracks).
 */
export function crossfadeStartTime(trackDuration: number, seconds: number): number {
  const dur = Number.isFinite(trackDuration) ? Math.max(0, trackDuration) : 0
  const fade = Math.max(0, Math.min(seconds, dur))
  const earliest = Math.min(dur / 2, Math.max(1, fade * 0.5))
  return Math.max(earliest, dur - fade)
}

/** True when the playhead is in the crossfade window for this track. */
export function shouldStartCrossfade(currentTime: number, trackDuration: number, seconds: number): boolean {
  if (seconds <= 0 || !Number.isFinite(trackDuration) || trackDuration <= 0) return false
  const start = crossfadeStartTime(trackDuration, seconds)
  return currentTime > 0 && currentTime >= start
}

/** Linear volume for a track at fade progress `p` between its start volume and target volume. */
export function crossfadeVolume(p: number, from: number, to: number): number {
  const gain = from === 1 && to < 1 ? fadeOutGain(p) : fadeInGain(p)
  return clamp(from + (to - from) * gain)
}

function clamp(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0
}
