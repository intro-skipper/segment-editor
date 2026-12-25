import { buildApiUrl, getCredentials, withApi } from '@/services/jellyfin'
import { jellyfinFetchEmpty } from '@/services/jellyfin/http'
import type {
  PlaybackProgressInfo,
  PlaybackStartInfo,
  PlaybackStopInfo,
} from '@/types/jellyfin'

/** Reports how one play session stands; Jellyfin shows it to other clients. */
const report = (
  endpoint: string,
  body: PlaybackStartInfo | PlaybackProgressInfo | PlaybackStopInfo,
): Promise<void> =>
  withApi((server) =>
    jellyfinFetchEmpty({ ...server, endpoint, method: 'POST', body }),
  )

export type PlaybackStatusPlayMethod = 'DirectPlay' | 'Transcode'

export interface PlaybackStatusOptions {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  playMethod: PlaybackStatusPlayMethod
  positionTicks: number
  isPaused: boolean
}

export interface StopPlaybackStatusOptions {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  positionTicks: number
  failed?: boolean
}

export async function startPlaybackStatus({
  itemId,
  mediaSourceId,
  playSessionId,
  playMethod,
  positionTicks,
  isPaused,
}: PlaybackStatusOptions): Promise<void> {
  await report('Sessions/Playing', {
    ItemId: itemId,
    MediaSourceId: mediaSourceId,
    PlaySessionId: playSessionId,
    PlayMethod: playMethod,
    PositionTicks: positionTicks,
    IsPaused: isPaused,
    CanSeek: true,
  })
}

export async function reportPlaybackProgress({
  itemId,
  mediaSourceId,
  playSessionId,
  playMethod,
  positionTicks,
  isPaused,
}: PlaybackStatusOptions): Promise<void> {
  await report('Sessions/Playing/Progress', {
    ItemId: itemId,
    MediaSourceId: mediaSourceId,
    PlaySessionId: playSessionId,
    PlayMethod: playMethod,
    PositionTicks: positionTicks,
    IsPaused: isPaused,
    CanSeek: true,
  })
}

export async function stopPlaybackStatus({
  itemId,
  mediaSourceId,
  playSessionId,
  positionTicks,
  failed,
}: StopPlaybackStatusOptions): Promise<void> {
  await report('Sessions/Playing/Stopped', {
    ItemId: itemId,
    MediaSourceId: mediaSourceId,
    PlaySessionId: playSessionId,
    PositionTicks: positionTicks,
    Failed: failed,
  })
}

export function stopPlaybackStatusKeepalive({
  itemId,
  mediaSourceId,
  playSessionId,
  positionTicks,
  failed,
}: StopPlaybackStatusOptions): void {
  const { serverAddress, accessToken } = getCredentials()
  const url = buildApiUrl({
    serverAddress,
    accessToken,
    endpoint: 'Sessions/Playing/Stopped',
  })

  if (!url) return

  const body = JSON.stringify({
    ItemId: itemId,
    MediaSourceId: mediaSourceId,
    PlaySessionId: playSessionId,
    PositionTicks: positionTicks,
    Failed: failed,
  })

  try {
    void fetch(url, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
      },
      body,
    })
  } catch (error) {
    console.debug('Failed to queue Jellyfin playback status stop', error)
  }
}
