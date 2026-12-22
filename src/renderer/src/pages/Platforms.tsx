import { useState } from 'react'
import { motion } from 'framer-motion'
import { AlertCircle, Check, ExternalLink, Link2, Loader2, Plug, RefreshCw, ShieldCheck, Unplug } from 'lucide-react'
import type { PlatformStatus } from '@shared/types'
import { usePlatforms } from '../store/features'
import { useUI } from '../store/ui'
import { PageHeader, InfoNote } from '../components/Page'
import { cn, formatDate, platformColor } from '../lib/utils'

function PlatformGlyph({ status, size = 'h-12 w-12' }: { status: PlatformStatus; size?: string }): React.JSX.Element {
  return (
    <span className={cn('relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl text-lg font-bold text-white shadow-lg', size)} style={{ background: `linear-gradient(135deg, ${platformColor(status.id)}, ${platformColor(status.id)}66)` }}>
      <span className="absolute inset-0 bg-gradient-to-br from-white/25 to-transparent" />
      <span className="relative">{status.name.charAt(0)}</span>
    </span>
  )
}

const STATE_STYLE: Record<PlatformStatus['state'], { label: string; className: string }> = {
  connected: { label: 'Connected', className: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200' },
  disconnected: { label: 'Not connected', className: 'border-white/10 bg-white/[0.04] text-white/50' },
  'needs-config': { label: 'Needs developer credentials', className: 'border-amber-400/25 bg-amber-400/10 text-amber-200' },
  expired: { label: 'Session expired — reconnect', className: 'border-rose-400/25 bg-rose-400/10 text-rose-200' },
  error: { label: 'Error', className: 'border-rose-400/25 bg-rose-400/10 text-rose-200' },
  'link-only': { label: 'Link detection only', className: 'border-sky-400/20 bg-sky-400/[0.07] text-sky-200/80' }
}

const CAP_LABELS: Array<{ key: keyof PlatformStatus['capabilities']; label: string }> = [
  { key: 'auth', label: 'OAuth sign-in' },
  { key: 'metadata', label: 'Metadata lookup' },
  { key: 'search', label: 'Search' },
  { key: 'playlists', label: 'Playlist import' },
  { key: 'playbackHandoff', label: 'Opens on platform' },
  { key: 'playback', label: 'In-app playback' },
  { key: 'downloads', label: 'Audio downloads' }
]

export function PlatformsPage(): React.JSX.Element {
  const platforms = usePlatforms((s) => s.platforms)
  const loading = usePlatforms((s) => s.loading)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useUI((s) => s.toast)
  const navigate = useUI((s) => s.navigate)

  const connect = async (p: PlatformStatus): Promise<void> => {
    setBusy(p.id)
    try {
      await window.auralis.platforms.connect(p.id)
      await usePlatforms.getState().refresh()
      toast(`${p.name} connected.`, 'success')
    } catch (err) {
      toast((err as Error).message || `Could not connect ${p.name}.`, 'error')
    } finally {
      setBusy(null)
    }
  }

  const disconnect = async (p: PlatformStatus): Promise<void> => {
    setBusy(p.id)
    try {
      await window.auralis.platforms.disconnect(p.id)
      await usePlatforms.getState().refresh()
      toast(`${p.name} disconnected.`, 'info')
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <PageHeader
        icon={Plug}
        title="Connected Platforms"
        subtitle="Link the music services you use. Each platform exposes only the features its official API allows."
        actions={
          <>
            <button className="btn-ghost" onClick={() => navigate('import')}>
              <Link2 className="h-4 w-4" /> Import from link
            </button>
            <button className="btn-ghost" onClick={() => void usePlatforms.getState().refresh()}>
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} /> Refresh
            </button>
          </>
        }
      />

      <div className="mb-6 grid gap-3 lg:grid-cols-2">
        <InfoNote>
          <span className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Auralis uses official APIs and OAuth. Tokens are encrypted with Windows DPAPI (via Electron safeStorage) and stored on this PC. Passwords are never requested or stored. Connections are only shown as active after authentication really succeeds.
            </span>
          </span>
        </InfoNote>
        <InfoNote tone="warn">
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Streaming services protect their audio. Auralis imports metadata and opens tracks on the original platform; it does not download or extract protected streams. Developer credentials come from your own <code className="rounded bg-black/30 px-1">.env</code> file (see <code className="rounded bg-black/30 px-1">.env.example</code>).
            </span>
          </span>
        </InfoNote>
      </div>

      {loading && platforms.length === 0 ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="glass h-72 p-5">
              <div className="skeleton mb-4 h-12 w-12 rounded-2xl" />
              <div className="skeleton mb-2 h-5 w-1/2 rounded-lg" />
              <div className="skeleton h-3 w-3/4 rounded-lg" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {platforms.map((p, i) => {
            const state = STATE_STYLE[p.state] || STATE_STYLE.disconnected
            const caps = CAP_LABELS.filter((c) => p.capabilities[c.key])
            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: i * 0.05 }}
                className="glass relative flex flex-col overflow-hidden p-5"
              >
                <div className="pointer-events-none absolute -right-16 -top-20 h-44 w-44 rounded-full blur-2xl" style={{ background: `radial-gradient(circle, ${platformColor(p.id)}44, transparent 65%)` }} />
                <div className="relative flex items-start gap-3.5">
                  <PlatformGlyph status={p} />
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-[17px] font-semibold text-white">{p.name}</h2>
                    <span className={cn('mt-1 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold', state.className)}>
                      {p.connected && <Check className="h-3 w-3" />}
                      {state.label}
                    </span>
                  </div>
                </div>

                <p className="relative mt-3.5 text-[12.5px] leading-relaxed text-white/50">{p.description}</p>

                {p.connected && p.account && (
                  <div className="relative mt-3.5 flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.035] p-2.5">
                    {p.account.avatarUrl ? (
                      <img src={p.account.avatarUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-sm font-semibold text-white/80">{p.account.displayName.charAt(0).toUpperCase()}</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-white/90">{p.account.displayName}</p>
                      <p className="truncate text-[11px] text-white/40">{p.account.email || p.account.plan || `Connected ${formatDate(p.connectedAt)}`}</p>
                    </div>
                    <span className="chip !py-0.5 !text-[10px] text-emerald-200">Synced</span>
                  </div>
                )}

                <div className="relative mt-3.5 flex flex-wrap gap-1.5">
                  {caps.map((c) => (
                    <span key={c.key} className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-0.5 text-[10.5px] font-medium text-white/55">
                      {c.label}
                    </span>
                  ))}
                </div>

                {!p.configured && p.requiredEnv.length > 0 && (
                  <div className="relative mt-3.5 rounded-xl border border-amber-400/15 bg-amber-400/[0.05] p-2.5">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-200/70">Required in .env</p>
                    {p.requiredEnv.map((env) => (
                      <code key={env} className="mt-1 block truncate text-[11px] text-amber-100/80">
                        {env}
                      </code>
                    ))}
                  </div>
                )}

                <p className="relative mt-3 text-[11px] leading-relaxed text-white/35">{p.notes}</p>

                <div className="relative mt-auto flex items-center gap-2 pt-4">
                  {p.connected ? (
                    <>
                      <button className="btn-ghost flex-1 !py-2 !text-xs" onClick={() => void disconnect(p)} disabled={busy === p.id}>
                        {busy === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />} Disconnect
                      </button>
                      {p.requiredEnv.length > 0 && (
                        <button className="btn-ghost !px-3 !py-2 !text-xs" onClick={() => void connect(p)} disabled={busy === p.id} title="Reconnect">
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  ) : p.id === 'audiomack' ? (
                    <button className="btn-ghost flex-1 !py-2 !text-xs" onClick={() => navigate('import')}>
                      <Link2 className="h-3.5 w-3.5" /> Use for links
                    </button>
                  ) : p.configured ? (
                    <button className="btn-primary flex-1 !py-2 !text-xs" onClick={() => void connect(p)} disabled={busy === p.id}>
                      {busy === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />} {p.state === 'expired' ? 'Reconnect' : `Connect ${p.name}`}
                    </button>
                  ) : (
                    <button className="btn-ghost flex-1 !py-2 !text-xs" disabled title="Add the required credentials to your .env file first">
                      <ExternalLink className="h-3.5 w-3.5" /> Configure to connect
                    </button>
                  )}
                </div>
              </motion.div>
            )
          })}
        </div>
      )}
    </div>
  )
}
