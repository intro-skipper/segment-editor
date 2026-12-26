import { Suspense, useEffect, useEffectEvent, useState } from 'react'
import { formatForDisplay, useHotkey } from '@tanstack/react-hotkeys'
import {
  Link,
  getRouteApi,
  useCanGoBack,
  useLocation,
  useMatch,
  useNavigate,
  useParams,
  useRouter,
} from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Home, Search, Settings } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { buttonVariants } from '@/components/ui/button-variants'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { TitleMenuTrigger } from '@/components/header/TitleMenuTrigger'
import { useSessionStore } from '@/stores/session-store'
import { useCollections, useItem } from '@/services/items/queries'
import { getBestImageUrl, getPosterUrl } from '@/services/items/images'
import { isPluginMode } from '@/services/jellyfin'
import { useArtworkTheme } from '@/hooks/use-artwork-color'
import { formatEpisodeLabel } from '@/lib/header-utils'
import { getSeriesNavigationRoute } from '@/lib/navigation-utils'
import { cn } from '@/lib/utils'
import { useMountedUntilClosed } from '@/hooks/use-mounted-until-closed'
import {
  CommandPalette,
  EpisodeNavigation,
  SettingsDialog,
} from '@/components/lazy-components'
import type { BaseItemDto } from '@/types/jellyfin'

const rootRouteApi = getRouteApi('__root__')

const preloadCommandPalette = () => {
  void CommandPalette.preload?.()
}

const preloadSettingsDialog = () => {
  void SettingsDialog.preload?.()
}

interface CollectionSelectorProps {
  collections: Array<{ ItemId?: string | null; Name?: string | null }>
  selectedId: string | null
  onSelect: (id: string | null) => void
}

/** Collection dropdown - extracted props to avoid internal store subscriptions */
function CollectionSelector({
  collections,
  selectedId,
  onSelect,
}: CollectionSelectorProps) {
  const { t } = useTranslation()
  const currentName = collections.find((c) => c.ItemId === selectedId)?.Name

  return (
    <DropdownMenu>
      <TitleMenuTrigger
        aria-label={t('items.filter.selectCollection', 'Select collection')}
      >
        <h1 className="font-display text-fluid-display font-semibold tracking-tight truncate">
          {currentName ?? t('items.filter.collection', 'All Libraries')}
        </h1>
      </TitleMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-(--spacing-dropdown-min)"
      >
        {collections.map((c) => (
          <DropdownMenuItem
            key={c.ItemId ?? c.Name}
            onClick={() => onSelect(c.ItemId ?? null)}
            className="cursor-pointer"
            aria-current={selectedId === c.ItemId || undefined}
          >
            {c.Name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Pre-computed platform-aware shortcut display for search button title */
const MOD_K_DISPLAY = formatForDisplay('Mod+K')

interface HeaderDetailInfo {
  isEpisode: boolean
  pageTitle: string
  seriesId?: string
}

interface DetailHeaderContentProps extends HeaderDetailInfo {
  currentItem: BaseItemDto | undefined
  isPlayerPage: boolean
  onBack: () => void
}

interface HeaderActionsProps {
  isDetailPage: boolean
  selectedCollection: string | undefined
  onOpenSearch: () => void
  onOpenSettings: () => void
}

function getHeaderDetailInfo(
  currentItem: BaseItemDto | undefined,
): HeaderDetailInfo {
  if (!currentItem) {
    return { isEpisode: false, pageTitle: '' }
  }

  const isEpisode = currentItem.Type === 'Episode' || !!currentItem.SeriesId
  return {
    isEpisode,
    pageTitle: isEpisode
      ? (formatEpisodeLabel(currentItem) ?? currentItem.Name ?? '')
      : (currentItem.Name ?? currentItem.SeriesName ?? ''),
    seriesId: currentItem.SeriesId ?? undefined,
  }
}

function DetailHeaderContent({
  currentItem,
  isEpisode,
  isPlayerPage,
  pageTitle,
  onBack,
}: DetailHeaderContentProps) {
  const { t } = useTranslation()

  return (
    <>
      <Button
        variant="subtle"
        size="icon"
        onClick={onBack}
        className="size-11"
        aria-label={t('navigation.back', 'Go back')}
      >
        <ArrowLeft className="size-5" aria-hidden />
      </Button>
      {isPlayerPage && isEpisode && currentItem ? (
        <>
          <h1 className="sr-only">{pageTitle}</h1>
          <Suspense fallback={<span className="page-title">{pageTitle}</span>}>
            <EpisodeNavigation
              currentEpisode={currentItem}
              className="min-w-0"
            />
          </Suspense>
        </>
      ) : (
        <h1 className="page-title">{pageTitle}</h1>
      )}
    </>
  )
}

function HeaderActions({
  isDetailPage,
  selectedCollection,
  onOpenSearch,
  onOpenSettings,
}: HeaderActionsProps) {
  const { t } = useTranslation()

  return (
    <div className="flex items-center gap-2 shrink-0">
      <Button
        variant="subtle"
        size="icon"
        onClick={onOpenSearch}
        onPointerEnter={preloadCommandPalette}
        onFocus={preloadCommandPalette}
        className="size-11"
        aria-label={t('search.open', 'Open search')}
        title={`${t('search.open', 'Open search')} (${MOD_K_DISPLAY})`}
      >
        <Search className="size-5" aria-hidden />
      </Button>
      {isDetailPage && (
        <Link
          to="/"
          search={
            selectedCollection ? { collection: selectedCollection } : undefined
          }
          data-interactive-transition="true"
          className={cn(
            buttonVariants({ variant: 'subtle', size: 'icon' }),
            // On a phone the back button leads here and the title needs the room.
            'size-11 max-sm:hidden',
          )}
          aria-label={t('navigation.home', 'Go to library')}
        >
          <Home className="size-5" aria-hidden />
        </Link>
      )}
      <Button
        variant="subtle"
        size="icon"
        onClick={onOpenSettings}
        onPointerEnter={preloadSettingsDialog}
        onFocus={preloadSettingsDialog}
        className="size-11"
        aria-label={t('settings.open', 'Open settings')}
      >
        <Settings className="size-5" aria-hidden />
      </Button>
    </div>
  )
}

export default function Header() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const router = useRouter()
  const canGoBack = useCanGoBack()
  const { itemId } = useParams({ strict: false })
  const selectedCollection = rootRouteApi.useSearch({
    select: (search) => search.collection,
  })
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [commandPaletteMounted, onCommandPaletteOpenChangeComplete] =
    useMountedUntilClosed(commandPaletteOpen)

  /** What was typed after opening the search, before its field had the focus. */
  const [typedAhead, setTypedAhead] = useState('')

  const toggleSettings = useSessionStore((s) => s.toggleSettings)

  const handleSettingsClick = () => {
    preloadSettingsDialog()
    toggleSettings()
  }

  const handleCollectionSelect = (collectionId: string | null) => {
    void navigate({
      to: '/',
      search: {
        collection: collectionId ?? undefined,
        page: undefined,
        search: undefined,
      },
      // From the library chooser, one step back returns to it.
      replace: selectedCollection !== undefined,
    })
  }

  const isDetailPage = location.pathname !== '/'
  // From the match, as itemId is: the location changes before the page does.
  const isPlayerPage =
    useMatch({ from: '/player/$itemId', shouldThrow: false }) !== undefined

  const { data: collections } = useCollections({ enabled: !isDetailPage })

  const { data: queriedItem } = useItem(itemId ?? '', {
    enabled: isDetailPage && !!itemId,
  })
  const currentItem = queriedItem ?? undefined

  // The player shows its poster anyway; the other pages show small covers.
  const artworkUrl =
    currentItem &&
    (isPlayerPage
      ? getPosterUrl(currentItem)
      : getBestImageUrl(currentItem, 300))
  const isItemPending = !!itemId && queriedItem === undefined
  useArtworkTheme(isItemPending ? undefined : (artworkUrl ?? null))

  const detailInfo = getHeaderDetailInfo(currentItem)
  const { pageTitle } = detailInfo
  // Later than the first page, which needs the network first.
  useEffect(() => {
    const timer = setTimeout(preloadCommandPalette, 3000)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    // As a plugin, the page and its title are Jellyfin's.
    if (isPluginMode()) return
    document.title = pageTitle
      ? `${pageTitle} · Segment Editor`
      : 'Segment Editor'
  }, [pageTitle])

  const holdTyped = useEffectEvent((event: KeyboardEvent) => {
    const { key } = event
    const isBackspace = key === 'Backspace'
    if ((key.length !== 1 && !isBackspace) || event.ctrlKey || event.metaKey)
      return
    if (document.activeElement?.closest('[role=dialog]')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    setTypedAhead((text) => (isBackspace ? text.slice(0, -1) : text + key))
  })
  useEffect(() => {
    if (!commandPaletteOpen) return
    window.addEventListener('keydown', holdTyped, true)
    return () => window.removeEventListener('keydown', holdTyped, true)
  }, [commandPaletteOpen])

  const openCommandPalette = () => {
    preloadCommandPalette()
    setTypedAhead('')
    setCommandPaletteOpen(true)
  }

  // Mod+K fires in inputs by default (modifier shortcut smart default)
  useHotkey('Mod+K', openCommandPalette, { enabled: true })
  // "/" key — ignored in inputs by default (single-key smart default)
  useHotkey('/', openCommandPalette)

  const handleGoHome = () => {
    void navigate({
      to: '/',
      search: selectedCollection
        ? { collection: selectedCollection }
        : undefined,
    })
  }

  const handleBack = () => {
    if (canGoBack) {
      router.history.back()
      return
    }

    if (detailInfo.isEpisode && detailInfo.seriesId) {
      void navigate({
        ...getSeriesNavigationRoute(detailInfo.seriesId, currentItem?.SeasonId),
        replace: true,
      })
      return
    }

    handleGoHome()
  }

  return (
    <>
      <header
        className={cn(
          'sticky inset-bs-0 z-40 short:static border-be border-border/40 bg-background',
          // Below the pinned player, a whole segment has to fit.
          isPlayerPage && 'max-sm:static',
        )}
      >
        <nav
          className="px-fluid-md py-4 short:py-2"
          aria-label={t('accessibility.navigation', 'Main navigation')}
        >
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              {isDetailPage ? (
                <DetailHeaderContent
                  {...detailInfo}
                  currentItem={currentItem}
                  isPlayerPage={isPlayerPage}
                  onBack={handleBack}
                />
              ) : (
                collections &&
                collections.length > 0 && (
                  <CollectionSelector
                    collections={collections}
                    selectedId={selectedCollection ?? null}
                    onSelect={handleCollectionSelect}
                  />
                )
              )}
            </div>

            <HeaderActions
              selectedCollection={selectedCollection}
              isDetailPage={isDetailPage}
              onOpenSearch={openCommandPalette}
              onOpenSettings={handleSettingsClick}
            />
          </div>
        </nav>
      </header>

      {commandPaletteMounted ? (
        <Suspense fallback={null}>
          <CommandPalette
            open={commandPaletteOpen}
            typedAhead={typedAhead}
            onOpenChange={setCommandPaletteOpen}
            onOpenChangeComplete={onCommandPaletteOpenChangeComplete}
          />
        </Suspense>
      ) : null}
    </>
  )
}
