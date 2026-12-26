import { useState } from 'react'
import { decodeBlurHash } from 'fast-blurhash'
import { ImageOff } from 'lucide-react'

import type { BaseItemDto } from '@/types/jellyfin'
import { getBestImageUrl, getImageBlurhash } from '@/services/items/images'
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
  /** On screen when the page opens, so it loads before the other images */
  isFirstShown?: boolean
}

/** Sharper than twice the size, a poster looks the same and loads longer. */
const PIXEL_RATIO = Math.min(window.devicePixelRatio || 1, 2)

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
 * Resolves the item's image source. A failed direct load is retried once through a blob URL (authenticated fetch); a
 * failure of that retry is final.
 */
function useItemImageSource(
  item: BaseItemDto,
  maxWidth: number,
  maxHeight: number | undefined,
) {
  const [failedSource, setFailedSource] = useState<string | null>(null)
  const [blobFallbackSource, setBlobFallbackSource] = useState<string | null>(
    null,
  )

  const rawImageUrl =
    getBestImageUrl(
      item,
      // Jellyfin refuses a size that is not a whole number.
      Math.round(maxWidth * PIXEL_RATIO),
      maxHeight && Math.round(maxHeight * PIXEL_RATIO),
    ) ?? null
  const useBlobFallback =
    rawImageUrl !== null && blobFallbackSource === rawImageUrl
  const blobImageUrl = useBlobUrl(useBlobFallback ? rawImageUrl : null)
  const imageUrl = useBlobFallback ? blobImageUrl : rawImageUrl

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
    hasFinalImageError: imageUrl !== null && failedSource === imageUrl,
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
  isFirstShown = false,
}: ItemImageProps) {
  const { rawImageUrl, imageUrl, hasFinalImageError, handleError } =
    useItemImageSource(item, maxWidth, maxHeight)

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
          src={imageUrl}
          alt={displayAlt}
          width={1}
          height={1}
          loading={isFirstShown ? 'eager' : 'lazy'}
          fetchPriority={isFirstShown ? 'high' : undefined}
          decoding="async"
          onError={handleError}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}
    </div>
  )
}
