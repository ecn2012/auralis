import { describe, expect, it } from 'vitest'
import { listenRecordSeconds, listenThreshold } from '../src/shared/history'

describe('listening history helpers', () => {
  it('uses a 2 second minimum threshold', () => {
    expect(listenThreshold(0)).toBe(2)
    expect(listenThreshold(4)).toBe(2)
  })

  it('scales with track length and caps at 10 seconds', () => {
    expect(listenThreshold(40)).toBe(10)
    expect(listenThreshold(240)).toBe(10)
  })

  it('ignores listens shorter than half a second', () => {
    expect(listenRecordSeconds(0.2, 200)).toBe(0)
    expect(listenRecordSeconds(0, 200)).toBe(0)
  })

  it('records real played time, rounded and capped at track duration', () => {
    expect(listenRecordSeconds(12.4, 200)).toBe(12)
    expect(listenRecordSeconds(42, 8)).toBe(8)
    expect(listenRecordSeconds(3.5, 0)).toBe(4)
  })

  it('handles invalid input safely', () => {
    expect(listenRecordSeconds(Number.NaN, 100)).toBe(0)
    expect(listenRecordSeconds(-5, 100)).toBe(0)
  })
})
