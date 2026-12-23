import type { ParseKeys } from 'i18next'
import type { BaseItemDto } from '@/types/jellyfin'
import { BaseItemKind } from '@/types/jellyfin'
import { lookup } from '@/lib/utils'

const MEDIA_ITEM_LABEL_KEY_MAP = {
  [BaseItemKind.Series]: 'accessibility.mediaCard.viewSeries',
  [BaseItemKind.MusicArtist]: 'accessibility.mediaCard.viewArtist',
  [BaseItemKind.MusicAlbum]: 'accessibility.mediaCard.viewAlbum',
  [BaseItemKind.Movie]: 'accessibility.mediaCard.playMovie',
  [BaseItemKind.Episode]: 'accessibility.mediaCard.playEpisode',
} as const satisfies Partial<Record<BaseItemKind, ParseKeys>>

/** The translate call these labels make: a key plus its interpolation values. */
type TranslateWith<TKey, TParams> = (key: TKey, options: TParams) => string

export function getMediaItemLabel(
  t: TranslateWith<
    | (typeof MEDIA_ITEM_LABEL_KEY_MAP)[keyof typeof MEDIA_ITEM_LABEL_KEY_MAP]
    | 'accessibility.mediaCard.play',
    { name: string }
  >,
  item: BaseItemDto,
): string {
  const name = item.Name ?? 'Unknown'
  const year = item.ProductionYear ? ` (${item.ProductionYear})` : ''
  const labelKey =
    lookup(MEDIA_ITEM_LABEL_KEY_MAP, item.Type ?? '') ??
    'accessibility.mediaCard.play'

  return t(labelKey, { name: `${name}${year}` })
}

/**
 * Season/episode count shown next to the year on series cards.
 * Multi-season series show seasons; single-season series show the episode
 * count, which is the more useful number. Returns null for non-series items
 * or when the server did not provide counts.
 */
export function getSeriesCountLabel(
  t: TranslateWith<
    'items.seasonCount' | 'items.episodeCount',
    { count: number }
  >,
  item: BaseItemDto,
): string | null {
  if (item.Type !== BaseItemKind.Series) return null

  const seasons = item.ChildCount ?? 0
  const episodes = item.RecursiveItemCount ?? 0

  if (seasons > 1) return t('items.seasonCount', { count: seasons })
  if (episodes > 0) return t('items.episodeCount', { count: episodes })
  if (seasons === 1) return t('items.seasonCount', { count: seasons })
  return null
}
