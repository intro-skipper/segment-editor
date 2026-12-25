import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'

export function ArtistSkeleton() {
  const { t } = useTranslation()
  return (
    <div
      className="flex-1 px-fluid-md py-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{t('accessibility.loading')}</span>
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        <div className="grid grid-cols-media gap-fluid-md">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="aspect-square w-full rounded-2xl" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
