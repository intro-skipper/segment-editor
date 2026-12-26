// @refresh reset
import { createFileRoute } from '@tanstack/react-router'
import * as z from 'zod/mini'

import i18n from '@/i18n/config'
import { ItemParamsSchema } from '@/lib/schemas'
import { currentQueryIdentity } from '@/hooks/queries/query-identity'
import { itemsQueryOptions } from '@/services/items/queries'
import { getPosterUrl } from '@/services/items/images'
import { fetchBlobUrl } from '@/lib/cache-manager'
import { getSeedColor } from '@/hooks/use-artwork-color'
import { selectMonochrome, useAppStore } from '@/stores/app-store'
import { segmentsQueryOptions } from '@/services/segments/queries'
import { EpisodeNavigation } from '@/components/lazy-components'
import { PlayerPage } from '@/components/routes/PlayerItemRoute'
import { PlayerSkeleton } from '@/components/routes/PlayerSkeleton'
import { DetailRouteErrorComponent } from '../-detail-route-error-component'
import {
  assertItemFound,
  assertJellyfinCredentials,
} from '../-detail-route-loader-utils'

const playerSearchSchema = z.object({
  fetchSegments: z._default(
    z.union([
      z.boolean(),
      z.pipe(
        z.string(),
        z.transform((val) => val === 'true'),
      ),
    ]),
    true,
  ),
})

export const Route = createFileRoute('/player/$itemId')({
  params: {
    parse: (params) => ItemParamsSchema.parse(params),
    stringify: (params) => params,
  },
  validateSearch: playerSearchSchema,
  loaderDeps: ({ search }) => ({ fetchSegments: search.fetchSegments }),
  loader: async ({ params, context, deps, abortController }) => {
    const { itemId } = params
    const { queryClient } = context

    assertJellyfinCredentials()
    const identity = currentQueryIdentity()

    const segmentsPromise = deps.fetchSegments
      ? queryClient
          .ensureQueryData(segmentsQueryOptions.list(identity, itemId))
          .catch((cause: unknown) => {
            throw new Error(i18n.t('editor.segmentsNotLoaded'), { cause })
          })
      : undefined
    void segmentsPromise?.catch(() => undefined)

    const item = await queryClient.ensureQueryData(
      itemsQueryOptions.detail(identity, itemId),
    )
    assertItemFound(item, abortController.signal)
    void EpisodeNavigation.preload?.()
    const poster = getPosterUrl(item)
    if (poster) {
      void (selectMonochrome(useAppStore.getState())
        ? fetchBlobUrl(poster)
        : getSeedColor(poster))
    }

    await segmentsPromise
  },
  errorComponent: DetailRouteErrorComponent,
  pendingComponent: PlayerSkeleton,
  component: PlayerPage,
})
