import {
  createRootRouteWithContext,
  retainSearchParams,
} from '@tanstack/react-router'
import * as z from 'zod/mini'

// Initialize i18next
import '../i18n/config'

import type { QueryClient } from '@tanstack/react-query'

import { NotFoundComponent, RootComponent } from './-root-components'

interface MyRouterContext {
  queryClient: QueryClient
}

const rootSearchSchema = z.object({
  collection: z.catch(z.optional(z.string()), undefined),
})

export const Route = createRootRouteWithContext<MyRouterContext>()({
  component: RootComponent,
  validateSearch: rootSearchSchema,
  // The library an item was opened from, for Home and the search.
  search: { middlewares: [retainSearchParams(['collection'])] },
  notFoundComponent: NotFoundComponent,
})
