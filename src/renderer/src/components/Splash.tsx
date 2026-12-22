import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Logo } from './Logo'
import { motionReduced } from '../store/settings'

const STEPS = ['Waking the library', 'Tuning the frequencies', 'Setting the stage']

export function Splash({ onDone }: { onDone: () => void }): React.JSX.Element {
  const reduced = useMemo(() => motionReduced(), [])
  const total = reduced ? 900 : 2600
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const start = performance.now()
    let raf = 0
    const tick = (now: number): void => {
      const p = Math.min(1, (now - start) / total)
      // ease-out cubic
      setProgress(1 - Math.pow(1 - p, 3))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const t = setTimeout(onDone, total + 120)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(t)
    }
  }, [onDone, total])

  const particles = useMemo(
    () =>
      Array.from({ length: reduced ? 0 : 26 }, (_, i) => ({
        id: i,
        left: (i * 37.7) % 100,
        top: (i * 53.3) % 100,
        size: 2 + ((i * 7) % 4),
        delay: (i % 9) * 0.45,
        duration: 5 + ((i * 3) % 7)
      })),
    [reduced]
  )

  const step = STEPS[Math.min(STEPS.length - 1, Math.floor(progress * STEPS.length))]

  return (
    <motion.div
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center overflow-hidden bg-[#04030b]"
      exit={{ opacity: 0, scale: 1.035, filter: 'blur(8px)' }}
      transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
    >
      {/* Flowing gradient field */}
      <div className="pointer-events-none absolute inset-0">
        <motion.div
          className="absolute -left-[15%] top-[-20%] h-[70vh] w-[70vh] rounded-full opacity-70 blur-[110px]"
          style={{ background: 'radial-gradient(circle, rgba(139,92,246,0.75), transparent 65%)' }}
          animate={reduced ? undefined : { x: ['0%', '22%', '4%'], y: ['0%', '10%', '0%'], scale: [1, 1.15, 1] }}
          transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute -right-[12%] top-[10%] h-[62vh] w-[62vh] rounded-full opacity-60 blur-[110px]"
          style={{ background: 'radial-gradient(circle, rgba(37,99,235,0.7), transparent 65%)' }}
          animate={reduced ? undefined : { x: ['0%', '-18%', '0%'], y: ['0%', '16%', '0%'], scale: [1.05, 0.95, 1.05] }}
          transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute bottom-[-25%] left-[28%] h-[60vh] w-[60vh] rounded-full opacity-50 blur-[110px]"
          style={{ background: 'radial-gradient(circle, rgba(192,132,252,0.6), transparent 65%)' }}
          animate={reduced ? undefined : { x: ['0%', '14%', '0%'], y: ['0%', '-12%', '0%'] }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
        />
        <div className="absolute inset-0 noise" />
      </div>

      {/* Particles */}
      {particles.map((p) => (
        <motion.span
          key={p.id}
          className="pointer-events-none absolute rounded-full bg-violet-200/70"
          style={{ left: `${p.left}%`, top: `${p.top}%`, width: p.size, height: p.size, boxShadow: '0 0 10px rgba(196,181,253,0.9)' }}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: [0, 0.85, 0], y: [20, -90, -180], x: [0, 12, 0] }}
          transition={{ duration: p.duration, repeat: Infinity, delay: p.delay, ease: 'easeInOut' }}
        />
      ))}

      {/* Logo */}
      <motion.div
        className="relative"
        initial={{ opacity: 0, scale: 0.72, filter: 'blur(12px)' }}
        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
      >
        <motion.div
          className="absolute -inset-10 rounded-full blur-3xl"
          style={{ background: 'radial-gradient(circle, rgba(139,92,246,0.55), transparent 70%)' }}
          animate={reduced ? undefined : { opacity: [0.55, 1, 0.55], scale: [0.95, 1.12, 0.95] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          animate={reduced ? undefined : { y: [0, -6, 0] }}
          transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
          className="relative"
        >
          <Logo size={128} className="drop-shadow-[0_0_45px_rgba(139,92,246,0.65)]" />
          {/* Orbiting ring */}
          {!reduced && (
            <motion.div
              className="absolute -inset-4 rounded-[38px] border border-violet-300/25"
              animate={{ rotate: 360 }}
              transition={{ duration: 9, repeat: Infinity, ease: 'linear' }}
            >
              <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-200 shadow-[0_0_12px_rgba(196,181,253,1)]" />
            </motion.div>
          )}
        </motion.div>
      </motion.div>

      {/* Wordmark */}
      <motion.h1
        className="text-gradient mt-8 font-display text-[44px] font-semibold tracking-[0.42em] pl-[0.42em]"
        initial={{ opacity: 0, y: 14, letterSpacing: '0.7em' }}
        animate={{ opacity: 1, y: 0, letterSpacing: '0.42em' }}
        transition={{ duration: 1, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
      >
        AURALIS
      </motion.h1>
      <motion.p
        className="mt-2 text-[13px] font-medium uppercase tracking-[0.34em] text-white/40"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, delay: 0.55 }}
      >
        Feel every frequency
      </motion.p>

      {/* Loader */}
      <motion.div
        className="mt-12 w-64"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.7, duration: 0.5 }}
      >
        <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${Math.round(progress * 100)}%`, background: 'linear-gradient(90deg, #8b5cf6, #c084fc, #60a5fa)', boxShadow: '0 0 14px rgba(139,92,246,0.9)' }}
          />
        </div>
        <div className="mt-3 flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.18em] text-white/40">
          <span>{step}…</span>
          <span className="tabular-nums text-white/60">{Math.round(progress * 100)}%</span>
        </div>
        <div className="mt-5 flex items-center justify-center gap-1.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <motion.span
              key={i}
              className="w-1 rounded-full bg-gradient-to-t from-violet-500 to-sky-300"
              animate={reduced ? undefined : { height: [5, 16, 7, 13, 5] }}
              transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.11, ease: 'easeInOut' }}
            />
          ))}
        </div>
      </motion.div>
    </motion.div>
  )
}
