/**
 * Jellyfin authentication service.
 * Single Responsibility: Authentication flows and credential validation.
 * @module services/jellyfin/auth
 */

import { fetchServerVersion } from './connection'
import { getRequestConfig, isAborted } from './core'
import { jellyfinFetchJson } from './http'
import { sanitizeUrl } from './security'
import type { ApiOptions, AuthCredentials, AuthResult } from './types'
import type { AuthenticationResult } from '@/types/jellyfin'
import { ConnectionAuthSchema } from '@/lib/forms/connection-form'
import { AppError, ErrorCodes, isAbortError } from '@/lib/unified-error'
import type { ErrorCode } from '@/lib/unified-error'
import { lookup } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// Error Messages (DRY: single source of truth)
// ─────────────────────────────────────────────────────────────────────────────

const AUTH_ERROR_MESSAGES = {
  [ErrorCodes.UNAUTHORIZED]: 'Invalid credentials',
  [ErrorCodes.FORBIDDEN]: 'Access denied',
  [ErrorCodes.NETWORK_ERROR]: 'Network connection failed',
  [ErrorCodes.TIMEOUT]: 'Connection timed out',
} satisfies Partial<Record<ErrorCode, string>>

function getCredentialValidationError(
  serverAddress: string,
  credentials: AuthCredentials,
): string | undefined {
  const validationAddress = serverAddress.trim()
  const result = ConnectionAuthSchema.safeParse({
    address: validationAddress,
    selectedServerAddress: validationAddress,
    authMethod: credentials.method,
    apiKey: credentials.method === 'apiKey' ? credentials.apiKey : '',
    username: credentials.method === 'userPass' ? credentials.username : '',
    password: credentials.method === 'userPass' ? credentials.password : '',
  })

  return result.success
    ? undefined
    : (result.error.issues[0]?.message ?? 'Invalid credentials')
}

// ─────────────────────────────────────────────────────────────────────────────
// Authentication
// ─────────────────────────────────────────────────────────────────────────────

export async function authenticate(
  serverAddress: string,
  credentials: AuthCredentials,
  options?: ApiOptions,
): Promise<AuthResult> {
  if (isAborted(options?.signal)) {
    return { success: false, error: 'Authentication cancelled' }
  }

  const validationError = getCredentialValidationError(
    serverAddress,
    credentials,
  )
  if (validationError) return { success: false, error: validationError }

  if (!serverAddress.trim()) {
    return { success: false, error: 'Server address is required' }
  }
  const baseUrl = sanitizeUrl(serverAddress)
  if (!baseUrl) return { success: false, error: 'Invalid server address' }

  try {
    return credentials.method === 'apiKey'
      ? await authWithApiKey(baseUrl, credentials.apiKey.trim(), options)
      : await authWithUserPass(
          baseUrl,
          credentials.username.trim(),
          credentials.password,
          options,
        )
  } catch (error) {
    return handleAuthError(error, options)
  }
}

async function authWithApiKey(
  baseUrl: string,
  apiKey: string,
  options?: ApiOptions,
): Promise<AuthResult> {
  const server = { baseUrl, accessToken: apiKey }
  return {
    success: true,
    accessToken: apiKey,
    serverVersion: await fetchServerVersion(server, options),
  }
}

async function authWithUserPass(
  baseUrl: string,
  username: string,
  password: string,
  options?: ApiOptions,
): Promise<AuthResult> {
  const data = await jellyfinFetchJson<AuthenticationResult>({
    baseUrl,
    accessToken: '',
    endpoint: 'Users/AuthenticateByName',
    method: 'POST',
    body: { Username: username, Pw: password },
    ...getRequestConfig(options),
  })

  const accessToken = data.AccessToken
  if (!accessToken) return { success: false, error: 'No access token received' }

  return {
    success: true,
    accessToken,
    userId: data.User?.Id ?? undefined,
    username: data.User?.Name ?? undefined,
    serverVersion: await fetchServerVersion(
      { baseUrl, accessToken },
      options,
    ).catch(() => undefined),
  }
}

function handleAuthError(cause: unknown, options?: ApiOptions): AuthResult {
  if (isAbortError(cause) || isAborted(options?.signal)) {
    return { success: false, error: 'Authentication cancelled' }
  }

  const appError = AppError.from(cause, 'Authentication failed')
  return {
    success: false,
    error: lookup(AUTH_ERROR_MESSAGES, appError.code) ?? appError.message,
  }
}
