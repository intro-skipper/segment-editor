import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Play, RefreshCw, Tv } from 'lucide-react'

import type { BaseItemDto } from '@/types/jellyfin'
import {
  NO_ITEMS,
  seriesQueryOptions,
  useEpisodes,
} from '@/services/items/queries'
import { useQueryIdentity } from '@/hooks/queries/query-identity'
import { NO_SEGMENTS, useSegments } from '@/services/segments/queries'
import { useInView } from '@/hooks/use-in-view'
import { ItemImage } from '@/components/media/ItemImage'
import { SegmentTimeline } from '@/components/segment/SegmentTimeline'
import { Button } from '@/components/ui/button'
import { InteractiveCard } from '@/components/ui/interactive-card'
import { EpisodeListSkeleton } from '@/components/views/EpisodeListSkeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { handleTablistKeyDown } from '@/lib/tablist-keyboard'
import { cn } from '@/lib/utils'
import { resolveSelectedSeasonId } from '@/lib/series-utils'
import { ticksToSeconds } from '@/lib/time-utils'

interface SeriesViewProps {
  series: BaseItemDto
  seasons: Array<BaseItemDto>
  selectedSeasonId?: string | null
  onSeasonSelect: (seasonId: string) => void
}

interface SeasonTabsProps {
  seasons: Array<BaseItemDto>
  selectedSeasonId: string | null
  onSeasonSelect: (seasonId: string) => void
  /** Pointer or focus reached a tab: warm its episodes so the switch is instant. */
  onSeasonIntent: (seasonId: string) => void
}

const SeasonTabs = function SeasonTabsComponent({
  seasons,
  selectedSeasonId,
  onSeasonSelect,
  onSeasonIntent,
}: SeasonTabsProps) {
  const { t } = useTranslation()

  return (
    <div
      className="flex gap-2 md:gap-3 scroll-fade-end overflow-x-auto pbe-2 md:pbe-3 no-scrollbar relative z-10"
      role="tablist"
      onKeyDown={handleTablistKeyDown}
      aria-label={t('series.seasons')}
    >
      {seasons.map((season, index) => {
        const isSelected = season.Id === selectedSeasonId
        const label =
          season.Name ??
          t('series.season', { number: season.IndexNumber ?? index + 1 })

        return (
          <Button
            type="button"
            key={season.Id}
            size="lg"
            variant={isSelected ? 'default' : 'secondary'}
            role="tab"
            aria-selected={isSelected}
            id={`season-${season.Id}`}
            aria-controls="season-panel"
            tabIndex={isSelected ? 0 : -1}
            onClick={() => season.Id && onSeasonSelect(season.Id)}
            onPointerEnter={() => season.Id && onSeasonIntent(season.Id)}
            onFocus={() => season.Id && onSeasonIntent(season.Id)}
          >
            {label}
          </Button>
        )
      })}
    </div>
  )
}

interface EpisodeSegmentTimelineProps {
  episodeId: string
  runtimeSeconds: number
}

/**
 * Prefetch margin for per-episode segment queries. Rows within this distance
 * of the viewport start fetching, so bars are ready as the user scrolls
 * while off-screen rows of large seasons don't fire requests on mount.
 */
const SEGMENT_PREFETCH_ROOT_MARGIN = '600px 0px'

function EpisodeSegmentTimeline({
  episodeId,
  runtimeSeconds,
}: EpisodeSegmentTimelineProps) {
  const { ref, inView } = useInView<HTMLDivElement>({
    rootMargin: SEGMENT_PREFETCH_ROOT_MARGIN,
  })
  const { data, isPending, isError } = useSegments(episodeId, {
    enabled: inView,
  })

  // Keep the observer target mounted for cached errors so entering the
  // viewport can re-enable the query and retry it.
  if (!episodeId) return null

  return (
    <div ref={ref} className="mbs-2 md:mbs-2.5">
      {!isError && (
        <SegmentTimeline
          segments={data?.segments ?? NO_SEGMENTS}
          runtimeSeconds={runtimeSeconds}
          isLoading={isPending}
        />
      )}
    </div>
  )
}

interface EpisodeCardProps {
  episode: BaseItemDto
  episodeId: string
  onEpisodeClick: (episodeId: string) => void
}

const EpisodeCard = function EpisodeCardComponent({
  episode,
  episodeId,
  onEpisodeClick,
}: EpisodeCardProps) {
  const { t } = useTranslation()

  const episodeLabel = `S${episode.ParentIndexNumber ?? '?'}E${episode.IndexNumber ?? '?'}`
  const runtime = episode.RunTimeTicks
    ? Math.round(episode.RunTimeTicks / 600_000_000)
    : null
  const episodeName = episode.Name || episodeLabel
  const runtimeLabel = runtime && t('series.minutes', { count: runtime })
  const ariaLabel = [`${episodeLabel}: ${episodeName}`, runtimeLabel]
    .filter(Boolean)
    .join(', ')
  const selectEpisode = () => {
    onEpisodeClick(episodeId)
  }

  return (
    <InteractiveCard onClick={selectEpisode} aria-label={ariaLabel}>
      <div className="relative flex-shrink-0 size-episode-thumb rounded-lg overflow-clip bg-muted">
        <ItemImage
          item={episode}
          maxWidth={192}
          aspectRatio="aspect-square"
          className="w-full h-full object-cover"
        />
        <div
          className={cn(
            'absolute inset-0 flex items-center justify-center',
            'bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity duration-200',
          )}
          aria-hidden="true"
        >
          <Play className="size-6 md:size-8 text-white fill-white" />
        </div>
      </div>

      <div className="flex-grow min-w-0 py-0.5 md:py-1">
        <p className="font-semibold truncate leading-snug text-fluid-body text-foreground">
          {episode.Name || episodeLabel}
        </p>
        <p className="text-fluid-body truncate mbs-0.5 md:mbs-1 text-muted-foreground tabular-nums">
          {episode.Name ? episodeLabel : t('series.episode')}
          {runtimeLabel && ` · ${runtimeLabel}`}
        </p>
        <EpisodeSegmentTimeline
          episodeId={episodeId}
          runtimeSeconds={ticksToSeconds(episode.RunTimeTicks)}
        />
      </div>
    </InteractiveCard>
  )
}

interface SeasonEpisodesProps {
  seriesId: string
  season: BaseItemDto
}

function SeasonEpisodes({ seriesId, season }: SeasonEpisodesProps) {
  const { t } = useTranslation()
  const navigate = useNavigate({ from: '/series/$itemId' })

  const {
    data: episodes = NO_ITEMS,
    isPending,
    error,
    refetch,
  } = useEpisodes(seriesId, season.Id ?? '', { enabled: !!season.Id })

  const handleEpisodeClick = (episodeId: string) => {
    void navigate({
      to: '/player/$itemId',
      params: { itemId: episodeId },
      search: { fetchSegments: 'true' },
    })
  }

  // Pending, not just fetching: a query paused offline must not read as an empty season.
  if (isPending) {
    return (
      <div role="status" aria-busy="true">
        <span className="sr-only">
          {t('series.loadingEpisodes', {
            season: season.Name ?? season.IndexNumber,
          })}
        </span>
        <EpisodeListSkeleton />
      </div>
    )
  }

  if (error) {
    return (
      <EmptyState
        tone="destructive"
        icon={<AlertCircle />}
        message={t('series.episodeLoadError')}
        action={
          <Button variant="outline" onClick={() => refetch()}>
            <RefreshCw aria-hidden="true" />
            {t('common.retry')}
          </Button>
        }
      />
    )
  }

  if (episodes.length === 0) {
    return <EmptyState icon={<Tv />} message={t('series.noEpisodes')} />
  }

  return (
    <div className="flex flex-col gap-2 md:gap-3">
      {episodes.map((episode) => (
        <div
          key={episode.Id}
          style={{
            contentVisibility: 'auto',
            containIntrinsicSize: '0 120px',
          }}
        >
          <EpisodeCard
            episode={episode}
            episodeId={episode.Id ?? ''}
            onEpisodeClick={handleEpisodeClick}
          />
        </div>
      ))}
    </div>
  )
}

export function SeriesView({
  series,
  seasons,
  selectedSeasonId: selectedSeasonIdProp,
  onSeasonSelect,
}: SeriesViewProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const identity = useQueryIdentity()

  const prefetchSeason = (seasonId: string) => {
    if (series.Id) {
      void queryClient.prefetchQuery(
        seriesQueryOptions.episodes(identity, series.Id, seasonId),
      )
    }
  }

  const resolvedSelectedSeasonId = resolveSelectedSeasonId(
    seasons,
    selectedSeasonIdProp,
  )

  const selectedSeason = seasons.find((s) => s.Id === resolvedSelectedSeasonId)

  if (seasons.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4">
        <EmptyState icon={<Tv />} message={t('series.noSeasons')} />
      </div>
    )
  }

  return (
    <div className="w-full max-w-5xl mx-auto relative z-10">
      <SeasonTabs
        seasons={seasons}
        selectedSeasonId={resolvedSelectedSeasonId}
        onSeasonSelect={onSeasonSelect}
        onSeasonIntent={prefetchSeason}
      />

      <div
        className="mbs-2 md:mbs-4"
        role="tabpanel"
        id="season-panel"
        aria-labelledby={`season-${resolvedSelectedSeasonId}`}
      >
        {selectedSeason && series.Id && (
          <SeasonEpisodes
            key={selectedSeason.Id}
            seriesId={series.Id}
            season={selectedSeason}
          />
        )}
      </div>
    </div>
  )
}
