import { useTranslation } from 'react-i18next'
import { Skeleton } from './skeleton'
import { cn } from '@/lib/utils'
import { staggerDelay, STAGGER_SLOW } from '@/lib/animation-utils'

interface SegmentLoadingStateProps {
  count?: number
  className?: string
}

export function SegmentLoadingState({
  count = 3,
  className,
}: SegmentLoadingStateProps) {
  const { t } = useTranslation()
  return (
    <output
      className={cn('flex flex-col gap-3', className)}
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{t('accessibility.loading')}</span>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className={cn(
            'p-4 rounded-2xl border border-border/50 bg-card',
            'animate-in fade-in animation-duration-300',
          )}
          style={{ animationDelay: staggerDelay(i, STAGGER_SLOW) }}
        >
          <div className="flex items-center justify-between mbe-3">
            <Skeleton className="h-6 w-20 rounded-full" />
            <div className="flex gap-2">
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="size-8 rounded-full" />
            </div>
          </div>
          <Skeleton className="h-11 w-full rounded-lg mbe-4" />
          <div className="flex items-center gap-4">
            <Skeleton className="h-8 w-24 rounded-full" />
            <Skeleton className="h-4 w-8" />
            <Skeleton className="h-8 w-24 rounded-full" />
          </div>
        </div>
      ))}
    </output>
  )
}
