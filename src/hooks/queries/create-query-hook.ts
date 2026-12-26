/**
 * Query options with the app's cache times, retry policy and error logging,
 * for useServerQuery and the route loaders' ensureQueryData.
 */

import {
  QueryError,
  getRetryDelay,
  handleQueryError,
  shouldRetryQuery,
} from './query-error-handling'
import { QUERY_GC_TIMES, QUERY_STALE_TIMES } from './query-constants'
import type {
  QueryKey,
  UseQueryOptions,
  UseSuspenseQueryOptions,
} from '@tanstack/react-query'

type CacheDuration = 'SHORT' | 'MEDIUM' | 'LONG'

interface StandardQueryOptions<TData> {
  queryKey: QueryKey
  queryFn: (context: { signal?: AbortSignal }) => Promise<TData>
  cacheDuration?: CacheDuration
  operation: string
  select?: (data: TData) => TData
}

type StandardQueryResult<TData> = UseSuspenseQueryOptions<
  TData,
  QueryError,
  TData
> & {
  throwOnError: NonNullable<
    UseQueryOptions<TData, QueryError, TData>['throwOnError']
  >
}

export function createStandardQueryOptions<TData>({
  queryKey,
  queryFn,
  cacheDuration = 'MEDIUM',
  operation,
  select,
}: StandardQueryOptions<TData>): StandardQueryResult<TData> {
  return {
    queryKey,
    // Passed on whole, as merely reading its signal makes a query cancellable.
    queryFn: async (context) => {
      try {
        return await queryFn(context)
      } catch (e) {
        throw QueryError.from(e)
      }
    },
    staleTime: QUERY_STALE_TIMES[cacheDuration],
    gcTime: QUERY_GC_TIMES[cacheDuration],
    retry: shouldRetryQuery,
    retryDelay: getRetryDelay,
    select,
    throwOnError: (cause: unknown) => {
      handleQueryError(cause, { queryKey, operation })
      return false
    },
  }
}
