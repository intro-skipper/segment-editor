import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { itemsQueryOptions } from '@/services/items/queries'
import { useQueryIdentity } from '@/hooks/queries/query-identity'
import { PlayerEditor } from '@/components/player/PlayerEditor'
import { RouteErrorFallback } from '@/components/ui/route-error-fallback'
import { FeatureErrorBoundary } from '@/components/ui/feature-error-boundary'

const routeApi = getRouteApi('/player/$itemId')

export function PlayerPage() {
  const { t } = useTranslation()
  const { itemId } = routeApi.useParams()
  const identity = useQueryIdentity()
  const { fetchSegments } = routeApi.useSearch()

  const { data: item } = useSuspenseQuery(
    itemsQueryOptions.detail(identity, itemId),
  )

  if (!item) {
    return <RouteErrorFallback message={t('items.notFound')} />
  }

  return (
    <div className="flex flex-1 flex-col px-fluid-md pbs-4">
      <FeatureErrorBoundary featureName="Player">
        <div className="flex flex-1 flex-col animate-in fade-in animation-duration-300">
          <PlayerEditor item={item} fetchSegments={fetchSegments} />
        </div>
      </FeatureErrorBoundary>
    </div>
  )
}
