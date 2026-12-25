import { useTranslation } from 'react-i18next'
import type { ErrorComponentProps } from '@tanstack/react-router'

import { RouteErrorFallback } from '@/components/ui/route-error-fallback'
import { AppError, ErrorCodes } from '@/lib/unified-error'
import { useApiStore } from '@/stores/api-store'

const isNetworkError = (error: unknown): boolean =>
  error instanceof AppError && error.code === ErrorCodes.NETWORK_ERROR

export function DetailRouteErrorComponent({
  error,
}: ErrorComponentProps): React.ReactNode {
  const { t } = useTranslation()
  const address = useApiStore((state) => state.serverAddress)

  if (!(error instanceof Error)) return <RouteErrorFallback />
  return isNetworkError(error) || isNetworkError(error.cause) ? (
    <RouteErrorFallback
      title={t('connection.unreachable')}
      message={t('connection.unreachableDescription', { address })}
    />
  ) : (
    <RouteErrorFallback message={error.message} />
  )
}
