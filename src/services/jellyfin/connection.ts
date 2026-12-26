/**
 * Connection testing and credential management.
 * Single Responsibility: Connection validation and credential resolution.
 * @module services/jellyfin/connection
 */

import {
  getPluginCredentials,
  getRequestConfig,
  isAborted,
  withApi,
} from './core'
import { jellyfinFetchJson } from './http'
import { sanitizeUrl } from './security'
import type {
  ApiOptions,
  AuthResult,
  ConnectionResult,
  Credentials,
  JellyfinServer,
} from './types'
import type { SystemInfo } from '@/types/jellyfin'
import { useApiStore } from '@/stores/api-store'
import { AppError, ErrorCodes, isAbortError } from '@/lib/unified-error'

// ─────────────────────────────────────────────────────────────────────────────
// Credential Resolution
// ─────────────────────────────────────────────────────────────────────────────

/** Gets current credentials from plugin context or store. */
export function getCredentials(): Credentials {
  const pluginCreds = getPluginCredentials()
  if (pluginCreds) return pluginCreds

  const { serverAddress, apiKey } = useApiStore.getState()
  return { serverAddress, accessToken: apiKey ?? '' }
}

export function getServerBaseUrl(): string {
  return sanitizeUrl(getCredentials().serverAddress) ?? ''
}

// ─────────────────────────────────────────────────────────────────────────────
// Auth Result Storage
// ─────────────────────────────────────────────────────────────────────────────

/** Stores successful authentication result in the API store. */
export function storeAuthResult(
  serverAddress: string,
  result: AuthResult,
  authMethod: 'apiKey' | 'userPass',
): void {
  if (!result.success || !result.accessToken) return

  const store = useApiStore.getState()

  store.setServerAddress(serverAddress)
  store.setApiKey(result.accessToken)
  store.setAuthMethod(authMethod)

  if (result.serverVersion) {
    store.setServerVersion(result.serverVersion)
  }

  // An api key login has no user, so a previous login's user must not linger.
  store.setUserInfo(result.userId, result.username)

  store.setConnectionStatus(true, true)
}

// ─────────────────────────────────────────────────────────────────────────────
// Connection Testing
// ─────────────────────────────────────────────────────────────────────────────

const DEFAULT_RESULT: ConnectionResult = {
  valid: false,
  authenticated: false,
  serverVersion: '',
}

export async function fetchServerVersion(
  server: JellyfinServer,
  options?: ApiOptions,
): Promise<string | undefined> {
  const data = await jellyfinFetchJson<SystemInfo>({
    ...server,
    endpoint: 'System/Info',
    method: 'GET',
    ...getRequestConfig(options),
  })
  return data.Version ?? undefined
}

/** Tests connection with explicit credentials. */
export async function testConnectionWithCredentials(
  credentials: Credentials,
  options?: ApiOptions,
): Promise<ConnectionResult> {
  if (isAborted(options?.signal)) return DEFAULT_RESULT
  if (!credentials.serverAddress.trim() || !credentials.accessToken.trim()) {
    return DEFAULT_RESULT
  }

  try {
    const version = await withApi(
      (server) => fetchServerVersion(server, options),
      options,
      credentials,
    )

    return { valid: true, authenticated: true, serverVersion: version ?? '' }
  } catch (error) {
    if (isAbortError(error) || isAborted(options?.signal)) {
      return DEFAULT_RESULT
    }

    const { code } = AppError.from(error)
    if (code === ErrorCodes.UNAUTHORIZED || code === ErrorCodes.FORBIDDEN) {
      return { valid: true, authenticated: false, serverVersion: '' }
    }

    return DEFAULT_RESULT
  }
}
