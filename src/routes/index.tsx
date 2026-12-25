/**
 * Index route - Main entry point for the application.
 * Renders the FilterView for browsing media collections.
 *
 * URL search params:
 * - collection: Selected collection ID (nullable, owned by the root route)
 * - page: Current page number (defaults to 1)
 * - search: Search filter string (nullable)
 */

import { createFileRoute } from '@tanstack/react-router'
import * as z from 'zod/mini'

import FilterView from '@/components/filter/FilterView'
import { FeatureErrorBoundary } from '@/components/ui/feature-error-boundary'
import { MediaGridSkeleton } from '@/components/ui/loading-skeleton'
import { currentQueryIdentity } from '@/hooks/queries/query-identity'
import {
  collectionsQueryOptions,
  itemsQueryOptions,
  libraryPage,
} from '@/services/items/queries'
import { getCredentials } from '@/services/jellyfin'
import { useSessionStore } from '@/stores/session-store'

/** URL search params schema for the index route */
const indexSearchSchema = z.object({
  page: z.catch(
    z.optional(z.coerce.number().check(z.positive(), z.multipleOf(1))),
    1,
  ),
  search: z.catch(z.optional(z.string()), undefined),
})

/** Loading skeleton for the index page. */
function IndexSkeleton() {
  return (
    <div
      className="flex-1 px-fluid-md pbe-8"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Loading media library</span>
      <div className="max-w-7xl mx-auto">
        <MediaGridSkeleton count={12} />
      </div>
    </div>
  )
}

export const Route = createFileRoute('/')({
  // Most visits start here, so its code comes with the entry.
  codeSplitGroupings: [],
  component: IndexPage,
  validateSearch: indexSearchSchema,
  loaderDeps: ({ search }) => search,
  // Starts the requests while the connection check is still running.
  loader: ({ context: { queryClient }, deps }) => {
    const { serverAddress, accessToken } = getCredentials()
    if (!serverAddress || !accessToken) return
    const identity = currentQueryIdentity()
    void queryClient.prefetchQuery(collectionsQueryOptions.list(identity))
    if (!deps.collection) return
    const { pageSize } = useSessionStore.getState()
    void queryClient.prefetchQuery(
      itemsQueryOptions.list(
        identity,
        libraryPage(deps, deps.page ?? 1, pageSize),
      ),
    )
  },
  pendingComponent: IndexSkeleton,
})

function IndexPage() {
  return (
    <FeatureErrorBoundary featureName="Media Browser" showNavigation={false}>
      <FilterView />
    </FeatureErrorBoundary>
  )
}
