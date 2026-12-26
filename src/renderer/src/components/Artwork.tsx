import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Loader2, Music2 } from 'lucide-react'
import { cn, gradientFor } from '../lib/utils'

interface ArtworkProps {
  src?: string | null
  alt?: string
  seed?: string
  className?: string
  iconClassName?: string
  rounded?: string
  /** Fade between images when the source changes. Use for large artwork (Now Playing). */
  animateChange?: boolean
  /** Show a soft loading state while the image downloads. */
  showLoader?: boolean
}

/** True once this URL has finished loading in this renderer, so later swaps are instant. */
const loadedCache = new Map<string, boolean>()

export function Artwork({ src, alt = '', seed = 'auralis', className, iconClassName, rounded = 'rounded-xl', animateChange = false, showLoader = false }: ArtworkProps): React.JSX.Element {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const [shownSrc, setShownSrc] = useState<string | null>(() => (src && loadedCache.get(src) ? src : null))
  const showImage = !!src && failedSrc !== src

  useEffect(() => {
    if (!showImage || !src) {
      setShownSrc(null)
      return
    }
    if (shownSrc === src) return
    if (loadedCache.get(src)) {
      setShownSrc(src)
      return
    }
    let cancelled = false
    const probe = new Image()
    probe.onload = () => {
      loadedCache.set(src, true)
      if (!cancelled) setShownSrc(src)
    }
    probe.onerror = () => {
      if (!cancelled) {
        setShownSrc(null)
        setFailedSrc(src)
      }
    }
    probe.src = src
    return () => {
      cancelled = true
    }
  }, [src, showImage, shownSrc])

  const isLoaded = !!src && loadedSrc === src
  const img = shownSrc ? (
    animateChange ? (
      <motion.img
        key={shownSrc}
        src={shownSrc}
        alt={alt}
        draggable={false}
        decoding="async"
        onLoad={() => setLoadedSrc(shownSrc)}
        onError={() => setFailedSrc(shownSrc)}
        initial={{ opacity: 0, scale: 1.05 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="absolute inset-0 h-full w-full object-cover"
      />
    ) : (
      <img
        key={shownSrc}
        src={shownSrc}
        alt={alt}
        draggable={false}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoadedSrc(shownSrc)}
        onError={() => setFailedSrc(shownSrc)}
        className="absolute inset-0 h-full w-full object-cover"
      />
    )
  ) : null

  return (
    <div className={cn('relative shrink-0 overflow-hidden bg-white/[0.04]', rounded, className)} style={{ backgroundImage: gradientFor(seed) }}>
      <div className="absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-black/30" aria-hidden="true" />
      {animateChange ? <AnimatePresence initial={false}>{img}</AnimatePresence> : img}
      {showLoader && showImage && !isLoaded && (
        <div className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/45 p-1.5" aria-hidden="true">
          <Loader2 className={cn('animate-spin text-white/80', iconClassName || 'h-4 w-4')} />
        </div>
      )}
      {!shownSrc && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Music2 className={cn('text-white/70 drop-shadow-lg', iconClassName || 'h-1/3 w-1/3')} strokeWidth={1.6} aria-hidden="true" />
        </div>
      )}
    </div>
  )
}
