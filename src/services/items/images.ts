import type { BaseItemDto, ImageType } from '@/types/jellyfin'
import { buildApiUrl, getCredentials } from '@/services/jellyfin'

type ImageCandidate = { itemId: string; imageType: ImageType; tag?: string }

function getImageUrl(
  { itemId, imageType, tag }: ImageCandidate,
  maxWidth?: number,
  maxHeight?: number,
): string {
  const query = new URLSearchParams({ quality: '90' })
  if (maxWidth != null) query.set('maxWidth', String(maxWidth))
  if (maxHeight != null) query.set('maxHeight', String(maxHeight))
  if (tag) query.set('tag', tag)

  const { serverAddress, accessToken } = getCredentials()
  return buildApiUrl({
    serverAddress,
    accessToken,
    endpoint: `Items/${itemId}/Images/${imageType}`,
    query,
  })
}

const IMAGE_URL_CACHE_MAX_SIZE = 2000
const imageUrlCache = new Map<string, string | null>()

function setImageUrlCache(cacheKey: string, value: string | null): void {
  if (imageUrlCache.has(cacheKey)) {
    imageUrlCache.delete(cacheKey)
  } else if (imageUrlCache.size >= IMAGE_URL_CACHE_MAX_SIZE) {
    const firstKey = imageUrlCache.keys().next().value!
    imageUrlCache.delete(firstKey)
  }

  imageUrlCache.set(cacheKey, value)
}

function getImageCacheKey(
  item: BaseItemDto,
  maxWidth?: number,
  maxHeight?: number,
): string {
  return [
    item.Id ?? '',
    maxWidth ?? '',
    maxHeight ?? '',
    item.ImageTags?.Primary ?? '',
    item.ImageTags?.Thumb ?? '',
    item.BackdropImageTags?.[0] ?? '',
    item.ParentThumbItemId ?? '',
    item.SeriesId ?? '',
    item.SeriesPrimaryImageTag ?? '',
    item.AlbumId ?? '',
    item.AlbumPrimaryImageTag ?? '',
  ].join('|')
}

export function getBestImageUrl(
  item: BaseItemDto,
  maxWidth?: number,
  maxHeight?: number,
): string | undefined {
  if (!item.Id) return undefined

  const cacheKey = getImageCacheKey(item, maxWidth, maxHeight)
  const cached = imageUrlCache.get(cacheKey)
  if (cached !== undefined) {
    return cached ?? undefined
  }

  const candidates: Array<ImageCandidate | null> = [
    item.ImageTags?.Primary
      ? { itemId: item.Id, imageType: 'Primary', tag: item.ImageTags.Primary }
      : null,
    item.BackdropImageTags?.[0]
      ? {
          itemId: item.Id,
          imageType: 'Backdrop',
          tag: item.BackdropImageTags[0],
        }
      : null,
    item.ImageTags?.Thumb
      ? { itemId: item.Id, imageType: 'Thumb', tag: item.ImageTags.Thumb }
      : null,
    item.ParentThumbItemId
      ? { itemId: item.ParentThumbItemId, imageType: 'Thumb' }
      : null,
    item.SeriesId && item.SeriesPrimaryImageTag
      ? {
          itemId: item.SeriesId,
          imageType: 'Primary',
          tag: item.SeriesPrimaryImageTag,
        }
      : null,
    item.AlbumId && item.AlbumPrimaryImageTag
      ? {
          itemId: item.AlbumId,
          imageType: 'Primary',
          tag: item.AlbumPrimaryImageTag,
        }
      : null,
  ]

  for (const c of candidates) {
    if (c) {
      const url = getImageUrl(c, maxWidth, maxHeight)
      if (url) {
        setImageUrlCache(cacheKey, url)
        return url
      }
    }
  }

  setImageUrlCache(cacheKey, null)
  return undefined
}

/** The still behind the player; the loader and the player ask for the same one. */
export function getPosterUrl(item: BaseItemDto): string | undefined {
  return getBestImageUrl(item, 900, 506)
}

export function getImageBlurhash(item: BaseItemDto): string | undefined {
  const hashes = item.ImageBlurHashes?.Primary
  if (!hashes) return undefined
  return Object.values(hashes)[0] ?? undefined
}
