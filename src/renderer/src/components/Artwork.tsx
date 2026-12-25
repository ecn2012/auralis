import { useEffect, useState } from 'react'
import { Music2 } from 'lucide-react'
import { cn, gradientFor } from '../lib/utils'

interface ArtworkProps {
  src?: string | null
  alt?: string
  seed?: string
  className?: string
  iconClassName?: string
  rounded?: string
}

export function Artwork({ src, alt = '', seed = 'auralis', className, iconClassName, rounded = 'rounded-xl' }: ArtworkProps): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  const showImage = !!src && !failed
  return (
    <div
      className={cn('relative shrink-0 overflow-hidden bg-white/[0.04]', rounded, className)}
      style={!showImage ? { backgroundImage: gradientFor(seed) } : undefined}
    >
      {showImage ? (
        <img
          src={src as string}
          alt={alt}
          draggable={false}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <>
          <div className="absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-black/30" />
          <div className="absolute inset-0 flex items-center justify-center">
            <Music2 className={cn('text-white/70 drop-shadow-lg', iconClassName || 'h-1/3 w-1/3')} strokeWidth={1.6} />
          </div>
        </>
      )}
    </div>
  )
}
