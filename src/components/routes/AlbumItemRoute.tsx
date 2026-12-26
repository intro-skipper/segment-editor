import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { albumQueryOptions, itemsQueryOptions } from '@/services/items/queries'
import { useQueryIdentity } from '@/hooks/queries/query-identity'
import { AlbumView } from '@/components/views/AlbumView'
import { RouteErrorFallback } from '@/components/ui/route-error-fallback'
import { FeatureErrorBoundary } from '@/components/ui/feature-error-boundary'

const routeApi = getRouteApi('/album/$itemId')

export function AlbumPage() {
  const { t } = useTranslation()
  const { itemId } = routeApi.useParams()
  const identity = useQueryIdentity()

  const { data: album } = useSuspenseQuery(
    itemsQueryOptions.detail(identity, itemId),
  )
  const { data: tracks } = useSuspenseQuery(
    albumQueryOptions.tracks(identity, itemId),
  )

  if (!album) {
    return <RouteErrorFallback message={t('items.notFound')} />
  }

  return (
    <div className="flex flex-1 flex-col px-fluid-md py-6">
      <FeatureErrorBoundary featureName="Album">
        <AlbumView album={album} tracks={tracks} />
      </FeatureErrorBoundary>
    </div>
  )
}
