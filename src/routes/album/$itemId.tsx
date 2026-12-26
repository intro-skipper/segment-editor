// @refresh reset
import { createFileRoute } from '@tanstack/react-router'

import { ItemParamsSchema } from '@/lib/schemas'
import { currentQueryIdentity } from '@/hooks/queries/query-identity'
import { albumQueryOptions, itemsQueryOptions } from '@/services/items/queries'
import { AlbumPage } from '@/components/routes/AlbumItemRoute'
import { AlbumSkeleton } from '@/components/routes/AlbumSkeleton'
import { DetailRouteErrorComponent } from '../-detail-route-error-component'
import {
  assertItemFound,
  assertJellyfinCredentials,
} from '../-detail-route-loader-utils'

export const Route = createFileRoute('/album/$itemId')({
  params: {
    parse: (params) => ItemParamsSchema.parse(params),
    stringify: (params) => params,
  },
  loader: async ({ params, context, abortController }) => {
    const { itemId } = params
    const { queryClient } = context

    assertJellyfinCredentials()
    const identity = currentQueryIdentity()

    const [album] = await Promise.all([
      queryClient.ensureQueryData(itemsQueryOptions.detail(identity, itemId)),
      queryClient.ensureQueryData(albumQueryOptions.tracks(identity, itemId)),
    ])
    assertItemFound(album, abortController.signal)
  },
  errorComponent: DetailRouteErrorComponent,
  pendingComponent: AlbumSkeleton,
  component: AlbumPage,
})
