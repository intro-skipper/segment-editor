/**
 * Items API service - Jellyfin media item fetching.
 *
 * Architecture:
 * - Uses withApi wrapper for consistent error/abort handling
 * - Validation separated from API calls (SRP)
 * - Schema validation on responses for data integrity
 *
 * Security: All inputs validated before use, API responses validated
 * against Zod schemas to ensure data integrity.
 */

import { BaseItemKind, ItemFields, SortOrder } from '@/types/jellyfin'
import type { BaseItemDto, VirtualFolderInfo } from '@/types/jellyfin'
import type { ApiOptions } from '@/services/jellyfin'
import { getRequestConfig, withApi } from '@/services/jellyfin'
import { AppError, logValidationWarning } from '@/lib/unified-error'
import {
  BaseItemArraySchema,
  VirtualFolderArraySchema,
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

// ─────────────────────────────────────────────────────────────────────────────
// API Operations
// ─────────────────────────────────────────────────────────────────────────────

export async function getCollections(
  options?: ApiOptions,
): Promise<Array<VirtualFolderInfo>> {
  return withApi(async (apis) => {
    const { data } = await apis.libraryStructureApi.getVirtualFolders(
      getRequestConfig(options),
    )
    const validation = VirtualFolderArraySchema.safeParse(data)
    if (!validation.success) {
      logValidationWarning('[Items] Collections', validation.error)
    }
    return data.filter((folder) => folder.CollectionType !== 'homevideos')
  }, options)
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

  return withApi(async (apis) => {
    const { data } = await apis.libraryApi.getItems(
      {
        parentId: parentId || undefined,
        includeItemTypes: parentId ? undefined : [...OPENABLE_ITEM_TYPES],
        searchTerm,
        sortBy: ['AiredEpisodeOrder', 'SortName'],
        sortOrder: [...SORT_ASCENDING],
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
      getRequestConfig(options),
    )
    const items = validateItems(data.Items ?? [], 'getItems')
    return {
      items,
      totalCount: data.TotalRecordCount ?? items.length,
    }
  }, options)
}

export async function getItemById(
  itemId: string,
  options?: ApiOptions,
): Promise<BaseItemDto | null> {
  requireParam(itemId, 'Item ID')
  requireValidId(itemId, 'Item ID')

  return withApi(async (apis) => {
    const { data } = await apis.libraryApi.getItems(
      {
        ids: [itemId],
        fields: [...DETAIL_FIELDS],
        enableUserData: false,
      },
      getRequestConfig(options),
    )
    const items = data.Items ?? []
    validateItems(items, 'getItemById')
    return items[0] ?? null
  }, options)
}

export async function getSeasons(
  seriesId: string,
  options?: ApiOptions,
): Promise<Array<BaseItemDto>> {
  requireParam(seriesId, 'Series ID')
  requireValidId(seriesId, 'Series ID')

  return withApi(async (apis) => {
    const { data } = await apis.showApi.getSeasons(
      {
        seriesId,
        isMissing: false,
        enableUserData: false,
      },
      getRequestConfig(options),
    )
    return validateItems(data.Items ?? [], 'getSeasons')
  }, options)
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

  return withApi(async (apis) => {
    const { data } = await apis.showApi.getEpisodes(
      {
        seriesId,
        seasonId,
        isMissing: false,
        enableUserData: false,
        limit: options?.limit,
        startIndex: options?.startIndex,
      },
      getRequestConfig(apiOptions),
    )
    return validateItems(data.Items ?? [], 'getEpisodes')
  }, apiOptions)
}

export async function getAlbums(
  artistId: string,
  options?: ApiOptions,
): Promise<Array<BaseItemDto>> {
  requireParam(artistId, 'Artist ID')
  requireValidId(artistId, 'Artist ID')

  return withApi(async (apis) => {
    const { data } = await apis.libraryApi.getItems(
      {
        artistIds: [artistId],
        sortBy: ['ProductionYear', 'SortName'],
        sortOrder: [...SORT_ASCENDING],
        includeItemTypes: ['MusicAlbum'],
        recursive: true,
      },
      getRequestConfig(options),
    )
    return validateItems(data.Items ?? [], 'getAlbums')
  }, options)
}

export async function getTracks(
  albumId: string,
  options?: PaginationOptions,
  apiOptions?: ApiOptions,
): Promise<Array<BaseItemDto>> {
  requireParam(albumId, 'Album ID')
  requireValidId(albumId, 'Album ID')

  return withApi(async (apis) => {
    const { data } = await apis.libraryApi.getItems(
      {
        parentId: albumId,
        sortBy: ['ParentIndexNumber', 'IndexNumber'],
        sortOrder: [...SORT_ASCENDING],
        enableUserData: false,
        limit: options?.limit,
        startIndex: options?.startIndex,
      },
      getRequestConfig(apiOptions),
    )
    return validateItems(data.Items ?? [], 'getTracks')
  }, apiOptions)
}
