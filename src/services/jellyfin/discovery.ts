/**
 * Jellyfin server discovery service.
 * Single Responsibility: Server discovery and scoring.
 * @module services/jellyfin/discovery
 */

import { getClientIdentity, isAborted } from './core'
import { normalizeServerAddress } from './security'
import { RecommendedServerInfoScore } from '@/types/jellyfin'
import type { ApiOptions } from './types'
import type { RecommendedServerInfo } from '@/types/jellyfin'
import { AppError, isAbortError } from '@/lib/unified-error'

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

interface DiscoveryResult {
  servers: Array<RecommendedServerInfo>
  error?: string
}

interface ScoreDisplay {
  label: string
  variant: 'success' | 'warning' | 'error'
}

// ─────────────────────────────────────────────────────────────────────────────
// Discovery
// ─────────────────────────────────────────────────────────────────────────────

export async function discoverServers(
  address: string,
  options?: ApiOptions & { minimumScore?: RecommendedServerInfoScore },
): Promise<DiscoveryResult> {
  // Normalize the address to extract only scheme, host and port
  // This allows users to paste full URLs like "https://jellyfin.example.com/web/#/home"
  const normalized = normalizeServerAddress(address)
  const trimmed = normalized.trim()

  if (!trimmed) return { servers: [], error: 'Server address is required' }
  if (isAborted(options?.signal))
    return { servers: [], error: 'Discovery cancelled' }

  try {
    // Only the setup needs the SDK, so it stays out of the entry script.
    const { Jellyfin } = await import('@jellyfin/sdk')
    const servers = await new Jellyfin(
      getClientIdentity(),
    ).discovery.getRecommendedServerCandidates(
      trimmed,
      options?.minimumScore ?? RecommendedServerInfoScore.BAD,
    )

    return isAborted(options?.signal)
      ? { servers: [], error: 'Discovery cancelled' }
      : { servers: sortServersByScore(servers) }
  } catch (error) {
    if (isAbortError(error) || isAborted(options?.signal)) {
      return { servers: [], error: 'Discovery cancelled' }
    }
    return { servers: [], error: AppError.from(error).message }
  }
}

export function sortServersByScore(
  servers: Array<RecommendedServerInfo>,
): Array<RecommendedServerInfo> {
  return servers.toSorted((a, b) => {
    const scoreDiff = b.score - a.score
    if (scoreDiff !== 0) return scoreDiff

    const aHttps = a.address.toLowerCase().startsWith('https://')
    const bHttps = b.address.toLowerCase().startsWith('https://')
    return aHttps !== bHttps ? (aHttps ? -1 : 1) : 0
  })
}

export function findBestServer(
  servers: Array<RecommendedServerInfo>,
): RecommendedServerInfo | null {
  return servers.length === 0 ? null : sortServersByScore(servers)[0]
}

// ─────────────────────────────────────────────────────────────────────────────
// Display Helpers
// ─────────────────────────────────────────────────────────────────────────────

const SCORE_DISPLAY = {
  [RecommendedServerInfoScore.GREAT]: {
    label: 'Excellent',
    variant: 'success',
  },
  [RecommendedServerInfoScore.GOOD]: { label: 'Good', variant: 'success' },
  [RecommendedServerInfoScore.OK]: { label: 'Fair', variant: 'warning' },
  [RecommendedServerInfoScore.BAD]: { label: 'Poor', variant: 'error' },
} satisfies Record<RecommendedServerInfoScore, ScoreDisplay>

export const getScoreDisplay = (
  score: RecommendedServerInfoScore,
): ScoreDisplay => SCORE_DISPLAY[score]
