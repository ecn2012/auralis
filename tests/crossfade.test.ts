import { describe, expect, it } from 'vitest'
import {
  CROSSFADE_DEFAULT,
  CROSSFADE_OPTIONS,
  CROSSFADE_SHORTEST_TRACK,
  crossfadeSeconds,
  crossfadeStartTime,
  fadeInGain,
  fadeOutGain,
  isCrossfadeDuration,
  normalizeCrossfade,
  shouldStartCrossfade
} from '../src/shared/crossfade'

describe('crossfade timing and transitions', () => {
  it('is off by default and offers only 0, 2, 3, 5, 8 and 10 seconds', () => {
    expect(CROSSFADE_DEFAULT).toBe(0)
    expect([...CROSSFADE_OPTIONS]).toEqual([0, 2, 3, 5, 8, 10])
    expect(isCrossfadeDuration(0)).toBe(true)
    expect(isCrossfadeDuration(3)).toBe(true)
    expect(isCrossfadeDuration(10)).toBe(true)
    expect(isCrossfadeDuration(4)).toBe(false)
    expect(isCrossfadeDuration(-2)).toBe(false)
    expect(isCrossfadeDuration('3')).toBe(false)
    expect(isCrossfadeDuration(Number.NaN)).toBe(false)
  })

  it('treats invalid stored values as off (safe default)', () => {
    expect(normalizeCrossfade(undefined)).toBe(0)
    expect(normalizeCrossfade(null)).toBe(0)
    expect(normalizeCrossfade('abc')).toBe(0)
    expect(normalizeCrossfade(7)).toBe(0)
    expect(normalizeCrossfade(-5)).toBe(0)
    expect(normalizeCrossfade(Infinity)).toBe(0)
    expect(normalizeCrossfade('5')).toBe(5)
    expect(normalizeCrossfade(8)).toBe(8)
  })

  it('uses the chosen duration for normal-length tracks', () => {
    expect(crossfadeSeconds(0, 240)).toBe(0)
    expect(crossfadeSeconds(2, 240)).toBe(2)
    expect(crossfadeSeconds(3, 240)).toBe(3)
    expect(crossfadeSeconds(5, 240)).toBe(5)
    expect(crossfadeSeconds(8, 240)).toBe(8)
    expect(crossfadeSeconds(10, 240)).toBe(10)
  })

  it('shortens the fade for short tracks so it always ends before the track does', () => {
    // A 6 s track with a 5 s choice: at most a quarter of the track (1.5 s).
    expect(crossfadeSeconds(5, 6)).toBeCloseTo(1.5)
    // A 12 s track with a 10 s choice: 3 s.
    expect(crossfadeSeconds(10, 12)).toBeCloseTo(3)
    // A 10 s track with a 2 s choice: the full 2 s fits.
    expect(crossfadeSeconds(2, 10)).toBe(2)
    // The fade never lasts past the track end.
    for (const choice of CROSSFADE_OPTIONS) {
      for (const dur of [3, 4, 5, 8, 10, 20, 30, 60, 180]) {
        const fade = crossfadeSeconds(choice, dur)
        expect(fade).toBeGreaterThanOrEqual(0)
        expect(fade).toBeLessThan(dur)
      }
    }
  })

  it('does not fade very short tracks or unknown durations', () => {
    expect(crossfadeSeconds(5, 0)).toBe(0)
    expect(crossfadeSeconds(5, Number.NaN)).toBe(0)
    expect(crossfadeSeconds(5, CROSSFADE_SHORTEST_TRACK - 0.1)).toBe(0)
    expect(crossfadeSeconds(99, 200)).toBe(0)
  })

  it('equal-power fades are continuous and never jump', () => {
    // Start and end points.
    expect(fadeOutGain(0)).toBeCloseTo(1, 6)
    expect(fadeOutGain(1)).toBeCloseTo(0, 6)
    expect(fadeInGain(0)).toBeCloseTo(0, 6)
    expect(fadeInGain(1)).toBeCloseTo(1, 6)
    // Out-of-range progress is clamped.
    expect(fadeOutGain(-1)).toBeCloseTo(1, 6)
    expect(fadeOutGain(2)).toBeCloseTo(0, 6)
    expect(fadeInGain(2)).toBeCloseTo(1, 6)
    // The two curves keep the summed power constant (no louder or quieter middle).
    for (let i = 0; i <= 100; i++) {
      const p = i / 100
      expect(fadeOutGain(p) ** 2 + fadeInGain(p) ** 2).toBeCloseTo(1, 6)
    }
    // No jump: each 10 ms step changes gain by a very small amount, even for a 2 s fade.
    let prev = fadeOutGain(0)
    for (let ms = 10; ms <= 2000; ms += 10) {
      const g = fadeOutGain(ms / 2000)
      expect(Math.abs(g - prev)).toBeLessThan(0.02)
      expect(g).toBeLessThanOrEqual(prev)
      prev = g
    }
  })

  it('starts the fade at the right moment and not earlier', () => {
    // 100 s track, 5 s fade: starts at 95 s.
    expect(crossfadeStartTime(100, 5)).toBe(95)
    expect(shouldStartCrossfade(94.9, 100, 5)).toBe(false)
    expect(shouldStartCrossfade(95.1, 100, 5)).toBe(true)
    // Short 6 s track, 1.5 s fade: starts at 4.5 s.
    expect(crossfadeStartTime(6, 1.5)).toBe(4.5)
    // A fade must never start at time 0 or before the track has played at all.
    expect(crossfadeStartTime(10, 10)).toBeGreaterThan(0)
    expect(crossfadeStartTime(4, 2)).toBeGreaterThanOrEqual(1)
    expect(shouldStartCrossfade(0, 100, 5)).toBe(false)
  })

  it('ignores missing durations and disabled crossfade', () => {
    expect(shouldStartCrossfade(10, 0, 5)).toBe(false)
    expect(shouldStartCrossfade(10, Number.NaN, 5)).toBe(false)
    expect(shouldStartCrossfade(99, 100, 0)).toBe(false)
  })

  it('works with every allowed duration on a realistic 3 minute track', () => {
    for (const sec of CROSSFADE_OPTIONS.filter((s) => s > 0)) {
      const start = crossfadeStartTime(180, sec)
      expect(start).toBe(180 - sec)
      expect(shouldStartCrossfade(start - 1, 180, sec)).toBe(false)
      expect(shouldStartCrossfade(start, 180, sec)).toBe(true)
      // The remaining time is exactly the fade length.
      expect(180 - start).toBe(sec)
    }
  })
})
