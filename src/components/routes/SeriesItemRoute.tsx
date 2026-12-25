import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { itemsQueryOptions, seriesQueryOptions } from '@/services/items/queries'
import { useQueryIdentity } from '@/hooks/queries/query-identity'
import { SeriesView } from '@/components/views/SeriesView'
import { RouteErrorFallback } from '@/components/ui/route-error-fallback'
import { FeatureErrorBoundary } from '@/components/ui/feature-error-boundary'

const routeApi = getRouteApi('/series/$itemId')

export function SeriesPage() {
  const { t } = useTranslation()
  const { itemId } = routeApi.useParams()
  const identity = useQueryIdentity()
  const { seasonId } = routeApi.useSearch()
  const navigate = useNavigate({ from: '/series/$itemId' })

  const { data: series } = useSuspenseQuery(
    itemsQueryOptions.detail(identity, itemId),
  )
  const { data: seasons } = useSuspenseQuery(
    seriesQueryOptions.seasons(identity, itemId),
  )

  const handleSeasonSelect = (id: string) => {
    void navigate({
      search: (prev) => ({ ...prev, seasonId: id }),
      replace: true,
    })
  }

  if (!series) {
    return <RouteErrorFallback message={t('items.notFound')} />
  }

  if (seasons.length === 0) {
    return (
      <RouteErrorFallback
        message="No seasons found for this series"
        showRetry={false}
      />
    )
  }

  return (
    <div className="flex flex-1 flex-col px-fluid-md py-6">
      <FeatureErrorBoundary featureName="Series">
        <SeriesView
          series={series}
          seasons={seasons}
          selectedSeasonId={seasonId}
          onSeasonSelect={handleSeasonSelect}
        />
      </FeatureErrorBoundary>
    </div>
  )
}
