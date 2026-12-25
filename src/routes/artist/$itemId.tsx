// @refresh reset
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { currentQueryIdentity } from '@/hooks/queries/query-identity'
import { artistQueryOptions, itemsQueryOptions } from '@/services/items/queries'
import { ArtistPage } from '@/components/routes/ArtistItemRoute'
import { ArtistSkeleton } from '@/components/routes/ArtistSkeleton'
import { DetailRouteErrorComponent } from '../-detail-route-error-component'
import {
  assertItemFound,
  assertJellyfinCredentials,
} from '../-detail-route-loader-utils'

const jellyfinIdSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i,
    'Invalid artist ID format',
  )

const artistParamsSchema = z.object({
  itemId: jellyfinIdSchema,
})

export const Route = createFileRoute('/artist/$itemId')({
  params: {
    parse: (params) => artistParamsSchema.parse(params),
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
