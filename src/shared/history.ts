// Helpers for deciding when a listen counts and how long it was.
// Shared by the player store and unit tests.

/** Seconds a track must play before it counts as a listen: 2s, a quarter of short tracks, capped at 10s. */
export function listenThreshold(duration: number): number {
  return Math.max(2, Math.min(10, (duration || 0) * 0.25))
}

/** Seconds to store for a listen. Uses real played time, capped at the track length; 0 means "do not record". */
export function listenRecordSeconds(heard: number, trackDuration: number): number {
  const safeHeard = Number.isFinite(heard) ? Math.max(0, heard) : 0
  if (safeHeard < 0.5) return 0
  const capped = trackDuration > 0 ? Math.min(safeHeard, trackDuration) : safeHeard
  return Math.max(1, Math.round(capped))
}
