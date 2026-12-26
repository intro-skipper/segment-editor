import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'

export function AlbumSkeleton() {
  const { t } = useTranslation()
  return (
    <div
      className="flex-1 px-fluid-md py-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{t('accessibility.loading')}</span>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <div className="flex flex-col sm:flex-row gap-fluid-md">
          <Skeleton className="shrink-0 size-(--spacing-thumbnail-sm) sm:size-(--spacing-thumbnail-md) rounded-2xl mx-auto sm:mx-0" />
          <div className="flex flex-col justify-end items-center sm:items-start gap-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <div className="flex flex-col gap-2 md:gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-2xl" />
          ))}
        </div>
      </div>
    </div>
  )
}
