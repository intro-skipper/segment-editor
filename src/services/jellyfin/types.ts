/**
 * Jellyfin service type definitions.
 * Single Responsibility: Type definitions only - no runtime code.
 * @module services/jellyfin/types
 */

export interface Credentials {
  serverAddress: string
  accessToken: string
}

export interface ApiOptions {
  signal?: AbortSignal
  timeout?: number
}

/** The server one request goes to; an empty token sends it signed out. */
export interface JellyfinServer {
  baseUrl: string
  accessToken: string
}

interface ApiKeyCredentials {
  method: 'apiKey'
  apiKey: string
}

interface UserPassCredentials {
  method: 'userPass'
  username: string
  password: string
}

export type AuthCredentials = ApiKeyCredentials | UserPassCredentials

export interface AuthResult {
  success: boolean
  accessToken?: string
  userId?: string
  username?: string
  serverVersion?: string
  error?: string
}

export interface ConnectionResult {
  valid: boolean
  authenticated: boolean
  serverVersion: string
}

export interface JellyfinApiClient {
  serverAddress?: () => string
  accessToken?: () => string
  appName?: () => string
  appVersion?: () => string
  deviceName?: () => string
  deviceId?: () => string
  _serverAddress?: string
  _serverInfo?: { AccessToken?: string }
}

declare global {
  interface Window {
    ApiClient?: JellyfinApiClient
  }
}
