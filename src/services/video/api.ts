import type { BaseItemDto, ImageType } from '@/types/jellyfin'
import type {
  AudioStreamInfo,
  MediaSourceInfo,
} from '@/services/video/compatibility'
import { JELLYFIN_CONFIG } from '@/lib/constants'
import { buildApiUrl, getCredentials, getDeviceId } from '@/services/jellyfin'
import {
  checkCompatibility,
  isAudioTrackDecodable,
  isCodecSupported,
} from '@/services/video/compatibility'
import { supportsNativeAudioTrackSwitching } from '@/services/video/capabilities'
import { getContainerDefaultAudioTrack } from '@/services/video/tracks'
import { createPlaySessionId } from '@/services/video/session'

interface VideoStreamOptions {
  itemId: string
  container?: string
  audioCodec?: string
  maxStreamingBitrate?: number
  startTimeTicks?: number
  mediaSourceId?: string
  playSessionId?: string
  video?: MediaSourceInfo['video']
}

interface DirectPlayOptions {
  itemId: string
  mediaSourceId?: string
  startTimeTicks?: number
  container?: string
}

export type PlaybackStrategy = 'direct' | 'hls'
interface PlaybackConfig {
  strategy: PlaybackStrategy
  url: string
  startTime?: number
}

interface ImageUrlOptions {
  itemId: string
  imageType?: ImageType
  maxWidth?: number
  maxHeight?: number
  quality?: number
  tag?: string
  fillWidth?: number
  fillHeight?: number
}

function buildUrl(endpoint: string, query: URLSearchParams): string {
  const creds = getCredentials()
  return buildApiUrl({
    serverAddress: creds.serverAddress,
    accessToken: creds.accessToken,
    endpoint,
    query,
  })
}

function getFallbackMediaSourceId(itemId: string): string {
  return itemId.replace(/-/g, '')
}

export function getPlaybackMediaSourceId(
  item: BaseItemDto,
): string | undefined {
  return (
    item.MediaSources?.[0]?.Id ??
    (item.Id ? getFallbackMediaSourceId(item.Id) : undefined)
  )
}

export function getDirectPlayUrl(options: DirectPlayOptions): string {
  const { itemId, mediaSourceId, startTimeTicks, container } = options

  const query = new URLSearchParams({
    DeviceId: getDeviceId(),
    Static: 'true',
  })

  if (mediaSourceId) {
    query.set('MediaSourceId', mediaSourceId)
  } else {
    query.set('MediaSourceId', getFallbackMediaSourceId(itemId))
  }

  if (startTimeTicks !== undefined && startTimeTicks > 0) {
    query.set('StartTimeTicks', String(startTimeTicks))
  }

  if (container) {
    query.set('Container', container)
  }

  return buildUrl(`Videos/${itemId}/stream`, query)
}

/**
 * Jellyfin copies a video whose codec is listed without converting it, so this
 * lists only what the browser can decode. H.264 is always listed, so the list is
 * never empty.
 */
async function getTranscodeVideoCodecs(
  source: MediaSourceInfo['video'],
): Promise<string> {
  const codecs = ['av1', 'hevc', 'h264', 'vp9']
  const listed = await Promise.all(
    codecs.map(
      (codec) =>
        codec === 'h264' ||
        isCodecSupported(codec, 'video', {
          // A copy keeps the source's own profile, which must be decodable.
          video: codec === source?.codec ? source : undefined,
        }),
    ),
  )
  return codecs.filter((_, position) => listed[position]).join(',')
}

export async function getVideoStreamUrl(
  options: VideoStreamOptions,
  audioStreamIndex?: number,
): Promise<string> {
  const {
    itemId,
    container = 'mp4',
    audioCodec = 'aac',
    maxStreamingBitrate = 140000000,
    startTimeTicks = 0,
    mediaSourceId,
    playSessionId = createPlaySessionId(),
    video,
  } = options

  const query = new URLSearchParams({
    DeviceId: getDeviceId(),
    MediaSourceId: mediaSourceId ?? getFallbackMediaSourceId(itemId),
    PlaySessionId: playSessionId,
    VideoCodec: await getTranscodeVideoCodecs(video),
    AudioCodec: audioCodec,
    VideoBitrate: String(maxStreamingBitrate),
    AudioBitrate: '384000',
    AudioSampleRate: '48000',
    MaxStreamingBitrate: String(maxStreamingBitrate),
    StartTimeTicks: String(startTimeTicks),
    TranscodingProtocol: 'hls',
    SegmentContainer: container,
    MinSegments: '1',
    BreakOnNonKeyFrames: 'True',
    RequireAvc: 'false',
    EnableAudioVbrEncoding: 'true',
    TranscodingMaxAudioChannels: '6',
    'h264-profile': 'high',
    'h264-level': '51',
    'hevc-profile': 'main,main10',
    'hevc-level': '186',
    'av1-profile': 'main',
  })

  if (audioStreamIndex !== undefined) {
    query.set('AudioStreamIndex', String(audioStreamIndex))
  }

  return buildUrl(`Videos/${itemId}/master.m3u8`, query)
}

/**
 * The URL of subtitle stream `streamIndex` of a media source, converted to
 * `format` ('vtt', 'ass' or 'ssa'); '' while signed out.
 */
export function getSubtitleUrl(
  itemId: string,
  mediaSourceId: string,
  streamIndex: number,
  format: string,
): string {
  const { serverAddress, accessToken } = getCredentials()
  if (!serverAddress || !accessToken) return ''

  return buildUrl(
    `Videos/${itemId}/${mediaSourceId}/Subtitles/${streamIndex}/0/Stream.${format}`,
    new URLSearchParams({ DeviceId: getDeviceId() }),
  )
}

function getImageUrl(options: ImageUrlOptions): string {
  const {
    itemId,
    imageType = 'Primary',
    maxWidth,
    maxHeight,
    quality = 90,
    tag,
    fillWidth,
    fillHeight,
  } = options

  const query = new URLSearchParams({ quality: String(quality) })
  if (maxWidth != null) query.set('maxWidth', String(maxWidth))
  if (maxHeight != null) query.set('maxHeight', String(maxHeight))
  if (fillWidth != null) query.set('fillWidth', String(fillWidth))
  if (fillHeight != null) query.set('fillHeight', String(fillHeight))
  if (tag) query.set('tag', tag)

  return buildUrl(`Items/${itemId}/Images/${imageType}`, query)
}

type ImageCandidate = { itemId: string; imageType: ImageType; tag?: string }

const IMAGE_URL_CACHE_MAX_SIZE = 2000
const imageUrlCache = new Map<string, string | null>()

function setImageUrlCache(cacheKey: string, value: string | null): void {
  if (imageUrlCache.has(cacheKey)) {
    imageUrlCache.delete(cacheKey)
  } else if (imageUrlCache.size >= IMAGE_URL_CACHE_MAX_SIZE) {
    const firstKey = imageUrlCache.keys().next().value!
    imageUrlCache.delete(firstKey)
  }

  imageUrlCache.set(cacheKey, value)
}

function getImageCacheKey(
  item: BaseItemDto,
  maxWidth?: number,
  maxHeight?: number,
): string {
  return [
    item.Id ?? '',
    maxWidth ?? '',
    maxHeight ?? '',
    item.ImageTags?.Primary ?? '',
    item.ImageTags?.Thumb ?? '',
    item.BackdropImageTags?.[0] ?? '',
    item.ParentThumbItemId ?? '',
    item.SeriesId ?? '',
    item.SeriesPrimaryImageTag ?? '',
  ].join('|')
}

export function getBestImageUrl(
  item: BaseItemDto,
  maxWidth?: number,
  maxHeight?: number,
): string | undefined {
  if (!item.Id) return undefined

  const cacheKey = getImageCacheKey(item, maxWidth, maxHeight)
  const cached = imageUrlCache.get(cacheKey)
  if (cached !== undefined) {
    return cached ?? undefined
  }

  const candidates: Array<ImageCandidate | null> = [
    item.ImageTags?.Primary
      ? { itemId: item.Id, imageType: 'Primary', tag: item.ImageTags.Primary }
      : null,
    item.BackdropImageTags?.[0]
      ? {
          itemId: item.Id,
          imageType: 'Backdrop',
          tag: item.BackdropImageTags[0],
        }
      : null,
    item.ImageTags?.Thumb
      ? { itemId: item.Id, imageType: 'Thumb', tag: item.ImageTags.Thumb }
      : null,
    item.ParentThumbItemId
      ? { itemId: item.ParentThumbItemId, imageType: 'Thumb' }
      : null,
    item.SeriesId && item.SeriesPrimaryImageTag
      ? {
          itemId: item.SeriesId,
          imageType: 'Primary',
          tag: item.SeriesPrimaryImageTag,
        }
      : null,
  ]

  for (const c of candidates) {
    if (c) {
      const url = getImageUrl({
        itemId: c.itemId,
        imageType: c.imageType,
        maxWidth,
        maxHeight,
        tag: c.tag,
      })
      if (url) {
        setImageUrlCache(cacheKey, url)
        return url
      }
    }
  }

  setImageUrlCache(cacheKey, null)
  return undefined
}

export function getImageBlurhash(item: BaseItemDto): string | undefined {
  const hashes = item.ImageBlurHashes?.Primary
  if (!hashes) return undefined
  return Object.values(hashes)[0] ?? undefined
}

export function extractMediaSourceInfo(
  item: BaseItemDto,
): MediaSourceInfo | null {
  const mediaSources = item.MediaSources
  if (!mediaSources?.length) {
    return null
  }

  const source = mediaSources[0]
  const mediaStreams = source.MediaStreams ?? []

  const videoStream = mediaStreams.find((s) => s.Type === 'Video')
  const audioStreams = mediaStreams.filter((s) => s.Type === 'Audio')

  const container = source.Container ?? ''
  const videoCodec = videoStream?.Codec ?? ''

  if (!container || !videoCodec) {
    return null
  }

  const audioStreamInfos: Array<AudioStreamInfo> = audioStreams.map(
    (stream, position) => ({
      index: stream.Index ?? position,
      codec: stream.Codec ?? '',
      channels: stream.Channels ?? undefined,
      isDefault: stream.IsDefault ?? false,
    }),
  )
  // The codec that gates direct play is the container-default track's (the
  // stream the browser starts on), resolved through the shared helper so this
  // flat field cannot drift from the audioStreams-based decisions.
  const audioCodec =
    getContainerDefaultAudioTrack(audioStreamInfos)?.codec ?? ''

  return {
    container,
    videoCodec,
    audioCodec,
    bitrate: source.Bitrate ?? undefined,
    video: {
      codec: videoCodec,
      profile: videoStream?.Profile ?? undefined,
      level: videoStream?.Level ?? undefined,
      width: videoStream?.Width ?? undefined,
      height: videoStream?.Height ?? undefined,
      // Jellyfin often omits the per-stream bitrate. The source (mux) bitrate
      // is a conservative upper bound for the video stream, so probing with it
      // never approves a decoder the real file would overwhelm — unlike the
      // 10 Mbps default the probe would otherwise assume.
      bitrate: videoStream?.BitRate ?? source.Bitrate ?? undefined,
      bitDepth: videoStream?.BitDepth ?? undefined,
      videoRange: videoStream?.VideoRange,
      frameRate:
        videoStream?.AverageFrameRate ??
        videoStream?.RealFrameRate ??
        undefined,
    },
    audioStreams: audioStreamInfos,
  }
}

/**
 * Whether the requested audio stream can be selected natively during direct
 * play: the browser must expose the HTML `audioTracks` API and be able to
 * decode that specific track (see {@link isAudioTrackDecodable}).
 */
async function canStartDirectPlayWithAudioTrack(
  mediaSourceInfo: MediaSourceInfo | null,
  audioStreamIndex: number | undefined,
): Promise<boolean> {
  if (audioStreamIndex === undefined) return false
  if (!supportsNativeAudioTrackSwitching()) return false

  const targetStream: AudioStreamInfo | undefined =
    mediaSourceInfo?.audioStreams?.find(
      (stream) => stream.index === audioStreamIndex,
    )
  if (!targetStream) return false

  return isAudioTrackDecodable(targetStream)
}

export async function getPlaybackConfig(
  item: BaseItemDto,
  startTimeTicks?: number,
  audioStreamIndex?: number,
  forceHls = false,
  hlsPlaySessionId?: string,
): Promise<PlaybackConfig> {
  const startTime = startTimeTicks
    ? startTimeTicks / JELLYFIN_CONFIG.TICKS_PER_SECOND
    : undefined

  if (!item.Id) {
    return {
      strategy: 'hls',
      url: '',
      startTime,
    }
  }

  const mediaSourceInfo = extractMediaSourceInfo(item)
  const mediaSourceId = getPlaybackMediaSourceId(item)

  if (!forceHls) {
    const needsNonDefaultAudio =
      audioStreamIndex !== undefined &&
      isNonDefaultAudioTrack(mediaSourceInfo, audioStreamIndex)

    // A non-default audio track only forces a transcode when the browser
    // cannot select that track natively on the direct-played file. Both
    // checks probe independent codec shapes, so they run concurrently rather
    // than paying two serial MediaCapabilities round trips on playback start.
    const [canDirectPlayRequestedAudio, compatibility] = await Promise.all([
      needsNonDefaultAudio
        ? canStartDirectPlayWithAudioTrack(mediaSourceInfo, audioStreamIndex)
        : true,
      checkCompatibility(mediaSourceInfo),
    ])

    if (canDirectPlayRequestedAudio && compatibility.canDirectPlay) {
      const url = getDirectPlayUrl({
        itemId: item.Id,
        mediaSourceId,
        startTimeTicks,
        container: mediaSourceInfo?.container,
      })

      return {
        strategy: 'direct',
        url,
        startTime,
      }
    }
  }

  const url = await getVideoStreamUrl(
    {
      itemId: item.Id,
      mediaSourceId,
      playSessionId: hlsPlaySessionId,
      startTimeTicks,
      video: mediaSourceInfo?.video,
    },
    audioStreamIndex,
  )

  return {
    strategy: 'hls',
    url,
    startTime,
  }
}

/**
 * Whether the requested audio stream differs from the track the container
 * plays by default. Resolved through the shared
 * {@link getContainerDefaultAudioTrack}, so the strategy decision and the
 * initial native track application cannot disagree on what "default" means.
 */
function isNonDefaultAudioTrack(
  mediaSourceInfo: MediaSourceInfo | null,
  audioStreamIndex: number,
): boolean {
  const defaultStream = getContainerDefaultAudioTrack(
    mediaSourceInfo?.audioStreams ?? [],
  )
  if (!defaultStream) {
    return false
  }

  return defaultStream.index !== audioStreamIndex
}
