/**
 * Which Jellyfin server a request goes to, and as which client.
 * @module services/jellyfin/core
 */

import { sanitizeUrl } from './security'
import type {
  ApiOptions,
  Credentials,
  JellyfinApiClient,
  JellyfinServer,
} from './types'
import { generateUUID } from '@/lib/segment-utils'
import { AppError, ErrorCodes } from '@/lib/unified-error'
import { API_CONFIG } from '@/lib/constants'

const CLIENT_INFO = { name: 'Segment Editor', version: '1.0.0' } as const
const DEVICE_ID_KEY = 'segment-editor-device-id'
const PLUGIN_CONFIGURATION_PATH = '/configurationpage'

/** Base route name used for the standalone app URL (e.g. `/SegmentEditor`). */
const APP_BASE_ROUTE = 'SegmentEditor' as const

export const PLUGIN_ROUTER_BASE_PATH = PLUGIN_CONFIGURATION_PATH
export const PLUGIN_ROUTER_ENTRY =
  '/configurationpage?name=Segment%20Editor' as const

let credentialResolver: (() => Credentials | null) | null = null

/** Sets the credential resolver for automatic credential lookup. */
export function setCredentialResolver(
  resolver: () => Credentials | null,
): void {
  credentialResolver = resolver
}

export function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY)
  if (!id) {
    id = generateUUID()
    localStorage.setItem(DEVICE_ID_KEY, id)
  }
  return id
}

function getDeviceName(): string {
  return navigator.userAgent.split(' ')[0] || 'Browser'
}

function getPluginApiClient(): JellyfinApiClient | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    return window.parent.ApiClient ?? window.ApiClient
  } catch {
    return window.ApiClient
  }
}

// ── Compatibility shims for private ApiClient fields ──────────────────────────
// Older Jellyfin web clients expose `_serverAddress` and `_serverInfo` as
// private (underscore-prefixed) properties instead of public accessor methods.
// These helpers isolate that access so breakage is easy to track if the
// internal API changes. Prefer the public methods when available.

/** Read the server address, falling back to the private `_serverAddress` field. */
function readServerAddress(client: JellyfinApiClient): string {
  return client.serverAddress?.() ?? client._serverAddress ?? ''
}

/** Read the access token, falling back to `_serverInfo.AccessToken`. */
function readAccessToken(client: JellyfinApiClient): string {
  return client.accessToken?.() ?? client._serverInfo?.AccessToken ?? ''
}

export function getPluginCredentials(): Credentials | null {
  const client = getPluginApiClient()
  if (!client) return null

  const serverAddress = readServerAddress(client)
  const accessToken = readAccessToken(client)

  return serverAddress && accessToken ? { serverAddress, accessToken } : null
}

export const isPluginMode = (): boolean => getPluginApiClient() !== undefined

/**
 * User-agent patterns that identify Jellyfin desktop clients.
 * Known values (case-insensitive):
 *  - `JellyfinDesktop`      — Jellyfin Desktop (Electron-based)
 *  - `JellyfinMediaPlayer`  — Jellyfin Media Player (Qt/mpv-based)
 *
 * To add a new desktop client variant, append its UA substring to the
 * alternation (e.g. `JellyfinDesktop|JellyfinMediaPlayer|NewClient`).
 * The pattern is tested via {@link isJellyfinDesktopClient}.
 */
const DESKTOP_UA_PATTERNS = /JellyfinDesktop|JellyfinMediaPlayer/i

/** Returns true when running inside a Jellyfin desktop client (Desktop or Media Player). */
export function isJellyfinDesktopClient(): boolean {
  if (typeof navigator === 'undefined') return false
  return DESKTOP_UA_PATTERNS.test(navigator.userAgent)
}

/** Returns the server address from the plugin API client, or empty string if unavailable. */
function getPluginServerAddress(): string {
  const client = getPluginApiClient()
  if (!client) return ''
  return readServerAddress(client)
}

/**
 * Returns the standalone editor URL, using the plugin server address when
 * available and falling back to a root-relative path.
 */
export function getStandaloneEditorUrl(): string {
  const serverAddress = getPluginServerAddress()
  return serverAddress
    ? `${serverAddress.replace(/\/+$/, '')}/${APP_BASE_ROUTE}`
    : `/${APP_BASE_ROUTE}`
}

/** The names this client reports to the server, Jellyfin's own when it runs as a plugin. */
export function getClientIdentity() {
  const plugin = getPluginApiClient()
  return {
    clientInfo: {
      name: plugin?.appName?.() ?? CLIENT_INFO.name,
      version: plugin?.appVersion?.() ?? CLIENT_INFO.version,
    },
    deviceInfo: {
      name: plugin?.deviceName?.() ?? getDeviceName(),
      id: plugin?.deviceId?.() ?? getDeviceId(),
    },
  }
}

export const isAborted = (signal?: AbortSignal): boolean =>
  signal?.aborted === true

/** The abort signal and timeout one API call should run under. */
export interface RequestConfig {
  signal?: AbortSignal
  timeout: number
}

export function getRequestConfig(
  options?: ApiOptions,
  defaultTimeout: number = API_CONFIG.DEFAULT_TIMEOUT_MS,
): RequestConfig {
  return {
    signal: options?.signal,
    timeout: options?.timeout ?? defaultTimeout,
  }
}

/**
 * Runs `fn` against the server of `credentials` or of the resolved ones.
 * Rejects with an AppError: CANCELLED when aborted, API_UNAVAILABLE without a usable server.
 */
export async function withApi<T>(
  fn: (server: JellyfinServer) => Promise<T>,
  options?: ApiOptions,
  credentials?: Credentials,
): Promise<T> {
  if (isAborted(options?.signal)) {
    throw new AppError(
      'Request cancelled',
      ErrorCodes.CANCELLED,
      false,
      undefined,
      options?.signal?.reason,
    )
  }

  const creds = credentials ?? credentialResolver?.() ?? null
  const baseUrl = sanitizeUrl(creds?.serverAddress)
  if (!creds || !baseUrl) throw AppError.unavailable()

  try {
    return await fn({ baseUrl, accessToken: creds.accessToken })
  } catch (error) {
    throw AppError.from(error)
  }
}
