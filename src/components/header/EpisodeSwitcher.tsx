import { useLayoutEffect, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Check, Play, Tv } from 'lucide-react'

import type { BaseItemDto } from '@/types/jellyfin'
import { NO_ITEMS, useEpisodes, useSeasons } from '@/services/items/queries'
import { useVirtualWindow } from '@/hooks/use-virtual-window'
import { handleTablistKeyDown } from '@/lib/tablist-keyboard'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { EpisodeSegmentTimeline } from '@/components/segment/EpisodeSegmentTimeline'
import { TitleMenuTrigger } from '@/components/header/TitleMenuTrigger'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { ticksToSeconds } from '@/lib/time-utils'
import { formatEpisodeLabel } from '@/lib/header-utils'
import { isSpecialSeason } from '@/lib/series-utils'
import { useEpisodeRouteNavigation } from './use-episode-route-navigation'

interface EpisodeSwitcherProps {
  currentEpisode: BaseItemDto
  className?: string
}

const TICKS_TO_MINUTES = 600_000_000
const EPISODE_ROW_ESTIMATE_PX = 58
const VIRTUALIZE_THRESHOLD = 40
const EPISODE_OVERSCAN = 6

function EpisodeItemSkeleton() {
  return (
    <div className="flex items-center gap-3 px-3 py-2.5" aria-hidden="true">
      <Skeleton className="size-8 rounded-lg flex-shrink-0" />
      <div className="flex-1 flex flex-col gap-1.5">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-12" />
      </div>
    </div>
  )
}

interface EpisodeItemProps {
  episode: BaseItemDto
  isActive: boolean
  index: number
  onSelect: (episodeId: string) => void
  onIntent: (episodeId: string) => void
}

const EpisodeItem = function EpisodeItemComponent({
  episode,
  isActive,
  index,
  onSelect,
  onIntent,
}: EpisodeItemProps) {
  const { t } = useTranslation()
  const episodeNum = episode.IndexNumber ?? index + 1
  const runtime = episode.RunTimeTicks
    ? Math.round(episode.RunTimeTicks / TICKS_TO_MINUTES)
    : null
  const runtimeLabel = runtime && t('series.minutes', { count: runtime })
  const episodeName =
    episode.Name || t('series.episodeNumber', { number: episodeNum })

  const selectEpisode = () => {
    if (episode.Id) onSelect(episode.Id)
  }

  return (
    <button
      type="button"
      data-interactive-transition="true"
      data-episode
      onClick={selectEpisode}
      className={cn(
        'group w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-start',
        isActive
          ? 'bg-primary/10 text-primary'
          : 'hover:bg-muted/80 text-foreground',
      )}
      onPointerEnter={() => {
        if (episode.Id) onIntent(episode.Id)
      }}
      onFocus={() => {
        if (episode.Id) onIntent(episode.Id)
      }}
      aria-current={isActive ? 'true' : undefined}
      aria-label={[`${episodeNum}. ${episodeName}`, runtimeLabel]
        .filter(Boolean)
        .join(', ')}
    >
      <span
        className={cn(
          'flex-shrink-0 size-8 flex items-center justify-center rounded-lg text-sm font-bold tabular-nums transition-colors duration-150',
          isActive
            ? 'bg-primary/20 text-primary'
            : 'bg-muted/60 text-muted-foreground group-hover:bg-muted group-hover:text-foreground',
        )}
        aria-hidden="true"
      >
        {isActive ? <Check className="size-4" strokeWidth={3} /> : episodeNum}
      </span>

      <div className="flex-1 min-w-0">
        <p
          className={cn(
            'font-medium truncate text-sm leading-tight',
            isActive && 'font-semibold',
          )}
        >
          {episodeName}
        </p>
        {runtimeLabel && (
          <div className="flex items-center gap-2 mbs-0.5 text-xs text-muted-foreground tabular-nums">
            {runtimeLabel}
            <EpisodeSegmentTimeline
              className="flex-1"
              episodeId={episode.Id ?? ''}
              runtimeSeconds={ticksToSeconds(episode.RunTimeTicks)}
            />
          </div>
        )}
      </div>

      <Play
        className={cn(
          'size-4 flex-shrink-0 transition-opacity duration-150',
          isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
        )}
        fill="currentColor"
        strokeWidth={0}
        aria-hidden="true"
      />
    </button>
  )
}

interface SeasonButtonProps {
  season: BaseItemDto
  isSelected: boolean
  onSeasonSelect: (seasonId: string) => void
}

const SeasonButton = function SeasonButtonComponent({
  season,
  isSelected,
  onSeasonSelect,
}: SeasonButtonProps) {
  const { t } = useTranslation()
  const selectSeason = () => {
    if (season.Id) onSeasonSelect(season.Id)
  }

  const label = isSpecialSeason(season) ? 'SP' : `S${season.IndexNumber ?? '?'}`
  const fullLabel = isSpecialSeason(season)
    ? t('series.specials')
    : t('series.season', { number: season.IndexNumber ?? '?' })

  return (
    <Button
      type="button"
      size="xs"
      variant={isSelected ? 'default' : 'secondary'}
      onClick={selectSeason}
      role="tab"
      id={`switcher-season-${season.Id}`}
      aria-controls="switcher-episodes"
      aria-selected={isSelected}
      tabIndex={isSelected ? 0 : -1}
      aria-label={fullLabel}
    >
      {label}
    </Button>
  )
}

interface SeasonSelectorProps {
  seasons: Array<BaseItemDto>
  selectedSeasonId: string | null
  onSeasonSelect: (seasonId: string) => void
}

/** Season tabs above the episode list; renders nothing for single-season series. */
const SeasonSelector = function SeasonSelectorComponent({
  seasons,
  selectedSeasonId,
  onSeasonSelect,
}: SeasonSelectorProps) {
  const { t } = useTranslation()
  if (seasons.length <= 1) return null

  return (
    <>
      <div className="pbs-2">
        <div
          className="flex gap-1.5 scroll-fade-end ps-2 pbe-2 overflow-x-auto no-scrollbar"
          role="tablist"
          onKeyDown={handleTablistKeyDown}
          aria-label={t('series.seasons')}
        >
          {seasons.map((season) => {
            const isSelected = season.Id === selectedSeasonId
            return (
              <SeasonButton
                key={season.Id}
                season={season}
                isSelected={isSelected}
                onSeasonSelect={onSeasonSelect}
              />
            )
          })}
        </div>
      </div>
      <DropdownMenuSeparator className="my-0" />
    </>
  )
}

const EpisodeListContent = function EpisodeListContentComponent({
  episodes,
  currentEpisodeId,
  isLoading,
  isError,
  onSelect,
  onIntent,
  scrollElement,
}: {
  episodes: Array<BaseItemDto>
  currentEpisodeId: string | undefined
  isLoading: boolean
  isError: boolean
  onSelect: (id: string) => void
  onIntent: (id: string) => void
  scrollElement: HTMLDivElement | null
}) {
  const { t } = useTranslation()
  const shouldVirtualize = episodes.length > VIRTUALIZE_THRESHOLD
  const {
    totalSize: totalVirtualHeight,
    startIndex: virtualStartIndex,
    endIndex: virtualEndIndex,
  } = useVirtualWindow({
    enabled: shouldVirtualize,
    scrollElement,
    itemCount: episodes.length,
    itemSize: EPISODE_ROW_ESTIMATE_PX,
    overscan: EPISODE_OVERSCAN,
  })

  const currentIndex = episodes.findIndex(({ Id }) => Id === currentEpisodeId)
  useLayoutEffect(() => {
    if (!scrollElement || currentIndex === -1) return
    // By its index, as a row out of view may not be in the page.
    scrollElement.scrollTo({
      top:
        ((currentIndex + 0.5) / episodes.length) * scrollElement.scrollHeight -
        scrollElement.clientHeight / 2,
    })
  }, [scrollElement, currentIndex, episodes.length])

  if (isLoading) {
    return (
      <output
        className="flex flex-col gap-0.5"
        aria-live="polite"
        aria-busy="true"
      >
        <span className="sr-only">{t('accessibility.loading')}</span>
        {['skeleton-1', 'skeleton-2', 'skeleton-3', 'skeleton-4'].map(
          (skeletonId) => (
            <EpisodeItemSkeleton key={skeletonId} />
          ),
        )}
      </output>
    )
  }

  if (isError) {
    return (
      <EmptyState
        tone="destructive"
        icon={<AlertCircle />}
        message={t('series.loadError', 'Failed to load episodes')}
      />
    )
  }

  if (episodes.length === 0) {
    return (
      <EmptyState
        icon={<Tv />}
        message={t('series.noEpisodes', 'No episodes found')}
      />
    )
  }

  if (shouldVirtualize) {
    return (
      <div
        aria-label={t('series.episodes')}
        style={{
          height: totalVirtualHeight,
          position: 'relative',
        }}
      >
        {episodes
          .slice(virtualStartIndex, virtualEndIndex)
          .map((episode, offset) => {
            const episodeIndex = virtualStartIndex + offset

            return (
              <div
                key={episode.Id ?? `episode-${episodeIndex}`}
                style={{
                  position: 'absolute',
                  insetBlockStart: 0,
                  insetInline: 0,
                  transform: `translateY(${episodeIndex * EPISODE_ROW_ESTIMATE_PX}px)`,
                }}
              >
                <EpisodeItem
                  episode={episode}
                  isActive={episode.Id === currentEpisodeId}
                  index={episodeIndex}
                  onSelect={onSelect}
                  onIntent={onIntent}
                />
              </div>
            )
          })}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-0.5" aria-label={t('series.episodes')}>
      {episodes.map((episode, index) => (
        <EpisodeItem
          key={episode.Id}
          episode={episode}
          isActive={episode.Id === currentEpisodeId}
          index={index}
          onSelect={onSelect}
          onIntent={onIntent}
        />
      ))}
    </div>
  )
}

/** Up and Down move through the episodes; from the season tabs to the current one and back. */
function handleSwitcherKeyDown(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const { currentTarget: menu, target } = event
  const episodes = [...menu.querySelectorAll<HTMLElement>('[data-episode]')]
  const index = episodes.findIndex((episode) => episode === target)
  const current = menu.querySelector<HTMLElement>(
    '[data-episode][aria-current]',
  )
  const next =
    index === -1
      ? (current ?? episodes.at(0))
      : event.key === 'ArrowDown'
        ? episodes.at(index + 1)
        : index > 0
          ? episodes[index - 1]
          : menu.querySelector<HTMLElement>('[role=tab][aria-selected=true]')
  event.preventDefault()
  event.stopPropagation()
  next?.focus()
}

export default function EpisodeSwitcher({
  currentEpisode,
  className,
}: EpisodeSwitcherProps) {
  const { t } = useTranslation()
  const { goToEpisode, preloadEpisode } = useEpisodeRouteNavigation()
  const [open, setOpen] = useState(false)
  const [episodeListElement, setEpisodeListElement] =
    useState<HTMLDivElement | null>(null)

  const { SeriesId: seriesId, SeasonId: currentSeasonId } = currentEpisode
  // overrideSeasonId: set when user manually picks a season tab; null = follow current episode
  const [overrideSeasonId, setOverrideSeasonId] = useState<string | null>(null)
  const selectedSeasonId = overrideSeasonId ?? currentSeasonId ?? null

  const { data: seasons = NO_ITEMS } = useSeasons(seriesId ?? '', {
    enabled: open && !!seriesId,
  })
  const {
    data: episodes = NO_ITEMS,
    isLoading,
    isError,
  } = useEpisodes(seriesId ?? '', selectedSeasonId ?? '', {
    enabled: open && !!seriesId && !!selectedSeasonId,
  })

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) setOverrideSeasonId(null)
    setOpen(nextOpen)
  }

  const handleEpisodeSelect = (episodeId: string) => {
    setOpen(false)
    goToEpisode(episodeId)
  }

  if (!seriesId || currentEpisode.Type !== 'Episode') return null

  // Same label the Header renders in its sr-only <h1> for this episode.
  const displayTitle = formatEpisodeLabel(currentEpisode) ?? ''

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <TitleMenuTrigger
        className={className}
        aria-label={t('player.selectEpisode', 'Select episode')}
      >
        <span className="page-title">{displayTitle}</span>
      </TitleMenuTrigger>

      <DropdownMenuContent
        align="start"
        sideOffset={8}
        className="w-72 flex flex-col p-0 overflow-clip"
        onKeyDown={handleSwitcherKeyDown}
      >
        <SeasonSelector
          seasons={seasons}
          selectedSeasonId={selectedSeasonId}
          onSeasonSelect={setOverrideSeasonId}
        />

        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {t('series.episodes', 'Episodes')}
            {episodes.length > 0 && (
              <span className="opacity-60">({episodes.length})</span>
            )}
          </DropdownMenuLabel>
        </DropdownMenuGroup>

        <div
          ref={setEpisodeListElement}
          className="min-h-0 overflow-y-auto max-h-(--spacing-popup-max-height) px-1.5 pbe-1.5"
          role="tabpanel"
          id="switcher-episodes"
          aria-labelledby={
            seasons.length > 1
              ? `switcher-season-${selectedSeasonId}`
              : undefined
          }
          aria-label={seasons.length > 1 ? undefined : t('series.episodes')}
        >
          <EpisodeListContent
            episodes={episodes}
            currentEpisodeId={currentEpisode.Id}
            isLoading={isLoading}
            isError={isError}
            onSelect={handleEpisodeSelect}
            onIntent={preloadEpisode}
            scrollElement={episodeListElement}
          />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
