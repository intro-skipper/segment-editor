import { NO_SEGMENTS, useSegments } from '@/services/segments/queries'
import { useInView } from '@/hooks/use-in-view'
import { SegmentTimeline } from '@/components/segment/SegmentTimeline'

interface EpisodeSegmentTimelineProps {
  episodeId: string
  runtimeSeconds: number
  className?: string
}

/**
 * Prefetch margin for per-episode segment queries. Rows within this distance
 * of the viewport start fetching, so bars are ready as the user scrolls
 * while off-screen rows of large seasons don't fire requests on mount.
 */
const SEGMENT_PREFETCH_ROOT_MARGIN = '600px 0px'

/** An episode's segments, read once it comes near the viewport. */
export function EpisodeSegmentTimeline({
  episodeId,
  runtimeSeconds,
  className,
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
    <div ref={ref} className={className}>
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
