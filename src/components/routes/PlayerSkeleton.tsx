import { useTranslation } from 'react-i18next'
import { PLAYER_COLUMNS } from '@/components/player/player-columns'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/** As high as a row of the segment list. */
const ROW_CLASS =
  'h-49.5 w-full rounded-2xl pointer-coarse:h-58.5 @lg:h-38.5 @lg:pointer-coarse:h-44.5 @4xl:h-23 @4xl:pointer-coarse:h-26'

export function PlayerSkeleton() {
  const { t } = useTranslation()
  return (
    <div
      className="flex-1 px-fluid-md pbs-4 pbe-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{t('accessibility.loading')}</span>
      <div
        className={cn('mx-auto flex max-w-6xl flex-col gap-4', PLAYER_COLUMNS)}
      >
        <div className="flex flex-col gap-3 sm:gap-4 short:gap-3">
          <Skeleton className="aspect-video max-h-(--spacing-player-max-height) w-full rounded-2xl" />
          <div className="flex h-8.5 items-center pointer-coarse:h-14.5 short:h-8">
            <Skeleton className="h-2 w-full rounded-full" />
          </div>
          <Skeleton className="h-10 w-2/5 rounded-full pointer-coarse:h-12" />
        </div>
        <div className="@container flex flex-col gap-3">
          <Skeleton className={ROW_CLASS} />
          <Skeleton className={ROW_CLASS} />
          <Skeleton className={ROW_CLASS} />
        </div>
      </div>
    </div>
  )
}
