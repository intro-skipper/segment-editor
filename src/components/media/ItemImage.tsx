import { useRef, useState } from 'react'
import { decodeBlurHash } from 'fast-blurhash'
import { ImageOff } from 'lucide-react'

import type { BaseItemDto } from '@/types/jellyfin'
import { getBestImageUrl, getImageBlurhash } from '@/services/video/api'
import { useBlobUrl } from '@/hooks/useBlobUrl'
import { cn } from '@/lib/utils'
import { PAGE_SIZE_OPTIONS } from '@/stores/session-store'

interface ItemImageProps {
  /** The Jellyfin item to display an image for */
  item: BaseItemDto
  /** Maximum width for the image */
  maxWidth?: number
  /** Maximum height for the image */
  maxHeight?: number
  /** Additional CSS classes */
  className?: string
  /** Aspect ratio class (e.g., 'aspect-video', 'aspect-square') */
  aspectRatio?: string
}

const blurhashCache = new Map<string, string>()
// Holds a full library page, so rendering one never evicts its own entries.
const MAX_CACHE_SIZE = Math.max(...PAGE_SIZE_OPTIONS)

function decodeBlurhashToDataUrl(
  blurhash: string,
  width: number = 32,
  height: number = 32,
): string | null {
  const cacheKey = `${blurhash}-${width}-${height}`
  const cached = blurhashCache.get(cacheKey)
  if (cached) return cached

  try {
    const pixels = decodeBlurHash(blurhash, width, height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    // Keeps the canvas off the GPU: toDataURL would wait on a readback per image.
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null

    const imageData = ctx.createImageData(width, height)
    imageData.data.set(pixels)
    ctx.putImageData(imageData, 0, 0)

    const dataUrl = canvas.toDataURL()

    if (blurhashCache.size >= MAX_CACHE_SIZE) {
      const firstKey = blurhashCache.keys().next().value
      if (firstKey) blurhashCache.delete(firstKey)
    }
    blurhashCache.set(cacheKey, dataUrl)

    return dataUrl
  } catch {
    return null
  }
}

/**
 * Resolves the item's image source and tracks its load lifecycle. A failed
 * direct load is retried once through a blob URL (authenticated fetch); a
 * failure of that retry is final.
 */
function useItemImageSource(
  item: BaseItemDto,
  maxWidth: number,
  maxHeight: number | undefined,
) {
  const [loadedSource, setLoadedSource] = useState<string | null>(null)
  const [failedSource, setFailedSource] = useState<string | null>(null)
  const [blobFallbackSource, setBlobFallbackSource] = useState<string | null>(
    null,
  )

  const rawImageUrl = getBestImageUrl(item, maxWidth, maxHeight) ?? null
  const useBlobFallback =
    rawImageUrl !== null && blobFallbackSource === rawImageUrl
  const blobImageUrl = useBlobUrl(useBlobFallback ? rawImageUrl : null)
  const imageUrl = useBlobFallback ? blobImageUrl : rawImageUrl

  const handleLoad = (event: React.SyntheticEvent<HTMLImageElement>) => {
    const src = event.currentTarget.currentSrc || imageUrl
    if (!src) return
    setLoadedSource(src)
    setFailedSource((previous) => (previous === src ? null : previous))
  }

  const handleError = (event: React.SyntheticEvent<HTMLImageElement>) => {
    const failedUrl = event.currentTarget.currentSrc || imageUrl

    if (!useBlobFallback && rawImageUrl) {
      setBlobFallbackSource(rawImageUrl)
      return
    }

    if (failedUrl) {
      setFailedSource(failedUrl)
    }
  }

  return {
    rawImageUrl,
    imageUrl,
    isLoaded: imageUrl !== null && loadedSource === imageUrl,
    hasFinalImageError: imageUrl !== null && failedSource === imageUrl,
    /** For images that were already complete when the element mounted. */
    markLoaded: setLoadedSource,
    handleLoad,
    handleError,
  }
}

function ItemImageFallback({
  aspectRatio,
  className,
}: Pick<ItemImageProps, 'aspectRatio' | 'className'>) {
  return (
    <div
      className={cn(
        'bg-muted flex items-center justify-center rounded-lg overflow-clip',
        aspectRatio,
        className,
      )}
    >
      <ImageOff
        className="size-8 text-muted-foreground/50"
        aria-hidden="true"
      />
    </div>
  )
}

export function ItemImage({
  item,
  maxWidth = 300,
  maxHeight,
  className,
  aspectRatio = 'aspect-2/3',
}: ItemImageProps) {
  const imgRef = useRef<HTMLImageElement>(null)
  const {
    rawImageUrl,
    imageUrl,
    isLoaded,
    hasFinalImageError,
    markLoaded,
    handleLoad,
    handleError,
  } = useItemImageSource(item, maxWidth, maxHeight)

  const blurhash = getImageBlurhash(item) ?? null
  const blurhashDataUrl = blurhash ? decodeBlurhashToDataUrl(blurhash) : null

  const imageKey = imageUrl || rawImageUrl || item.Id
  const displayAlt = item.Name || 'Media item'

  const shouldShowFallback =
    (!imageUrl && !blurhashDataUrl) || hasFinalImageError

  if (shouldShowFallback) {
    return <ItemImageFallback aspectRatio={aspectRatio} className={className} />
  }

  return (
    <div
      key={imageKey}
      className={cn(
        'relative overflow-clip rounded-lg bg-muted',
        aspectRatio,
        className,
      )}
    >
      {/* Stays under the photo so the photo fades in over it, not over bg-muted. */}
      {blurhashDataUrl && (
        <img
          src={blurhashDataUrl}
          alt=""
          width={1}
          height={1}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}

      {imageUrl && (
        <img
          ref={(el) => {
            imgRef.current = el
            if (el?.complete && el.naturalWidth > 0) {
              markLoaded(el.currentSrc || imageUrl)
            }
          }}
          src={imageUrl}
          alt={displayAlt}
          width={1}
          height={1}
          loading="lazy"
          decoding="async"
          onLoad={handleLoad}
          onError={handleError}
          className={cn(
            'absolute inset-0 w-full h-full object-cover transition-opacity duration-300',
            isLoaded ? 'opacity-100' : 'opacity-0',
          )}
        />
      )}
    </div>
  )
}
