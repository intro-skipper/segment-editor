// @refresh reset
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { currentQueryIdentity } from '@/hooks/queries/query-identity'
import { albumQueryOptions, itemsQueryOptions } from '@/services/items/queries'
import { AlbumPage } from '@/components/routes/AlbumItemRoute'
import { AlbumSkeleton } from '@/components/routes/AlbumSkeleton'
import { DetailRouteErrorComponent } from '../-detail-route-error-component'
import {
  assertItemFound,
  assertJellyfinCredentials,
} from '../-detail-route-loader-utils'

const jellyfinIdSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i,
    'Invalid album ID format',
  )

const albumParamsSchema = z.object({
  itemId: jellyfinIdSchema,
})

export const Route = createFileRoute('/album/$itemId')({
  params: {
    parse: (params) => albumParamsSchema.parse(params),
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
