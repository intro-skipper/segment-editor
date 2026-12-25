/**
 * Items API service - Jellyfin media item fetching.
 *
 * Architecture:
 * - Requests go through get(), for consistent error/abort handling
 * - Validation separated from API calls (SRP)
 * - Schema validation on responses for data integrity
 *
 * Security: All inputs validated before use, API responses validated
 * against Zod schemas to ensure data integrity.
 */

import { BaseItemKind, ItemFields, SortOrder } from '@/types/jellyfin'
import type {
  BaseItemDto,
  BaseItemDtoQueryResult,
  VirtualFolderInfo,
} from '@/types/jellyfin'
import type { ApiOptions } from '@/services/jellyfin'
import { getRequestConfig, withApi } from '@/services/jellyfin'
import { jellyfinFetchJson } from '@/services/jellyfin/http'
import { AppError, logValidationWarning } from '@/lib/unified-error'
import {
  BaseItemArraySchema,
  VirtualFolderArraySchema,
  encodeUrlParam,
  isValidItemId,
} from '@/lib/schemas'

interface GetItemsOptions {
  parentId: string
  searchTerm?: string
  includeMediaStreams?: boolean
  excludeItemTypes?: Array<BaseItemKind>
  limit?: number
  startIndex?: number
}

export interface PagedItemsResult {
  items: Array<BaseItemDto>
  totalCount: number
}

interface PaginationOptions {
  limit?: number
  startIndex?: number
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Validates items array against schema, logs warnings for invalid data */
const validateItems = (items: Array<BaseItemDto>, context: string) => {
  const result = BaseItemArraySchema.safeParse(items)
  if (!result.success) {
    logValidationWarning(`[Items] ${context}`, result.error)
  }
  return items
}

/** Validates Jellyfin ID format, throws on invalid */
const requireValidId = (id: string, name: string): void => {
  if (!isValidItemId(id)) {
    throw AppError.validation(`Invalid ${name} format`)
  }
}

/** Validates required parameter */
const requireParam = (value: string | null | undefined, name: string): void => {
  if (!value) throw AppError.validation(`${name} is required`)
}

// ─────────────────────────────────────────────────────────────────────────────
// Common Field Sets (DRY)
// ─────────────────────────────────────────────────────────────────────────────

const DETAIL_FIELDS = [
  ItemFields.MediaStreams,
  ItemFields.MediaSources,
  ItemFields.Chapters,
  ItemFields.Trickplay,
] as const

/** What a search of every library finds: the kinds the app has a page for. */
const OPENABLE_ITEM_TYPES = [
  BaseItemKind.Movie,
  BaseItemKind.Series,
  BaseItemKind.Episode,
  BaseItemKind.Video,
  BaseItemKind.MusicVideo,
  BaseItemKind.MusicArtist,
  BaseItemKind.MusicAlbum,
  BaseItemKind.Audio,
] as const

const SORT_ASCENDING = [SortOrder.Ascending] as const

type QueryValue = string | number | boolean

/** A list becomes one parameter per value, and undefined none. */
function toQuery(
  params: Record<string, QueryValue | ReadonlyArray<QueryValue> | undefined>,
): URLSearchParams {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) continue
    for (const one of [value].flat()) query.append(name, String(one))
  }
  return query
}

const get = <T>(
  endpoint: string,
  params: Parameters<typeof toQuery>[0],
  options?: ApiOptions,
): Promise<T> =>
  withApi(
    (server) =>
      jellyfinFetchJson<T>({
        ...server,
        endpoint,
        method: 'GET',
        query: toQuery(params),
        ...getRequestConfig(options),
      }),
    options,
  )

const getItemPage = (
  endpoint: string,
  params: Parameters<typeof toQuery>[0],
  options?: ApiOptions,
) => get<BaseItemDtoQueryResult>(endpoint, params, options)

// ─────────────────────────────────────────────────────────────────────────────
// API Operations
// ─────────────────────────────────────────────────────────────────────────────

export async function getCollections(
  options?: ApiOptions,
): Promise<Array<VirtualFolderInfo>> {
  const data = await get<Array<VirtualFolderInfo>>(
    'Library/VirtualFolders',
    {},
    options,
  )
  const validation = VirtualFolderArraySchema.safeParse(data)
  if (!validation.success) {
    logValidationWarning('[Items] Collections', validation.error)
  }
  return data.filter((folder) => folder.CollectionType !== 'homevideos')
}

export async function getItems(
  {
    parentId,
    searchTerm,
    includeMediaStreams = false,
    excludeItemTypes,
    limit,
    startIndex,
  }: GetItemsOptions,
  options?: ApiOptions,
): Promise<PagedItemsResult> {
  // Every library at once can only be searched, not listed.
  if (parentId) requireValidId(parentId, 'Parent ID')
  else requireParam(searchTerm, 'Search term')

  const data = await getItemPage(
    'Items',
    {
      parentId: parentId || undefined,
      includeItemTypes: parentId ? undefined : OPENABLE_ITEM_TYPES,
      searchTerm,
      sortBy: ['AiredEpisodeOrder', 'SortName'],
      sortOrder: SORT_ASCENDING,
      isMissing: false,
      excludeItemTypes,
      recursive: !!searchTerm,
      fields: includeMediaStreams
        ? [
            ItemFields.ChildCount,
            ItemFields.RecursiveItemCount,
            ItemFields.MediaStreams,
            ItemFields.MediaSources,
          ]
        : [ItemFields.ChildCount, ItemFields.RecursiveItemCount],
      limit,
      startIndex,
    },
    options,
  )
  const items = validateItems(data.Items ?? [], 'getItems')
  return {
    items,
    totalCount: data.TotalRecordCount ?? items.length,
  }
}

export async function getItemById(
  itemId: string,
  options?: ApiOptions,
): Promise<BaseItemDto | null> {
  requireParam(itemId, 'Item ID')
  requireValidId(itemId, 'Item ID')

  const data = await getItemPage(
    'Items',
    {
      ids: [itemId],
      fields: DETAIL_FIELDS,
      enableUserData: false,
    },
    options,
  )
  const items = data.Items ?? []
  validateItems(items, 'getItemById')
  return items[0] ?? null
}

export async function getSeasons(
  seriesId: string,
  options?: ApiOptions,
): Promise<Array<BaseItemDto>> {
  requireParam(seriesId, 'Series ID')
  requireValidId(seriesId, 'Series ID')

  const data = await getItemPage(
    `Shows/${encodeUrlParam(seriesId)}/Seasons`,
    {
      isMissing: false,
      enableUserData: false,
    },
    options,
  )
  return validateItems(data.Items ?? [], 'getSeasons')
}

export async function getEpisodes(
  seriesId: string,
  seasonId: string,
  options?: PaginationOptions,
  apiOptions?: ApiOptions,
): Promise<Array<BaseItemDto>> {
  requireParam(seriesId, 'Series ID')
  requireParam(seasonId, 'Season ID')
  requireValidId(seriesId, 'Series ID')
  requireValidId(seasonId, 'Season ID')

  const data = await getItemPage(
    `Shows/${encodeUrlParam(seriesId)}/Episodes`,
    {
      seasonId,
      isMissing: false,
      enableUserData: false,
      limit: options?.limit,
      startIndex: options?.startIndex,
    },
    apiOptions,
  )
  return validateItems(data.Items ?? [], 'getEpisodes')
}

export async function getAlbums(
  artistId: string,
  options?: ApiOptions,
): Promise<Array<BaseItemDto>> {
  requireParam(artistId, 'Artist ID')
  requireValidId(artistId, 'Artist ID')

  const data = await getItemPage(
    'Items',
    {
      artistIds: [artistId],
      sortBy: ['ProductionYear', 'SortName'],
      sortOrder: SORT_ASCENDING,
      includeItemTypes: ['MusicAlbum'],
      recursive: true,
    },
    options,
  )
  return validateItems(data.Items ?? [], 'getAlbums')
}

export async function getTracks(
  albumId: string,
  options?: PaginationOptions,
  apiOptions?: ApiOptions,
): Promise<Array<BaseItemDto>> {
  requireParam(albumId, 'Album ID')
  requireValidId(albumId, 'Album ID')

  const data = await getItemPage(
    'Items',
    {
      parentId: albumId,
      sortBy: ['ParentIndexNumber', 'IndexNumber'],
      sortOrder: SORT_ASCENDING,
      enableUserData: false,
      limit: options?.limit,
      startIndex: options?.startIndex,
    },
    apiOptions,
  )
  return validateItems(data.Items ?? [], 'getTracks')
}
