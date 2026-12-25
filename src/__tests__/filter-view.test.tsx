/**
 * @vitest-environment jsdom
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type * as ItemsQueries from '@/services/items/queries'
import type { UseItemsOptions } from '@/services/items/queries'
import { isTranslationOptions, resolveTranslation } from './helpers/i18n-mock'
import type { TranslationArg } from './helpers/i18n-mock'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BaseItemDto, VirtualFolderInfo } from '@/types/jellyfin'
import { BaseItemKind } from '@/types/jellyfin'
import FilterView from '@/components/filter/FilterView'
import { useApiStore } from '@/stores/api-store'
import { useSessionStore } from '@/stores/session-store'

const navigateMock = vi.hoisted(() => vi.fn())
const refetchCollectionsMock = vi.hoisted(() => vi.fn())
const refetchItemsMock = vi.hoisted(() => vi.fn())
const useItemsOptionsMock = vi.hoisted(() => vi.fn())

const routeSearchState = vi.hoisted(() => ({
  current: {},
}))

const pluginModeState = vi.hoisted(() => ({
  current: {
    isPlugin: false,
    hasCredentials: true,
    isConnected: true,
    isReachable: true,
    isValidating: false,
    hasValidated: true,
  },
}))

/** The slice of a query result these tests drive. */
interface QueryStub<TData> {
  data: TData | undefined
  isLoading: boolean
  error: Error | null
  refetch: () => void
}

const collectionsQueryState = vi.hoisted(() => {
  const current: QueryStub<Array<VirtualFolderInfo>> = {
    data: [],
    isLoading: false,
    error: null,
    refetch: refetchCollectionsMock,
  }
  return { current }
})

const itemsQueryState = vi.hoisted(() => {
  const current: QueryStub<{
    items: Array<BaseItemDto>
    totalCount: number
  }> = {
    data: undefined,
    isLoading: false,
    error: null,
    refetch: refetchItemsMock,
  }
  return { current }
})

vi.mock('@tanstack/react-router', () => ({
  getRouteApi: () => ({
    useSearch: () => routeSearchState.current,
  }),
  useNavigate: () => navigateMock,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: TranslationArg) => {
      if (key === 'common.retry') return 'Retry'
      if (key === 'accessibility.pagination.previous') return 'Previous page'
      if (key === 'accessibility.pagination.next') return 'Next page'
      if (isTranslationOptions(options)) {
        if (key === 'accessibility.pagination.page') {
          return `Page ${options.page}`
        }
        if (key === 'items.showing') {
          return `Showing ${options.start}-${options.end} of ${options.total}`
        }
      }
      return resolveTranslation(key, options)
    },
  }),
}))

vi.mock('@/services/items/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof ItemsQueries>()),
  useCollections: () => collectionsQueryState.current,
  useItems: (options: UseItemsOptions) => {
    useItemsOptionsMock(options)
    return itemsQueryState.current
  },
}))

vi.mock('@/hooks/use-connection-init', () => ({
  usePluginMode: () => pluginModeState.current,
}))

vi.mock('@/components/filter/LibraryCard', () => ({
  LibraryCard: ({
    collection: library,
    onSelect,
  }: {
    collection: VirtualFolderInfo
    onSelect: (collectionId: string | null) => void
  }) => (
    <button type="button" onClick={() => onSelect(library.ItemId ?? null)}>
      Browse {library.Name} library
    </button>
  ),
}))

vi.mock('@/components/filter/MediaCard', () => ({
  MediaCard: ({
    item,
    'data-grid-index': gridIndex,
  }: {
    item: BaseItemDto
    'data-grid-index'?: number
  }) => (
    <button type="button" data-grid-index={gridIndex}>
      {item.Name}
    </button>
  ),
}))

function makeCollection(id: string, name: string): VirtualFolderInfo {
  return { ItemId: id, Name: name }
}

function mediaItem(id: string, name: string): BaseItemDto {
  return {
    Id: id,
    Name: name,
    Type: BaseItemKind.Movie,
    ProductionYear: 2024,
  }
}

function setCollectionsQuery(
  overrides: Partial<typeof collectionsQueryState.current>,
) {
  collectionsQueryState.current = {
    data: [],
    isLoading: false,
    error: null,
    refetch: refetchCollectionsMock,
    ...overrides,
  }
}

function setItemsQuery(overrides: Partial<typeof itemsQueryState.current>) {
  itemsQueryState.current = {
    data: undefined,
    isLoading: false,
    error: null,
    refetch: refetchItemsMock,
    ...overrides,
  }
}

describe('FilterView', () => {
  beforeEach(() => {
    routeSearchState.current = {}
    pluginModeState.current = {
      isPlugin: false,
      hasCredentials: true,
      isConnected: true,
      isReachable: true,
      isValidating: false,
      hasValidated: true,
    }
    setCollectionsQuery({})
    setItemsQuery({})
    navigateMock.mockReset()
    refetchCollectionsMock.mockReset()
    refetchItemsMock.mockReset()
    useItemsOptionsMock.mockReset()
    useSessionStore.setState({
      settingsOpen: false,
      pageSize: 24,
      viewMode: 'card',
    })
    window.scrollTo = vi.fn()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders the disconnected state and opens settings', () => {
    pluginModeState.current = {
      isPlugin: false,
      hasCredentials: false,
      isConnected: false,
      isReachable: true,
      isValidating: false,
      hasValidated: false,
    }

    render(<FilterView />)

    expect(screen.getByText('Not Connected')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))

    expect(useSessionStore.getState().settingsOpen).toBe(true)
  })

  it('renders the plugin connecting state', () => {
    pluginModeState.current = {
      isPlugin: true,
      hasCredentials: true,
      isConnected: false,
      isReachable: true,
      isValidating: false,
      hasValidated: false,
    }

    render(<FilterView />)

    expect(screen.getByText('Connecting…')).toBeTruthy()
    expect(
      screen.getByText('Establishing connection to Jellyfin server'),
    ).toBeTruthy()
  })

  it('renders the connecting state while stored credentials are validating', () => {
    pluginModeState.current = {
      isPlugin: false,
      hasCredentials: true,
      isConnected: false,
      isReachable: true,
      isValidating: true,
      hasValidated: false,
    }
    setCollectionsQuery({
      data: [makeCollection('movies', 'Movies')],
    })

    render(<FilterView />)

    expect(screen.getByText('Connecting…')).toBeTruthy()
    expect(screen.queryByText('Not Connected')).toBeNull()
    expect(
      screen.queryByRole('heading', { name: 'Select a Library' }),
    ).toBeNull()
  })

  it('renders the connecting state before stored-credential validation starts', () => {
    pluginModeState.current = {
      isPlugin: false,
      hasCredentials: true,
      isConnected: false,
      isReachable: true,
      isValidating: false,
      hasValidated: false,
    }
    setCollectionsQuery({
      data: [makeCollection('movies', 'Movies')],
    })

    render(<FilterView />)

    expect(screen.getByText('Connecting…')).toBeTruthy()
    expect(screen.queryByText('Not Connected')).toBeNull()
  })

  it('renders the not-connected state when stored credentials failed validation', () => {
    pluginModeState.current = {
      isPlugin: false,
      hasCredentials: true,
      isConnected: false,
      isReachable: true,
      isValidating: false,
      hasValidated: true,
    }
    setCollectionsQuery({
      data: [makeCollection('movies', 'Movies')],
    })

    render(<FilterView />)

    expect(screen.getByText('Not Connected')).toBeTruthy()
    expect(screen.queryByText('Connecting…')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))

    expect(useSessionStore.getState().settingsOpen).toBe(true)
  })

  it('names the server that did not answer instead of asking to set it up', () => {
    useApiStore.setState({ serverAddress: 'https://jellyfin.example' })
    pluginModeState.current = {
      isPlugin: false,
      hasCredentials: true,
      isConnected: false,
      isReachable: false,
      isValidating: false,
      hasValidated: true,
    }

    render(<FilterView />)

    expect(screen.getByText('connection.unreachable')).toBeTruthy()
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy()
    expect(screen.queryByText('Not Connected')).toBeNull()
  })

  it('renders libraries and resets filter search when selecting one', () => {
    setCollectionsQuery({
      data: [
        makeCollection('movies', 'Movies'),
        makeCollection('series', 'Series'),
      ],
    })

    render(<FilterView />)

    expect(
      screen.getByRole('heading', { name: 'Select a Library' }),
    ).toBeTruthy()

    fireEvent.click(
      screen.getByRole('button', { name: 'Browse Movies library' }),
    )

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/',
      search: {
        collection: 'movies',
        page: undefined,
        search: undefined,
      },
      replace: false,
    })
  })

  it('renders loading and collection errors with retry', () => {
    setCollectionsQuery({
      data: undefined,
      isLoading: true,
    })

    const { rerender } = render(<FilterView />)

    expect(screen.getByText('accessibility.loading')).toBeTruthy()

    setCollectionsQuery({
      data: undefined,
      error: new Error('Collections failed'),
    })
    rerender(<FilterView />)

    expect(screen.getByRole('alert').textContent).toContain(
      'Collections failed',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(refetchCollectionsMock).toHaveBeenCalledTimes(1)
  })

  it('renders the empty selected-library state', () => {
    routeSearchState.current = { collection: 'movies' }
    setItemsQuery({
      data: { items: [], totalCount: 0 },
    })

    render(<FilterView />)

    expect(screen.getByText('No items found')).toBeTruthy()
    expect(useItemsOptionsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        parentId: 'movies',
        limit: 24,
        startIndex: 0,
        enabled: true,
      }),
    )
  })

  it('renders results with paging controls and navigates pages', () => {
    routeSearchState.current = {
      collection: 'movies',
      page: 1,
      search: 'alien',
    }
    setItemsQuery({
      data: {
        items: [mediaItem('movie-1', 'Alien'), mediaItem('movie-2', 'Aliens')],
        totalCount: 48,
      },
    })

    render(<FilterView />)

    expect(screen.getByRole('status').textContent).toBe('Showing 1-24 of 48')
    expect(screen.getByRole('grid', { name: 'Media items' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Alien' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Aliens' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/',
      search: expect.any(Function),
      replace: true,
    })

    const navigation = navigateMock.mock.calls[0]?.[0]
    expect(
      navigation.search({ collection: 'movies', search: 'alien' }),
    ).toEqual({
      collection: 'movies',
      search: 'alien',
      page: 2,
    })
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
  })

  it('renders list-mode rows and navigates on activation', () => {
    useSessionStore.setState({ viewMode: 'list' })
    routeSearchState.current = { collection: 'movies' }
    setItemsQuery({
      data: {
        items: [mediaItem('movie-1', 'Blade Runner')],
        totalCount: 1,
      },
    })

    render(<FilterView />)

    expect(screen.getByRole('grid', { name: 'Media items' })).toBeTruthy()
    expect(screen.getAllByText('Blade Runner').length).toBeGreaterThan(0)

    fireEvent.click(
      screen.getByRole('gridcell', {
        name: 'accessibility.mediaCard.playMovie',
      }),
    )

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/player/$itemId',
      params: { itemId: 'movie-1' },
      search: { fetchSegments: 'true' },
    })
  })

  it('moves list focus with keyboard navigation and activates the focused row', () => {
    useSessionStore.setState({ viewMode: 'list' })
    routeSearchState.current = { collection: 'movies' }
    setItemsQuery({
      data: {
        items: [
          mediaItem('movie-1', 'First Movie'),
          {
            ...mediaItem('episode-1', 'Second Episode'),
            Type: BaseItemKind.Episode,
          },
        ],
        totalCount: 2,
      },
    })

    render(<FilterView />)

    const grid = screen.getByRole('grid', { name: 'Media items' })
    const firstRow = screen.getByRole('gridcell', {
      name: 'accessibility.mediaCard.playMovie',
    })
    const secondRow = screen.getByRole('gridcell', {
      name: 'accessibility.mediaCard.playEpisode',
    })

    fireEvent.focus(grid)

    expect(document.activeElement).toBe(firstRow)

    fireEvent.keyDown(grid, { key: 'ArrowDown' })

    expect(document.activeElement).toBe(secondRow)

    fireEvent.keyDown(grid, { key: 'Enter' })

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/player/$itemId',
      params: { itemId: 'episode-1' },
      search: { fetchSegments: 'true' },
    })
  })

  it('moves grid focus by the column count CSS lays out', () => {
    useSessionStore.setState({ viewMode: 'card' })
    routeSearchState.current = { collection: 'movies' }
    setItemsQuery({
      data: {
        items: ['a', 'b', 'c', 'd', 'e'].map((id) =>
          mediaItem(id, `Movie ${id}`),
        ),
        totalCount: 5,
      },
    })

    render(<FilterView />)

    const grid = screen.getByRole('grid', { name: 'Media items' })
    grid.style.gridTemplateColumns = '160px 160px 160px'

    fireEvent.focus(grid)
    fireEvent.keyDown(grid, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toBe('Movie d')

    fireEvent.keyDown(grid, { key: 'End' })
    expect(document.activeElement?.textContent).toBe('Movie e')

    fireEvent.keyDown(grid, { key: 'ArrowUp' })
    expect(document.activeElement?.textContent).toBe('Movie b')
  })

  it('keeps focus on a clicked card instead of jumping to the first one', () => {
    useSessionStore.setState({ viewMode: 'card' })
    routeSearchState.current = { collection: 'movies' }
    setItemsQuery({
      data: {
        items: ['a', 'b', 'c'].map((id) => mediaItem(id, `Movie ${id}`)),
        totalCount: 3,
      },
    })

    render(<FilterView />)

    const third = screen.getByRole('button', { name: 'Movie c' })
    act(() => third.focus())

    expect(document.activeElement).toBe(third)
  })

  it('retries item errors through the items query', () => {
    routeSearchState.current = { collection: 'movies' }
    setItemsQuery({
      error: new Error('Items failed'),
    })

    render(<FilterView />)

    expect(screen.getByRole('alert').textContent).toContain('Items failed')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(refetchItemsMock).toHaveBeenCalledTimes(1)
    expect(refetchCollectionsMock).not.toHaveBeenCalled()
  })

  it('does not render pagination controls for a single page of results', () => {
    routeSearchState.current = { collection: 'movies', page: 1 }
    setItemsQuery({
      data: {
        items: [mediaItem('movie-1', 'Single Page Result')],
        totalCount: 1,
      },
    })

    render(<FilterView />)

    expect(screen.queryByRole('button', { name: 'Previous page' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Page 1' })).toBeNull()
  })

  it('renders pagination ellipses and disables boundary controls', () => {
    routeSearchState.current = { collection: 'movies', page: 5 }
    setItemsQuery({
      data: {
        items: [mediaItem('movie-5', 'Middle Page')],
        totalCount: 240,
      },
    })

    const { rerender } = render(<FilterView />)

    expect(screen.getByRole('button', { name: 'Page 1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Page 4' })).toBeTruthy()
    expect(
      screen
        .getByRole('button', { name: 'Page 5' })
        .getAttribute('aria-current'),
    ).toBe('page')
    expect(screen.getByRole('button', { name: 'Page 6' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Page 10' })).toBeTruthy()
    expect(
      document.querySelectorAll('[data-slot="pagination-ellipsis"]'),
    ).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'Page 5' }))

    expect(navigateMock).not.toHaveBeenCalled()
    expect(window.scrollTo).not.toHaveBeenCalled()

    routeSearchState.current = { collection: 'movies', page: 1 }
    setItemsQuery({
      data: {
        items: [mediaItem('movie-1', 'First Page')],
        totalCount: 48,
      },
    })
    rerender(<FilterView />)

    expect(
      screen
        .getByRole('button', { name: 'Previous page' })
        .getAttribute('aria-disabled'),
    ).toBe('true')

    routeSearchState.current = { collection: 'movies', page: 2 }
    setItemsQuery({
      data: {
        items: [mediaItem('movie-2', 'Last Page')],
        totalCount: 48,
      },
    })
    rerender(<FilterView />)

    expect(
      screen
        .getByRole('button', { name: 'Next page' })
        .getAttribute('aria-disabled'),
    ).toBe('true')
  })
})
