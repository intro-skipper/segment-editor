/**
 * CommandPalette - Quick search dialog for navigating media items
 * Accessible via Cmd/Ctrl+K or / keyboard shortcuts
 */

import {
  useDeferredValue,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react'
import { getRouteApi, useNavigate, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Film, Loader, Mic2, Play, Search, Tv, X } from 'lucide-react'

import type { BaseItemDto } from '@/types/jellyfin'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useCollections, useItems } from '@/services/items/queries'
import { useSessionStore } from '@/stores/session-store'
import { useVirtualWindow } from '@/hooks/use-virtual-window'
import { cn } from '@/lib/utils'
import { navigateToMediaItem, preloadMediaRoute } from '@/lib/navigation-utils'
import { BaseItemKind } from '@/types/jellyfin'

const rootRouteApi = getRouteApi('__root__')

const ITEM_HEIGHT = 64
const MAX_VISIBLE_ITEMS = 8
const SEARCH_RESULT_LIMIT = 80
const SEARCH_DEBOUNCE_MS = 140
const MIN_SEARCH_LENGTH = 1
const VIRTUAL_OVERSCAN = 4
const EXCLUDED_ITEM_TYPES: Array<BaseItemKind> = [
  BaseItemKind.Episode,
  BaseItemKind.Season,
]
const EXCLUDED_ITEM_TYPE_LOOKUP = new Set(EXCLUDED_ITEM_TYPES)

interface CommandPaletteProps {
  open: boolean
  /** What was typed before this showed. */
  typedAhead: string
  onOpenChange: (open: boolean) => void
  onOpenChangeComplete: (open: boolean) => void
}

interface CommandPaletteState {
  search: string
  debouncedSearch: string
  selectedIndex: number
}

type CommandPaletteAction =
  | { type: 'searchChanged'; value: string }
  | { type: 'searchCleared' }
  | { type: 'debouncedSearchChanged'; value: string }
  | { type: 'selectedIndexChanged'; value: number }

const COMMAND_PALETTE_INITIAL_STATE: CommandPaletteState = {
  search: '',
  debouncedSearch: '',
  selectedIndex: 0,
}

function commandPaletteReducer(
  state: CommandPaletteState,
  action: CommandPaletteAction,
): CommandPaletteState {
  switch (action.type) {
    case 'searchChanged':
      return { ...state, search: action.value, selectedIndex: 0 }
    case 'searchCleared':
      return { ...state, search: '', selectedIndex: 0 }
    case 'debouncedSearchChanged':
      return { ...state, debouncedSearch: action.value }
    case 'selectedIndexChanged':
      return { ...state, selectedIndex: action.value }
  }
}

// Annotated rather than `satisfies` so `item.Type` can index it directly.
// `Partial` already types the miss as `undefined`, and React Compiler only
// treats `<Icon />` as a static component when it can trace the read back to
// this table; routing it through `lookup` makes the component opaque.
const ITEM_ICONS: Partial<Record<BaseItemKind, typeof Film>> = {
  [BaseItemKind.Movie]: Film,
  [BaseItemKind.Series]: Tv,
  [BaseItemKind.MusicArtist]: Mic2,
  [BaseItemKind.MusicAlbum]: Mic2,
  [BaseItemKind.Audio]: Mic2,
}

/** What tells results of the same name apart. */
function getResultContext(item: BaseItemDto): string {
  const {
    ParentIndexNumber: season,
    IndexNumber: episode,
    ProductionYear: year,
  } = item
  const parts = [
    item.SeriesName,
    item.Type === BaseItemKind.Episode &&
      season != null &&
      episode != null &&
      `S${season}E${episode}`,
    item.AlbumArtist,
    item.Type === BaseItemKind.Audio && item.Album,
    year,
  ]
  return parts.filter(Boolean).join(' · ')
}

function SearchResultItem({
  item,
  optionId,
  isSelected,
  itemIndex,
  resultCount,
  onSelect,
  onIntent,
}: {
  item: BaseItemDto
  optionId: string
  isSelected: boolean
  itemIndex: number
  resultCount: number
  onSelect: (item: BaseItemDto) => void
  onIntent: (item: BaseItemDto) => void
}) {
  const Icon = (item.Type && ITEM_ICONS[item.Type]) ?? Film
  const context = getResultContext(item)
  const selectResult = () => {
    onSelect(item)
  }

  return (
    <button
      id={optionId}
      role="option"
      aria-selected={isSelected}
      aria-posinset={itemIndex + 1}
      aria-setsize={resultCount}
      // The search field keeps the focus and the arrow keys move the selection.
      tabIndex={-1}
      data-interactive-transition="true"
      type="button"
      onClick={selectResult}
      className={cn(
        'group w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-start',
        isSelected
          ? 'bg-primary/10 text-primary'
          : 'hover:bg-muted/80 text-foreground',
      )}
      onPointerEnter={() => onIntent(item)}
    >
      <div
        className={cn(
          'size-10 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150',
          isSelected
            ? 'bg-primary/20 text-primary'
            : 'bg-muted/60 text-muted-foreground group-hover:bg-muted group-hover:text-foreground',
        )}
      >
        <Icon className="size-5" aria-hidden />
      </div>
      <div className="flex-1 min-w-0">
        <p
          className={cn(
            'font-medium truncate text-sm leading-tight',
            isSelected && 'font-semibold',
          )}
        >
          {item.Name ?? 'Unknown'}
        </p>
        {context && (
          <p className="text-xs text-muted-foreground mbs-0.5 truncate tabular-nums">
            {context}
          </p>
        )}
      </div>
      <Play
        className={cn(
          'size-4 flex-shrink-0 transition-opacity duration-150',
          isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
        )}
        fill="currentColor"
        strokeWidth={0}
        aria-hidden="true"
      />
    </button>
  )
}

const getResultItemKey = (item: BaseItemDto, index: number) =>
  item.Id ?? `${item.Type ?? 'item'}-${index}`

/**
 * Drops excluded item types the server may still return (e.g. an Episode
 * matched by name) when episodes are not included in the search.
 */
function getResultItems(
  itemsData: ReturnType<typeof useItems>['data'],
  excludedItemTypes: Array<BaseItemKind> | undefined,
): Array<BaseItemDto> {
  const queriedItems = itemsData?.items ?? []
  if (!excludedItemTypes) return queriedItems
  return queriedItems.filter(
    (item) =>
      item.Type === undefined || !EXCLUDED_ITEM_TYPE_LOOKUP.has(item.Type),
  )
}

/** The rows to render: the virtual window when the list scrolls, else all. */
function getVisibleWindow(
  resultItems: Array<BaseItemDto>,
  shouldVirtualize: boolean,
  virtualWindow: Pick<
    ReturnType<typeof useVirtualWindow>,
    'totalSize' | 'startIndex' | 'endIndex'
  >,
) {
  if (!shouldVirtualize) {
    return {
      totalListHeight: resultItems.length * ITEM_HEIGHT,
      visibleStartIndex: 0,
      visibleItems: resultItems,
    }
  }
  return {
    totalListHeight: virtualWindow.totalSize,
    visibleStartIndex: virtualWindow.startIndex,
    visibleItems: resultItems.slice(
      virtualWindow.startIndex,
      virtualWindow.endIndex,
    ),
  }
}

function CommandPaletteSearchField({
  placeholder,
  inputRef,
  search,
  onSearchChange,
  onClearSearch,
  includeEpisodes,
  onToggleEpisodes,
  isLoading,
  hasResults,
  activeDescendantId,
  onKeyDown,
}: {
  placeholder: string
  inputRef: React.RefObject<HTMLInputElement | null>
  search: string
  onSearchChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  onClearSearch: () => void
  includeEpisodes: boolean
  /** Missing where there are no episodes. */
  onToggleEpisodes: (() => void) | undefined
  isLoading: boolean
  hasResults: boolean
  activeDescendantId: string | undefined
  onKeyDown: (e: React.KeyboardEvent) => void
}) {
  const { t } = useTranslation()
  const FieldIcon = isLoading ? Loader : Search

  return (
    <div className="flex items-center gap-2 border-be border-border/50 p-4">
      <FieldIcon
        className="ms-3 size-5 shrink-0 text-muted-foreground"
        aria-hidden
      />
      <input
        ref={inputRef}
        value={search}
        onChange={onSearchChange}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={hasResults}
        placeholder={placeholder}
        name="media-search"
        autoComplete="off"
        spellCheck={false}
        className="h-11 w-0 flex-1 bg-transparent text-base outline-hidden placeholder:text-muted-foreground sm:h-10"
        aria-haspopup="listbox"
        aria-label={placeholder}
        aria-controls={hasResults ? 'search-results' : undefined}
        aria-activedescendant={activeDescendantId}
        aria-autocomplete="list"
      />
      {onToggleEpisodes && (
        <Button
          type="button"
          variant={includeEpisodes ? 'default' : 'outline'}
          size="xs"
          className="h-8 sm:h-7"
          onClick={onToggleEpisodes}
          aria-pressed={includeEpisodes}
          aria-label={t(
            'search.includeEpisodes',
            'Include episodes in search results',
          )}
        >
          {t('search.includeEpisodesLabel', 'Episodes')}
        </Button>
      )}
      {search && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClearSearch}
          aria-label={t('search.clear', 'Clear search')}
        >
          <X className="size-4" aria-hidden />
        </Button>
      )}
    </div>
  )
}

function CommandPaletteResults({
  resultItems,
  visibleWindow,
  shouldVirtualize,
  listHeight,
  selectedIndex,
  showNoResults,
  onSearchEpisodesToo,
  onSearchAllLibraries,
  listRef,
  onSelect,
  onIntent,
}: {
  resultItems: Array<BaseItemDto>
  visibleWindow: ReturnType<typeof getVisibleWindow>
  shouldVirtualize: boolean
  listHeight: number
  selectedIndex: number
  /** A completed search matched nothing (vs. the "start typing" prompt). */
  showNoResults: boolean
  /** Missing when episodes are searched, or there are none. */
  onSearchEpisodesToo: (() => void) | undefined
  /** Missing when all libraries are searched. */
  onSearchAllLibraries: (() => void) | undefined
  listRef: (element: HTMLDivElement | null) => void
  onSelect: (item: BaseItemDto) => void
  onIntent: (item: BaseItemDto) => void
}) {
  const { t } = useTranslation()
  const { totalListHeight, visibleStartIndex, visibleItems } = visibleWindow
  const widerSearches = (onSearchEpisodesToo || onSearchAllLibraries) && (
    <div className="mbs-1 flex flex-wrap justify-center gap-2">
      {onSearchEpisodesToo && (
        <Button variant="outline" onClick={onSearchEpisodesToo}>
          {t('search.tryEpisodes')}
        </Button>
      )}
      {onSearchAllLibraries && (
        <Button variant="outline" onClick={onSearchAllLibraries}>
          {t('search.tryAllLibraries')}
        </Button>
      )}
    </div>
  )

  return (
    <div className="px-2 pbe-2">
      {resultItems.length > 0 && (
        <div className="px-3 py-2">
          <span className="text-xs uppercase tracking-wider text-muted-foreground font-medium">
            {t('search.results', 'Results')}
            <span className="ms-1.5 opacity-60">({resultItems.length})</span>
          </span>
        </div>
      )}

      {resultItems.length > 0 ? (
        <div
          id="search-results"
          ref={listRef}
          className="overflow-y-auto"
          // The rest is the field, the heading, the buttons and a margin around the dialog.
          style={{ height: `min(${listHeight}px, 100svh - 17rem)` }}
          role="listbox"
          aria-label={t('search.results', 'Search results')}
        >
          <div
            role="presentation"
            style={
              shouldVirtualize
                ? { height: totalListHeight, position: 'relative' }
                : undefined
            }
          >
            {visibleItems.map((item, virtualIndex) => {
              const index = visibleStartIndex + virtualIndex
              const key = getResultItemKey(item, index)
              return (
                <div
                  key={key}
                  role="presentation"
                  style={
                    shouldVirtualize
                      ? {
                          position: 'absolute',
                          insetBlockStart: index * ITEM_HEIGHT,
                          insetInline: 0,
                        }
                      : undefined
                  }
                >
                  <SearchResultItem
                    item={item}
                    optionId={`search-result-${key}`}
                    isSelected={index === selectedIndex}
                    itemIndex={index}
                    resultCount={resultItems.length}
                    onSelect={onSelect}
                    onIntent={onIntent}
                  />
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <EmptyState
          icon={<Search />}
          message={
            showNoResults
              ? t('search.no_results', 'No results found')
              : t('search.start_typing', 'Start typing to search…')
          }
          action={showNoResults && widerSearches}
        />
      )}
      {resultItems.length > 0 && widerSearches}
    </div>
  )
}

export default function CommandPalette({
  open,
  typedAhead,
  onOpenChange,
  onOpenChangeComplete,
}: CommandPaletteProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const router = useRouter()
  const selectedCollection = rootRouteApi.useSearch({
    select: (search) => search.collection,
  })
  const prefetchedItemIdsRef = useRef<Set<string> | null>(null)
  if (prefetchedItemIdsRef.current === null) {
    prefetchedItemIdsRef.current = new Set<string>()
  }
  const [state, dispatch] = useReducer(commandPaletteReducer, {
    ...COMMAND_PALETTE_INITIAL_STATE,
    search: typedAhead,
  })
  const { search, debouncedSearch, selectedIndex } = state
  const [searchesAll, setSearchesAll] = useState(false)
  const includeEpisodes = useSessionStore((s) => s.searchEpisodes)
  const setSearchEpisodes = useSessionStore((s) => s.setSearchEpisodes)
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(
    null,
  )
  const scrollElementRef = useRef<HTMLDivElement | null>(null)
  const [setSearchResultsElement] = useState(
    () => (element: HTMLDivElement | null) => {
      scrollElementRef.current = element
      setScrollElement((currentElement) =>
        currentElement === element ? currentElement : element,
      )
    },
  )
  const triggerRef = useRef<HTMLElement | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const deferredSearch = useDeferredValue(search)
  const trimmedSearch = deferredSearch.trim()
  const canSearch = debouncedSearch.length >= MIN_SEARCH_LENGTH
  const excludedItemTypes = includeEpisodes ? undefined : EXCLUDED_ITEM_TYPES

  useEffect(() => {
    if (!open) return

    const timeoutId = window.setTimeout(() => {
      dispatch({ type: 'debouncedSearchChanged', value: trimmedSearch })
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [trimmedSearch, open])

  const searchedCollection = searchesAll ? undefined : selectedCollection
  const { data: itemsData, isFetching } = useItems({
    parentId: searchedCollection ?? '',
    nameFilter: debouncedSearch || undefined,
    excludeItemTypes: excludedItemTypes,
    limit: SEARCH_RESULT_LIMIT,
    includeMediaStreams: false,
    enabled: open && canSearch,
  })
  const { data: collections } = useCollections({
    enabled: open && !!searchedCollection,
  })
  const library = collections?.find(
    ({ ItemId }) => ItemId === searchedCollection,
  )
  const libraryName = library?.Name
  const canHaveEpisodes =
    library?.CollectionType !== 'movies' && library?.CollectionType !== 'music'
  const resultItems = getResultItems(itemsData, excludedItemTypes)

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    dispatch({ type: 'searchChanged', value: e.target.value })
  }

  const handleClearSearch = () => {
    dispatch({ type: 'searchCleared' })
  }

  const handleEpisodeInclusionToggle = () => {
    setSearchEpisodes(!includeEpisodes)
    dispatch({ type: 'selectedIndexChanged', value: 0 })
  }

  const listHeight =
    Math.min(resultItems.length || 1, MAX_VISIBLE_ITEMS) * ITEM_HEIGHT

  const shouldVirtualize = resultItems.length > MAX_VISIBLE_ITEMS

  const virtualWindow = useVirtualWindow({
    enabled: shouldVirtualize,
    scrollElement,
    itemCount: resultItems.length,
    itemSize: ITEM_HEIGHT,
    overscan: VIRTUAL_OVERSCAN,
  })

  const visibleWindow = getVisibleWindow(
    resultItems,
    shouldVirtualize,
    virtualWindow,
  )

  const setSelectedIndexWithScroll = (nextIndex: number) => {
    dispatch({ type: 'selectedIndexChanged', value: nextIndex })
    const list = scrollElementRef.current
    if (open && resultItems.length > 0 && list) {
      const itemTop = nextIndex * ITEM_HEIGHT
      const itemBottom = itemTop + ITEM_HEIGHT
      const viewportTop = list.scrollTop
      const viewportBottom = viewportTop + list.clientHeight

      if (itemTop < viewportTop) {
        list.scrollTop = itemTop
      } else if (itemBottom > viewportBottom) {
        list.scrollTop = itemBottom - list.clientHeight
      }
    }
  }

  const safeIndex = Math.min(selectedIndex, Math.max(0, resultItems.length - 1))

  const handleOpenChange = (isOpen: boolean) => {
    if (isOpen) {
      const active = document.activeElement
      // Keep the previous trigger when focus sits on a non-HTML element (an
      // inline SVG control, or null mid-transition) so close still restores it.
      if (active instanceof HTMLElement) triggerRef.current = active
    }

    onOpenChange(isOpen)

    requestAnimationFrame(() => {
      if (isOpen) {
        inputRef.current?.focus()
      } else {
        triggerRef.current?.focus()
      }
    })
  }

  const handleSelect = (item: BaseItemDto) => {
    navigateToMediaItem(navigate, item)
    handleOpenChange(false)
  }

  const handleIntent = (item: BaseItemDto) => {
    const prefetchedItemIds = prefetchedItemIdsRef.current
    if (prefetchedItemIds === null) return

    const itemId = item.Id
    if (!itemId || prefetchedItemIds.has(itemId)) {
      return
    }

    prefetchedItemIds.add(itemId)
    preloadMediaRoute(router.preloadRoute, item)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!resultItems.length) return

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setSelectedIndexWithScroll(
          Math.min(safeIndex + 1, resultItems.length - 1),
        )
        break
      case 'ArrowUp':
        e.preventDefault()
        setSelectedIndexWithScroll(Math.max(safeIndex - 1, 0))
        break
      case 'Enter':
        e.preventDefault()
        if (resultItems[safeIndex]) {
          handleSelect(resultItems[safeIndex])
        }
        break
    }
  }

  const searchEpisodesToo = () => {
    handleEpisodeInclusionToggle()
    inputRef.current?.focus()
  }
  const searchAllLibraries = () => {
    setSearchesAll(true)
    dispatch({ type: 'selectedIndexChanged', value: 0 })
    inputRef.current?.focus()
  }

  const activeDescendantId = resultItems[safeIndex]
    ? `search-result-${getResultItemKey(resultItems[safeIndex], safeIndex)}`
    : undefined

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent
        className="sm:max-w-lg gap-0 p-0 overflow-clip"
        aria-label={t('search.title', 'Search')}
      >
        <CommandPaletteSearchField
          placeholder={
            libraryName
              ? t('search.placeholderIn', { library: libraryName })
              : t('search.placeholder', 'Search media…')
          }
          inputRef={inputRef}
          search={search}
          onSearchChange={handleSearchChange}
          onClearSearch={handleClearSearch}
          includeEpisodes={includeEpisodes}
          onToggleEpisodes={
            canHaveEpisodes ? handleEpisodeInclusionToggle : undefined
          }
          isLoading={isFetching && canSearch}
          hasResults={resultItems.length > 0}
          activeDescendantId={activeDescendantId}
          onKeyDown={handleKeyDown}
        />

        <CommandPaletteResults
          resultItems={resultItems}
          visibleWindow={visibleWindow}
          shouldVirtualize={shouldVirtualize}
          listHeight={listHeight}
          selectedIndex={safeIndex}
          showNoResults={!isFetching && canSearch && search !== ''}
          onSearchEpisodesToo={
            canHaveEpisodes && !includeEpisodes ? searchEpisodesToo : undefined
          }
          onSearchAllLibraries={
            searchedCollection === undefined ? undefined : searchAllLibraries
          }
          listRef={setSearchResultsElement}
          onSelect={handleSelect}
          onIntent={handleIntent}
        />
      </DialogContent>
    </Dialog>
  )
}
