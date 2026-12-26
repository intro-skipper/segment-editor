/**
 * Jellyfin service - unified API access layer.
 *
 * Architecture:
 * - types.ts: Type definitions (no runtime code)
 * - security.ts: URL sanitization and validation
 * - core.ts: Which server a request goes to, and as which client
 * - http.ts: fetch for Jellyfin endpoints
 * - connection.ts: Connection testing and credential management
 *
 * Imported directly by the connection setup, which loads on demand:
 * - auth.ts: Authentication flows
 * - discovery.ts: Server discovery
 *
 * @module services/jellyfin
 */

import { setCredentialResolver } from './core'
import { getCredentials } from './connection'

// ─────────────────────────────────────────────────────────────────────────────
// Initialization (runs once on module load)
// ─────────────────────────────────────────────────────────────────────────────

// Register credential resolver with core module
setCredentialResolver(getCredentials)

// ─────────────────────────────────────────────────────────────────────────────
// Public API - Types
// ─────────────────────────────────────────────────────────────────────────────

export type { ApiOptions, AuthCredentials, AuthResult } from './types'

// ─────────────────────────────────────────────────────────────────────────────
// Public API - Core
// ─────────────────────────────────────────────────────────────────────────────

export {
  withApi,
  getRequestConfig,
  isPluginMode,
  getPluginCredentials,
  getDeviceId,
} from './core'

// ─────────────────────────────────────────────────────────────────────────────
// Public API - Connection
// ─────────────────────────────────────────────────────────────────────────────

export {
  testConnectionWithCredentials,
  storeAuthResult,
  getCredentials,
  getServerBaseUrl,
} from './connection'

// ─────────────────────────────────────────────────────────────────────────────
// Public API - Security
// ─────────────────────────────────────────────────────────────────────────────

export { buildApiUrl } from './security'
