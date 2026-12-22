import { useId } from 'react'

export function Logo({ size = 40, className }: { size?: number; className?: string }): React.JSX.Element {
  const id = useId().replace(/:/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`bg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1b1040" />
          <stop offset="0.5" stopColor="#0b0720" />
          <stop offset="1" stopColor="#04030c" />
        </linearGradient>
        <linearGradient id={`ring-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c084fc" />
          <stop offset="0.5" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#3b82f6" />
        </linearGradient>
        <linearGradient id={`wave-${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f0abfc" />
          <stop offset="0.5" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#60a5fa" />
        </linearGradient>
      </defs>
      <rect x="32" y="32" width="960" height="960" rx="220" fill={`url(#bg-${id})`} />
      <rect x="48" y="48" width="928" height="928" rx="206" fill="none" stroke={`url(#ring-${id})`} strokeOpacity="0.5" strokeWidth="10" />
      <circle cx="512" cy="512" r="290" fill="none" stroke={`url(#ring-${id})`} strokeOpacity="0.3" strokeWidth="14" />
      <circle cx="512" cy="512" r="212" fill="none" stroke={`url(#ring-${id})`} strokeOpacity="0.7" strokeWidth="18" />
      <g stroke={`url(#wave-${id})`} strokeWidth="34" strokeLinecap="round" fill="none">
        <line x1="330" y1="512" x2="330" y2="512" />
        <line x1="392" y1="452" x2="392" y2="572" />
        <line x1="454" y1="402" x2="454" y2="622" />
        <line x1="516" y1="348" x2="516" y2="676" />
        <line x1="578" y1="410" x2="578" y2="614" />
        <line x1="640" y1="462" x2="640" y2="562" />
        <line x1="696" y1="512" x2="696" y2="512" />
      </g>
    </svg>
  )
}
