import { describe, expect, it } from 'vitest'
import { currentLyricIndex, formatLrcTime, hasTimestamps, parseLyrics, plainToLrc, retimeLine } from '../src/shared/lrc'

describe('parseLyrics', () => {
  it('parses synced LRC lines with hundredths and milliseconds', () => {
    const lines = parseLyrics('[00:12.40] First line\n[00:16.80] Second line\n[01:02.123] Third line')
    expect(lines).toEqual([
      { time: 12.4, text: 'First line' },
      { time: 16.8, text: 'Second line' },
      { time: 62.123, text: 'Third line' }
    ])
  })

  it('supports multiple timestamps on one line and repeats the text', () => {
    const lines = parseLyrics('[00:10.00][00:30.50] Chorus')
    expect(lines.map((l) => l.time)).toEqual([10, 30.5])
    expect(lines.every((l) => l.text === 'Chorus')).toBe(true)
  })

  it('parses plain lyrics as untimed lines and skips metadata tags', () => {
    const lines = parseLyrics('[ar:Some Artist]\r\n[ti:Title]\r\nLine one\r\n\r\nLine two')
    expect(lines).toEqual([
      { time: null, text: 'Line one' },
      { time: null, text: 'Line two' }
    ])
  })

  it('sorts out-of-order timestamps', () => {
    const lines = parseLyrics('[00:20.00] Later\n[00:05.00] Earlier')
    expect(lines[0].text).toBe('Earlier')
  })

  it('handles empty input', () => {
    expect(parseLyrics('')).toEqual([])
  })
})

describe('lyric helpers', () => {
  it('detects timestamps', () => {
    expect(hasTimestamps('[00:01.00] hi')).toBe(true)
    expect(hasTimestamps('just plain lyrics')).toBe(false)
  })

  it('finds the current line by playback time', () => {
    const lines = parseLyrics('[00:01.00] one\n[00:05.00] two\n[00:09.00] three')
    expect(currentLyricIndex(lines, 0.5)).toBe(-1)
    expect(currentLyricIndex(lines, 1.0)).toBe(0)
    expect(currentLyricIndex(lines, 4.5)).toBe(0)
    expect(currentLyricIndex(lines, 5.2)).toBe(1)
    expect(currentLyricIndex(lines, 100)).toBe(2)
  })

  it('converts plain lyrics into timed LRC', () => {
    const lrc = plainToLrc('first\nsecond\nthird', 30)
    expect(hasTimestamps(lrc)).toBe(true)
    expect(parseLyrics(lrc).map((l) => l.text)).toEqual(['first', 'second', 'third'])
  })
})

describe('retimeLine', () => {
  it('adds a timestamp to one plain line and keeps the other lines', () => {
    const out = retimeLine('first\nsecond\nthird', 1, 4.25)
    expect(out).toBe('[00:04.25] second\nfirst\nthird')
    const lines = parseLyrics(out || '')
    expect(lines.find((l) => l.text === 'second')?.time).toBe(4.25)
    expect(lines.find((l) => l.text === 'first')?.time).toBeNull()
    expect(lines.find((l) => l.text === 'third')?.time).toBeNull()
  })

  it('replaces an existing timestamp and re-sorts the lines', () => {
    const raw = '[00:01.00] one\n[00:05.00] two\n[00:09.00] three'
    expect(retimeLine(raw, 2, 6)).toBe(
      '[00:01.00] one\n[00:05.00] two\n[00:06.00] three'
    )
    expect(retimeLine(raw, 2, 0.5)?.split('\n')[0]).toBe('[00:00.50] three')
  })

  it('returns null for an unknown line and clamps negative times', () => {
    expect(retimeLine('only line', 5, 2)).toBeNull()
    expect(retimeLine('one line', 0, -8)).toBe('[00:00.00] one line')
    expect(retimeLine('', 0, 1)).toBeNull()
    expect(retimeLine('one line', 0, Number.NaN)).toBe('[00:00.00] one line')
  })

  it('replaces bracket characters in the text so LRC parsing stays clean', () => {
    const out = retimeLine('line [chorus]', 0, 2)
    expect(out).toBe('[00:02.00] line (chorus)')
    expect(parseLyrics(out || '')[0]).toEqual({ time: 2, text: 'line (chorus)' })
  })
})

describe('formatLrcTime', () => {
  it('formats minutes, seconds and hundredths', () => {
    expect(formatLrcTime(0)).toBe('00:00.00')
    expect(formatLrcTime(65.5)).toBe('01:05.50')
    expect(formatLrcTime(125.07)).toBe('02:05.07')
    expect(formatLrcTime(-3)).toBe('00:00.00')
    expect(formatLrcTime(600)).toBe('10:00.00')
  })
})
