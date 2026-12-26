import { useEffect, useRef } from 'react'
import type { VisualizerStyle } from '@shared/player-extra'
import { engine } from '../lib/audio'
import { motionReduced } from '../store/settings'

export type { VisualizerStyle }

interface VisualizerProps {
  style?: VisualizerStyle
  active?: boolean
  className?: string
  height?: number
  showIdle?: boolean
}

function readAccent(): [number, number, number] {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim()
  const parts = raw.split(',').map((p) => Number(p.trim()))
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) return [parts[0], parts[1], parts[2]]
  return [139, 92, 246]
}

/**
 * Canvas audio visualiser driven by the real AnalyserNode. When nothing is playing it
 * falls back to a calm idle animation so the UI never looks dead. The render loop pauses
 * while the window is hidden and does not run when there is nothing to draw.
 */
export function Visualizer({ style = 'bars', active = false, className, height = 160, showIdle = true }: VisualizerProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const freq = new Uint8Array(new ArrayBuffer(256))
    const wave = new Uint8Array(new ArrayBuffer(512))
    let raf = 0
    let running = false
    let width = 0
    let heightPx = 0
    let accent = readAccent()
    let frame = 0
    const peaks = new Float32Array(96)

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(1.5, window.devicePixelRatio || 1)
      width = Math.max(1, Math.floor(rect.width))
      heightPx = Math.max(1, Math.floor(rect.height))
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(heightPx * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    resize()

    let barGradient: CanvasGradient | null = null
    const draw = (): void => {
      if (document.hidden) {
        running = false
        return
      }
      frame++
      if (frame % 60 === 0) {
        accent = readAccent()
        barGradient = null
      }
      const [r, g, b] = accent
      const t = performance.now() / 1000
      const reduced = motionReduced()
      const hasAudio = activeRef.current && engine.getAnalyser() !== null
      const gotFreq = hasAudio ? engine.getSpectrum(freq) : false
      const gotWave = hasAudio ? engine.getWaveform(wave) : false
      // Idle decoration is drawn at ~30fps to save CPU/GPU.
      if (!gotFreq && !gotWave && showIdle && frame % 2 === 1) {
        raf = requestAnimationFrame(draw)
        return
      }
      ctx.clearRect(0, 0, width, heightPx)

      if (!gotFreq && !gotWave && !showIdle) {
        raf = requestAnimationFrame(draw)
        return
      }

      const idle = (i: number, n: number): number => {
        if (reduced) return 0.25
        return (Math.sin(t * 1.6 + i * 0.35) * 0.5 + 0.5) * (0.35 + 0.25 * Math.sin(t * 0.7 + i * 0.12))
      }

      if (style === 'bars' || style === 'spectrum') {
        const count = style === 'bars' ? 48 : 80
        const gap = style === 'bars' ? 0.32 : 0.18
        const barW = width / count
        // One gradient per frame instead of one per bar.
        if (!barGradient) {
          const grad = ctx.createLinearGradient(0, heightPx, 0, heightPx - heightPx * 0.95)
          grad.addColorStop(0, `rgba(${r},${g},${b},0.85)`)
          grad.addColorStop(0.6, `rgba(${Math.min(255, r + 40)},${Math.min(255, g + 40)},255,0.85)`)
          grad.addColorStop(1, 'rgba(147,197,253,0.95)')
          barGradient = grad
        }
        for (let i = 0; i < count; i++) {
          let v: number
          if (gotFreq) {
            const idx = Math.floor(Math.pow(i / count, 1.6) * 150) + 2
            v = (freq[idx] ?? 0) / 255
            v = Math.pow(v, 1.35)
          } else {
            v = idle(i, count) * 0.55
          }
          const prev = peaks[i] ?? 0
          const peak = Math.max(v, prev - 0.012)
          peaks[i] = peak
          const h = Math.max(2, v * (heightPx - 14))
          const x = i * barW
          const w = Math.max(1, barW * (1 - gap))
          ctx.fillStyle = barGradient
          ctx.beginPath()
          const radius = Math.min(w / 2, 4)
          const y = heightPx - h - 6
          ctx.roundRect(x, y, w, h, radius)
          ctx.fill()
          if (style === 'spectrum') {
            ctx.fillStyle = `rgba(${r},${g},${b},0.16)`
            ctx.beginPath()
            ctx.roundRect(x, heightPx - h * 0.5 - 4, w, h * 0.5, radius)
            ctx.fill()
            ctx.fillStyle = 'rgba(255,255,255,0.55)'
            const py = heightPx - Math.max(2, peak * (heightPx - 14)) - 8
            ctx.beginPath()
            ctx.roundRect(x, py, w, 2, 1)
            ctx.fill()
          }
        }
      } else if (style === 'mirror') {
        // Mirrored bars around a centre line.
        const count = 56
        const barW = width / count
        const cy = heightPx / 2
        if (!barGradient) {
          const grad = ctx.createLinearGradient(0, 0, 0, heightPx)
          grad.addColorStop(0, `rgba(${r},${g},${b},0.35)`)
          grad.addColorStop(0.5, `rgba(${Math.min(255, r + 50)},${Math.min(255, g + 40)},255,0.95)`)
          grad.addColorStop(1, `rgba(${r},${g},${b},0.35)`)
          barGradient = grad
        }
        ctx.fillStyle = barGradient
        for (let i = 0; i < count; i++) {
          let v: number
          if (gotFreq) {
            const idx = Math.floor(Math.pow(i / count, 1.5) * 140) + 2
            v = Math.pow((freq[idx] ?? 0) / 255, 1.3)
          } else {
            v = idle(i, count) * 0.6
          }
          const half = Math.max(2, v * (heightPx / 2 - 6))
          const x = i * barW + barW * 0.16
          const w = Math.max(1, barW * 0.68)
          ctx.beginPath()
          ctx.roundRect(x, cy - half, w, half * 2, Math.min(w / 2, 4))
          ctx.fill()
        }
        ctx.fillStyle = 'rgba(255,255,255,0.12)'
        ctx.fillRect(0, cy - 0.5, width, 1)
      } else if (style === 'particles') {
        // A soft glowing ring with frequency-driven dots around it.
        const cx = width / 2
        const cy = heightPx / 2
        const base = Math.max(8, Math.min(width, heightPx) * 0.18)
        const dots = 64
        const span = Math.max(8, Math.min(width, heightPx) * 0.22)
        const bass = gotFreq ? (freq[4] ?? 0) / 255 : idle(0, 1) * 0.5
        ctx.beginPath()
        ctx.arc(cx, cy, base * (0.82 + bass * 0.35), 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${r},${g},${b},0.12)`
        ctx.fill()
        for (let i = 0; i < dots; i++) {
          let v: number
          if (gotFreq) {
            const idx = Math.floor(Math.pow(i / dots, 1.3) * 120) + 2
            v = Math.pow((freq[idx] ?? 0) / 255, 1.25)
          } else {
            v = idle(i, dots) * 0.5
          }
          const angle = (i / dots) * Math.PI * 2 + (reduced ? 0 : t * 0.12)
          const dist = base + (gotFreq ? Math.sin(t * 2 + i) * 2 : 0) + v * span
          const x = cx + Math.cos(angle) * dist
          const y = cy + Math.sin(angle) * dist
          const dotR = 1.4 + v * 2.6
          ctx.beginPath()
          ctx.arc(x, y, dotR, 0, Math.PI * 2)
          ctx.fillStyle = `rgba(${Math.min(255, r + 30 + i * 2)},${Math.min(255, g + 40)},${Math.min(255, b + i * 2)},${0.35 + v * 0.55})`
          ctx.fill()
        }
      } else if (style === 'wave') {
        const n = 128
        ctx.lineWidth = 2.2
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        const grad = ctx.createLinearGradient(0, 0, width, 0)
        grad.addColorStop(0, `rgba(${r},${g},${b},0.95)`)
        grad.addColorStop(0.5, 'rgba(196,181,253,0.95)')
        grad.addColorStop(1, 'rgba(96,165,250,0.95)')
        ctx.strokeStyle = grad
        ctx.shadowColor = `rgba(${r},${g},${b},0.65)`
        ctx.shadowBlur = 14
        ctx.beginPath()
        for (let i = 0; i <= n; i++) {
          const p = i / n
          let amp: number
          if (gotWave) {
            const idx = Math.floor(p * (wave.length - 1))
            amp = ((wave[idx] ?? 128) - 128) / 128
          } else {
            amp = reduced ? Math.sin(p * Math.PI) * 0.12 : Math.sin(p * 9 + t * 2.2) * 0.16 * Math.sin(p * Math.PI) + Math.sin(p * 21 - t * 3.1) * 0.05 * Math.sin(p * Math.PI)
          }
          const x = p * width
          const y = heightPx / 2 + amp * heightPx * 0.42
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
        ctx.shadowBlur = 0
      } else if (style === 'circular') {
        const cx = width / 2
        const cy = heightPx / 2
        const radius = Math.max(10, Math.min(width, heightPx) * 0.23)
        const bars = 72
        ctx.lineCap = 'round'
        for (let i = 0; i < bars; i++) {
          const angle = (i / bars) * Math.PI * 2 - Math.PI / 2
          let v: number
          if (gotFreq) {
            const idx = Math.floor(Math.pow(i / bars, 1.2) * 80) + 2
            v = Math.pow((freq[idx] ?? 0) / 255, 1.3)
          } else {
            v = idle(i, bars) * 0.5
          }
          const len = 4 + v * Math.min(width, heightPx) * 0.2
          const x1 = cx + Math.cos(angle) * radius
          const y1 = cy + Math.sin(angle) * radius
          const x2 = cx + Math.cos(angle) * (radius + len)
          const y2 = cy + Math.sin(angle) * (radius + len)
          ctx.strokeStyle = `rgba(${Math.min(255, r + (i % 2) * 20)},${Math.min(255, g + 30)},255,${0.45 + v * 0.55})`
          ctx.lineWidth = 3
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo(x2, y2)
          ctx.stroke()
        }
        // Inner glowing ring
        ctx.beginPath()
        ctx.arc(cx, cy, radius - 4, 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(${r},${g},${b},0.35)`
        ctx.lineWidth = 1.5
        ctx.stroke()
      }

      raf = requestAnimationFrame(draw)
    }
    const start = (): void => {
      if (running) return
      running = true
      raf = requestAnimationFrame(draw)
    }
    const stop = (): void => {
      running = false
      cancelAnimationFrame(raf)
    }
    const onVisibility = (): void => {
      if (document.hidden) stop()
      else start()
    }
    document.addEventListener('visibilitychange', onVisibility)
    // No loop at all when the visualiser is disabled and idle decoration is off.
    if (activeRef.current || showIdle) start()
    return () => {
      stop()
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [style, showIdle, active])

  return <canvas ref={canvasRef} className={className} style={{ width: '100%', height }} aria-hidden="true" />
}
