import type { Song } from '@shared/types'

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ')
}

export function formatTime(seconds?: number | null): string {
  const s = Math.max(0, Math.floor(Number(seconds) || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  return `${m}:${String(sec).padStart(2, '0')}`
}

export function formatLongDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0))
  if (s < 60) return `${s} sec`
  const h = Math.floor(s / 3600)
  const m = Math.round((s % 3600) / 60)
  if (h > 0) return `${h} hr ${m} min`
  return `${m} min`
}

export function formatBytes(bytes: number): string {
  const b = Number(bytes) || 0
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function formatDate(ts: number | null | undefined): string {
  if (!ts) return '—'
  try {
    return new Date(ts).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
  } catch {
    return '—'
  }
}

export function formatDateTime(ts: number | null | undefined): string {
  if (!ts) return '—'
  try {
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch {
    return '—'
  }
}

export function timeAgo(ts: number | null | undefined): string {
  if (!ts) return '—'
  const diff = Date.now() - ts
  if (diff < 60_000) return 'just now'
  const mins = Math.floor(diff / 60_000)
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} hr ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`
  return formatDate(ts)
}

export function mediaUrl(path?: string | null): string | undefined {
  if (!path) return undefined
  return `auralis-media://local/${encodeURIComponent(path)}`
}

export function coverSrc(item: { coverPath?: string | null; coverUrl?: string | null } | null | undefined): string | null {
  if (!item) return null
  if (item.coverPath) return mediaUrl(item.coverPath) || null
  if (item.coverUrl) return item.coverUrl
  return null
}

export function songCover(song: Song | null | undefined): string | null {
  return coverSrc(song)
}

export function hashHue(value: string): number {
  let h = 0
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0
  return Math.abs(h) % 360
}

export function gradientFor(seed: string): string {
  const hue = hashHue(seed || 'auralis')
  const hue2 = (hue + 55) % 360
  return `linear-gradient(135deg, hsl(${hue} 62% 42%), hsl(${hue2} 72% 28%) 55%, hsl(${(hue2 + 40) % 360} 60% 16%))`
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = (hex || '').trim().replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean) && !/^[0-9a-fA-F]{3}$/.test(clean)) return null
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) }
}

export function applyAccent(hex: string): void {
  const rgb = hexToRgb(hex)
  if (!rgb) return
  const root = document.documentElement
  root.style.setProperty('--accent', `#${hex.replace('#', '')}`)
  root.style.setProperty('--accent-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`)
  root.style.setProperty('--accent-soft', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)`)
  root.style.setProperty('--accent-glow', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.5)`)
}

export function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function greeting(): string {
  const h = new Date().getHours()
  if (h < 5) return 'Good night'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

export function pluralize(n: number, singular: string, plural?: string): string {
  return `${n} ${n === 1 ? singular : plural || singular + 's'}`
}

export function platformLabel(platform: string | null | undefined): string {
  switch (platform) {
    case 'spotify':
      return 'Spotify'
    case 'youtube':
      return 'YouTube Music'
    case 'soundcloud':
      return 'SoundCloud'
    case 'audiomack':
      return 'Audiomack'
    case 'applemusic':
      return 'Apple Music'
    case 'direct':
      return 'Direct download'
    default:
      return platform || 'Online'
  }
}

export function platformColor(platform: string | null | undefined): string {
  switch (platform) {
    case 'spotify':
      return '#1db954'
    case 'youtube':
      return '#ff0033'
    case 'soundcloud':
      return '#ff5500'
    case 'audiomack':
      return '#ffa200'
    case 'applemusic':
      return '#fa2d48'
    case 'direct':
      return '#38bdf8'
    default:
      return '#8b5cf6'
  }
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}
