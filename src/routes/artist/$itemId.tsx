// @refresh reset
import { createFileRoute } from '@tanstack/react-router'

import { ItemParamsSchema } from '@/lib/schemas'
import { currentQueryIdentity } from '@/hooks/queries/query-identity'
import { artistQueryOptions, itemsQueryOptions } from '@/services/items/queries'
import { ArtistPage } from '@/components/routes/ArtistItemRoute'
import { ArtistSkeleton } from '@/components/routes/ArtistSkeleton'
import { DetailRouteErrorComponent } from '../-detail-route-error-component'
import {
  assertItemFound,
  assertJellyfinCredentials,
} from '../-detail-route-loader-utils'

export const Route = createFileRoute('/artist/$itemId')({
  params: {
    parse: (params) => ItemParamsSchema.parse(params),
    stringify: (params) => params,
  },
  loader: async ({ params, context, abortController }) => {
    const { itemId } = params
    const { queryClient } = context

    assertJellyfinCredentials()
    const identity = currentQueryIdentity()

    const [artist] = await Promise.all([
      queryClient.ensureQueryData(itemsQueryOptions.detail(identity, itemId)),
      queryClient.ensureQueryData(artistQueryOptions.albums(identity, itemId)),
    ])
    assertItemFound(artist, abortController.signal)
  },
  errorComponent: DetailRouteErrorComponent,
  pendingComponent: ArtistSkeleton,
  component: ArtistPage,
})
