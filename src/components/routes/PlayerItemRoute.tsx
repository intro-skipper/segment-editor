import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'

import { itemsQueryOptions } from '@/services/items/queries'
import { useQueryIdentity } from '@/hooks/queries/query-identity'
import { PlayerEditor } from '@/components/player/PlayerEditor'
import { RouteErrorFallback } from '@/components/ui/route-error-fallback'
import { FeatureErrorBoundary } from '@/components/ui/feature-error-boundary'

const routeApi = getRouteApi('/player/$itemId')

export function PlayerPage() {
  const { itemId } = routeApi.useParams()
  const identity = useQueryIdentity()
  const { fetchSegments } = routeApi.useSearch()

  const { data: item } = useSuspenseQuery(
    itemsQueryOptions.detail(identity, itemId),
  )

  if (!item) {
    return <RouteErrorFallback message="Item not found" />
  }

  return (
    <div className="flex flex-1 flex-col px-fluid-md pbs-4 pbe-6">
      <FeatureErrorBoundary featureName="Player">
        <div className="animate-in fade-in animation-duration-300">
          <PlayerEditor item={item} fetchSegments={fetchSegments} />
        </div>
      </FeatureErrorBoundary>
    </div>
  )
}
