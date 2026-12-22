// LRC / synchronized lyrics parser shared by renderer and tests.

export interface LyricLine {
  time: number | null
  text: string
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g

/**
 * Parses LRC text into timed lines. Plain-text lyrics become lines with `time: null`.
 * Supports multiple timestamps per line and [mm:ss.xx] / [mm:ss.xxx] / [mm:ss] formats.
 */
export function parseLyrics(raw: string): LyricLine[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const result: LyricLine[] = []
  for (const line of lines) {
    const tags: number[] = []
    let match: RegExpExecArray | null
    TIME_TAG.lastIndex = 0
    let lastIndex = 0
    while ((match = TIME_TAG.exec(line)) !== null) {
      if (match.index !== lastIndex && line.slice(lastIndex, match.index).trim()) break
      const minutes = parseInt(match[1], 10)
      const seconds = parseInt(match[2], 10)
      const fracRaw = match[3] || '0'
      const frac = parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length)
      tags.push(minutes * 60 + seconds + frac)
      lastIndex = TIME_TAG.lastIndex
    }
    const text = tags.length ? line.slice(lastIndex).trim() : line.trim()
    if (tags.length) {
      for (const t of tags) result.push({ time: t, text })
    } else if (text) {
      // Skip metadata tags like [ar:Artist]
      if (/^\[[a-z]{2,10}:[^\]]*\]$/i.test(text)) continue
      result.push({ time: null, text })
    }
  }
  if (result.some((l) => l.time !== null)) {
    result.sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
  }
  return result
}

export function hasTimestamps(raw: string): boolean {
  TIME_TAG.lastIndex = 0
  return TIME_TAG.test(raw)
}

export function currentLyricIndex(lines: LyricLine[], time: number): number {
  let idx = -1
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].time
    if (t === null) continue
    if (t <= time + 0.15) idx = i
    else break
  }
  return idx
}

/** Converts plain lyrics into simple LRC by distributing lines evenly over the duration. */
export function plainToLrc(text: string, duration: number): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return ''
  const step = Math.max(1.5, (duration - 2) / lines.length)
  return lines
    .map((line, i) => {
      const t = i * step + 1
      const m = Math.floor(t / 60)
      const s = Math.floor(t % 60)
      const cs = Math.floor((t - Math.floor(t)) * 100)
      return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}] ${line}`
    })
    .join('\n')
}
