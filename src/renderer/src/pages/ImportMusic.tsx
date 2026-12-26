import { useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, CheckCircle2, ClipboardPaste, Download, ExternalLink, Link2, ListPlus, Loader2, Search, Sparkles } from 'lucide-react'
import type { ExternalContent } from '@shared/types'
import { detectUrl, PLATFORM_NAMES } from '@shared/url-detect'
import { useUI } from '../store/ui'
import { usePlatforms } from '../store/features'
import { PageHeader, InfoNote } from '../components/Page'
import { Artwork } from '../components/Artwork'
import { formatTime, platformColor, platformLabel, pluralize } from '../lib/utils'

const SAMPLES = [
  { label: 'Spotify track', url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT' },
  { label: 'YouTube Music', url: 'https://music.youtube.com/watch?v=dQw4w9WgXcQ' },
  { label: 'SoundCloud', url: 'https://soundcloud.com/forss/flickermood' },
  { label: 'Audiomack', url: 'https://audiomack.com/artist/song/example' }
]

export function ImportMusicPage(): React.JSX.Element {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [content, setContent] = useState<ExternalContent | null>(null)
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const [added, setAdded] = useState<{ songIds: number[]; playlistId: number | null } | null>(null)
  const [downloading, setDownloading] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const toast = useUI((s) => s.toast)
  const navigate = useUI((s) => s.navigate)
  const platforms = usePlatforms((s) => s.platforms)

  const detection = useMemo(() => detectUrl(url), [url])
  const known = detection.platform !== 'unknown'
  const connected = platforms.find((p) => p.id === detection.platform)?.connected

  const inspect = async (value?: string): Promise<void> => {
    const target = (value ?? url).trim()
    if (!target) return
    if (value !== undefined) setUrl(value)
    setLoading(true)
    setError('')
    setContent(null)
    setAdded(null)
    try {
      const res = await window.auralis.platforms.resolveUrl(target)
      setContent(res)
    } catch (err) {
      setError((err as Error).message || 'Could not inspect this link.')
    } finally {
      setLoading(false)
    }
  }

  const paste = async (): Promise<void> => {
    try {
      const text = await navigator.clipboard.readText()
      if (text) {
        setUrl(text.trim())
        if (detectUrl(text).platform !== 'unknown') void inspect(text.trim())
      }
    } catch {
      toast('Could not read the clipboard. Press Ctrl+V in the field instead.', 'info')
      inputRef.current?.focus()
    }
  }

  const importContent = async (): Promise<void> => {
    if (!content) return
    setImporting(true)
    try {
      const res = await window.auralis.platforms.importContent(content)
      setAdded(res)
      toast(res.playlistId ? `Imported “${content.title}” with ${pluralize(res.songIds.length, 'track')}.` : `“${content.title}” added to your library.`, 'success')
    } catch (err) {
      toast((err as Error).message || 'Import failed.', 'error')
    } finally {
      setImporting(false)
    }
  }

  const download = async (): Promise<void> => {
    if (!content) return
    setDownloading(true)
    try {
      const res = await window.auralis.downloads.start({ url: content.url, title: content.title })
      if (res.ok) {
        toast('Download started. The file is added to your library when it finishes.', 'success')
        navigate('downloads')
      } else {
        toast(res.error || 'The download could not start.', 'error')
      }
    } finally {
      setDownloading(false)
    }
  }

  const platformName = content ? platformLabel(content.platform) : PLATFORM_NAMES[detection.platform] || ''

  return (
    <div>
      <PageHeader
        icon={Link2}
        title="Import Music"
        subtitle="Paste a link from a supported platform. Auralis detects the platform, loads the details, and adds what is allowed to your library."
      />

      {/* URL input */}
      <div className="glass relative mb-5 overflow-hidden p-6">
        <div className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(var(--accent-rgb),0.38),transparent_65%)] blur-2xl" />
        <div className="relative">
          <label className="label mb-2" htmlFor="import-url">Music link</label>
          <div className="flex flex-wrap gap-2.5">
            <div className="relative min-w-[260px] flex-1">
              <Link2 className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
              <input
                id="import-url"
                ref={inputRef}
                className="input !rounded-2xl !py-3.5 !pl-11 !text-[15px]"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value)
                  setContent(null)
                  setError('')
                  setAdded(null)
                }}
                onKeyDown={(e) => e.key === 'Enter' && void inspect()}
                placeholder="Paste a Spotify, YouTube Music, SoundCloud, Apple Music, Audiomack or audio link…"
                spellCheck={false}
              />
            </div>
            <button className="btn-ghost !rounded-2xl !px-4" onClick={() => void paste()} title="Paste from clipboard">
              <ClipboardPaste className="h-4 w-4" /> Paste
            </button>
            <button className="btn-primary !rounded-2xl !px-6 !py-3.5" onClick={() => void inspect()} disabled={!url.trim() || loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Inspect link
            </button>
          </div>

          {/* Live detection */}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            {url.trim() === '' ? (
              <span className="text-white/60">Platform detection happens instantly as you type.</span>
            ) : known ? (
              <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="chip !border-transparent !py-1" style={{ color: platformColor(detection.platform), backgroundColor: `${platformColor(detection.platform)}1a` }}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Detected: {PLATFORM_NAMES[detection.platform]} · {detection.type}
              </motion.span>
            ) : (
              <span className="chip !border-amber-400/25 !text-amber-200">
                <AlertCircle className="h-3.5 w-3.5" /> Not a recognised music link
              </span>
            )}
            {known && detection.platform !== 'direct' && detection.platform !== 'audiomack' && !connected && (
              <span className="text-white/65">Public link: full playlist import needs a connected account.</span>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/60">Try a sample</span>
            {SAMPLES.map((s) => (
              <button key={s.label} onClick={() => void inspect(s.url)} className="rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] text-white/55 transition hover:border-white/20 hover:text-white">
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Error */}
      <AnimatePresence>
        {error && (
          <motion.div role="alert" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mb-5 flex items-start gap-3 rounded-2xl border border-rose-500/25 bg-rose-950/40 px-4 py-3.5 text-sm text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">Could not load this link</p>
              <p className="mt-0.5 text-xs text-rose-100/90">{error}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Loading skeleton */}
      {loading && (
        <div className="glass mb-5 flex items-center gap-5 p-6">
          <div className="skeleton h-28 w-28 rounded-2xl" />
          <div className="flex-1 space-y-3">
            <div className="skeleton h-5 w-1/3 rounded-lg" />
            <div className="skeleton h-3.5 w-1/4 rounded-lg" />
            <div className="skeleton h-3 w-2/3 rounded-lg" />
            <div className="skeleton h-9 w-40 rounded-xl" />
          </div>
        </div>
      )}

      {/* Result */}
      <AnimatePresence mode="wait">
        {content && !loading && (
          <motion.div key={content.url + content.title} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3 }} className="glass overflow-hidden">
            <div className="relative flex flex-col gap-5 p-6 sm:flex-row">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[color:var(--accent-soft)] to-transparent" />
              <div className="relative shrink-0">
                <Artwork src={content.artworkUrl} seed={content.title} className="h-36 w-36 rounded-2xl shadow-xl ring-1 ring-white/10" iconClassName="h-12 w-12" />
              </div>
              <div className="relative min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip !border-transparent" style={{ color: platformColor(content.platform), backgroundColor: `${platformColor(content.platform)}1a` }}>
                    {platformName || 'Link'}
                  </span>
                  <span className="chip capitalize">{content.type}</span>
                  {content.downloadable && <span className="chip !border-emerald-400/25 !text-emerald-200">Downloadable audio</span>}
                  {content.tracks.length > 0 && <span className="chip">{pluralize(content.tracks.length, 'track')}</span>}
                </div>
                <h2 className="mt-3 font-display text-[24px] font-semibold leading-tight text-white">{content.title}</h2>
                {content.authorName && <p className="mt-1 text-sm text-white/55">{content.authorName}</p>}
                {content.description && <p className="mt-1 text-xs text-white/65">{content.description}</p>}

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  {content.importable && !added && (
                    <button className="btn-primary" onClick={() => void importContent()} disabled={importing}>
                      {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListPlus className="h-4 w-4" />}
                      {content.tracks.length > 1 ? `Add ${pluralize(content.tracks.length, 'track')} to library` : 'Add to library'}
                    </button>
                  )}
                  {added && (
                    <>
                      <span className="flex items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3 py-2 text-xs font-medium text-emerald-200">
                        <CheckCircle2 className="h-4 w-4" /> Added to your library
                      </span>
                      {added.playlistId && (
                        <button className="btn-ghost !py-2" onClick={() => navigate(`playlist/${added.playlistId}`)}>
                          Open playlist
                        </button>
                      )}
                    </>
                  )}
                  {content.downloadable && (
                    <button className="btn-primary" onClick={() => void download()} disabled={downloading}>
                      {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download file
                    </button>
                  )}
                  {content.platform !== 'direct' && content.platform !== 'unknown' && content.url && (
                    <button className="btn-ghost" onClick={() => void window.auralis.app.openExternal(content.url)}>
                      <ExternalLink className="h-4 w-4" /> Open on {platformName}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {content.notes && (
              <div className="border-t border-white/[0.06] px-6 py-4">
                <InfoNote tone={content.downloadable ? 'info' : 'warn'}>{content.notes}</InfoNote>
              </div>
            )}

            {content.tracks.length > 0 && (
              <div className="border-t border-white/[0.06] p-3">
                <p className="px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-white/60">Tracks in this {content.type}</p>
                <div className="max-h-[320px] space-y-0.5 overflow-y-auto">
                  {content.tracks.slice(0, 100).map((t, i) => (
                    <div key={`${t.externalId}-${i}`} className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-white/[0.04]">
                      <span className="w-6 text-right text-xs tabular-nums text-white/60">{i + 1}</span>
                      <Artwork src={t.artworkUrl} seed={t.title} className="h-9 w-9 rounded-md" iconClassName="h-3.5 w-3.5" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-white/85">{t.title}</p>
                        <p className="truncate text-[11px] text-white/65">{t.artist}</p>
                      </div>
                      {t.duration > 0 && <span className="text-[11px] tabular-nums text-white/60">{formatTime(t.duration)}</span>}
                      <button className="icon-btn h-7 w-7" onClick={() => t.externalUrl && void window.auralis.app.openExternal(t.externalUrl)} title={`Open on ${platformName}`} aria-label={`Open ${t.title} on ${platformName}`}>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                {content.tracks.length > 100 && <p className="px-3 py-2 text-[11px] text-white/60">Showing the first 100 of {content.tracks.length} tracks. All tracks are added when you import.</p>}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {!content && !loading && (
        <div className="grid gap-3 md:grid-cols-2">
          <InfoNote>
            <span className="flex items-start gap-2"><Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" /> <span><strong className="font-semibold text-white/80">What can be imported?</strong> Public track links import their details right away. Playlists, albums and search need a connected platform account in Settings → Connected Platforms.</span></span>
          </InfoNote>
          <InfoNote tone="warn">
            <span className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> <span><strong className="font-semibold text-white/80">What cannot be imported?</strong> Protected audio from streaming services. Auralis never downloads or extracts streams. Direct audio-file links (for example .mp3 or .wav) can be downloaded in Downloads.</span></span>
          </InfoNote>
        </div>
      )}
    </div>
  )
}
