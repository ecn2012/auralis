import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { motion } from 'framer-motion'

export function PageHeader({ title, subtitle, actions, icon: Icon }: { title: string; subtitle?: string; actions?: ReactNode; icon?: React.ComponentType<{ className?: string }> }): React.JSX.Element {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 pt-1">
      <div className="min-w-0">
        <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="text-gradient flex items-center gap-3 font-display text-[30px] font-semibold tracking-tight">
          {Icon && (
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.05]">
              <Icon className="h-5 w-5 text-[color:var(--accent)]" />
            </span>
          )}
          {title}
        </motion.h1>
        {subtitle && (
          <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.06 }} className="mt-1.5 text-sm text-white/45">
            {subtitle}
          </motion.p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Section({
  title,
  subtitle,
  actionLabel,
  onAction,
  children
}: {
  title: string
  subtitle?: string
  actionLabel?: string
  onAction?: () => void
  children: ReactNode
}): React.JSX.Element {
  return (
    <section className="mb-8">
      <div className="mb-3.5 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[19px] font-semibold tracking-tight text-white">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-white/40">{subtitle}</p>}
        </div>
        {onAction && (
          <button onClick={onAction} className="group flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-white/45 transition hover:bg-white/[0.05] hover:text-white">
            {actionLabel || 'See all'}
            <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

export function CardRow({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="-mx-2 flex gap-4 overflow-x-auto px-2 pb-2 pt-2 [scrollbar-width:thin]">{children}</div>
}

export function InfoNote({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }): React.JSX.Element {
  return (
    <div
      className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
        tone === 'warn' ? 'border-amber-400/20 bg-amber-400/[0.06] text-amber-100/75' : 'border-sky-400/15 bg-sky-400/[0.05] text-sky-100/70'
      }`}
    >
      {children}
    </div>
  )
}

export function StatCard({ label, value, sub, icon: Icon }: { label: string; value: string; sub?: string; icon?: React.ComponentType<{ className?: string }> }): React.JSX.Element {
  return (
    <div className="glass relative overflow-hidden p-4">
      <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-[color:var(--accent-soft)] blur-2xl" />
      <div className="relative flex items-start justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/40">{label}</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-white">{value}</p>
          {sub && <p className="mt-1 text-[11px] text-white/40">{sub}</p>}
        </div>
        {Icon && (
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05]">
            <Icon className="h-4 w-4 text-[color:var(--accent)]" />
          </span>
        )}
      </div>
    </div>
  )
}
