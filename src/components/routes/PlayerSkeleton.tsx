import { Skeleton } from '@/components/ui/skeleton'

export function PlayerSkeleton() {
  return (
    <div
      className="flex-1 px-fluid-md pbs-4 pbe-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Loading player</span>
      <div className="max-w-6xl mx-auto flex flex-col gap-4">
        <Skeleton className="aspect-video max-h-(--spacing-player-max-height) w-full rounded-2xl" />
        <Skeleton className="my-1 h-2 w-full rounded-full" />
        <Skeleton className="h-10 w-2/5 rounded-full pointer-coarse:h-12" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-26 w-full rounded-2xl" />
          <Skeleton className="h-26 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  )
}
