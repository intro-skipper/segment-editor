import { Skeleton } from '@/components/ui/skeleton'
import { EpisodeListSkeleton } from '@/components/views/EpisodeListSkeleton'

/** The route's pending screen: the season tabs and episode rows in SeriesView's shape. */
export function SeriesSkeleton() {
  return (
    <div
      className="flex-1 px-fluid-md py-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Loading series</span>
      <div className="mx-auto w-full max-w-5xl">
        <div className="flex gap-2 md:gap-3 pbe-2 md:pbe-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-24 rounded-full" />
          ))}
        </div>
        <div className="mbs-2 md:mbs-4">
          <EpisodeListSkeleton />
        </div>
      </div>
    </div>
  )
}
