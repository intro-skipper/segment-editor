import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { artistQueryOptions, itemsQueryOptions } from '@/services/items/queries'
import { useQueryIdentity } from '@/hooks/queries/query-identity'
import { ArtistView } from '@/components/views/ArtistView'
import { RouteErrorFallback } from '@/components/ui/route-error-fallback'
import { FeatureErrorBoundary } from '@/components/ui/feature-error-boundary'

const routeApi = getRouteApi('/artist/$itemId')

export function ArtistPage() {
  const { t } = useTranslation()
  const { itemId } = routeApi.useParams()
  const identity = useQueryIdentity()

  const { data: artist } = useSuspenseQuery(
    itemsQueryOptions.detail(identity, itemId),
  )
  const { data: albums } = useSuspenseQuery(
    artistQueryOptions.albums(identity, itemId),
  )

  if (!artist) {
    return <RouteErrorFallback message={t('items.notFound')} />
  }

  return (
    <div className="flex flex-1 flex-col px-fluid-md py-6">
      <FeatureErrorBoundary featureName="Artist">
        <ArtistView artist={artist} albums={albums} />
      </FeatureErrorBoundary>
    </div>
  )
}
