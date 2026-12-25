import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'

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
      <div className="max-w-6xl mx-auto flex flex-col gap-4 side:grid side:max-w-none side:grid-cols-2 side:items-start">
        <div className="flex flex-col gap-4">
          <Skeleton className="aspect-video max-h-(--spacing-player-max-height) w-full rounded-2xl" />
          <Skeleton className="my-1 h-2 w-full rounded-full" />
          <Skeleton className="h-10 w-2/5 rounded-full pointer-coarse:h-12" />
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-26 w-full rounded-2xl" />
          <Skeleton className="h-26 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  )
}
