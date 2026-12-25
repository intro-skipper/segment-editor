/**
 * Track types and constants for audio and subtitle track management.
 * Provides interfaces for track metadata and display formatting.
 *
 * @module services/video/tracks
 */

import { isFirefox } from '@/services/video/capabilities'
import { getLanguageName, languagesMatch } from '@/lib/language-utils'
import { lookup } from '@/lib/utils'
import type { BaseItemDto } from '@/types/jellyfin'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Audio track metadata extracted from Jellyfin MediaStream.
 * Contains all information needed to display and select audio tracks.
 */
export interface AudioTrackInfo {
  /**
   * Original Jellyfin MediaStream index.
   * This is the index within the MediaSource that includes all stream types (video, audio, subtitle).
   * Use this for Jellyfin API calls like audioStreamIndex parameter.
   */
  index: number
  /** ISO 639 language code (e.g., "eng", "deu") or null if unknown */
  language: string | null
  /** Human-readable display title for the track */
  displayTitle: string
  /** Audio codec (e.g., "aac", "ac3", "dts") */
  codec: string
  /** Number of audio channels (1=mono, 2=stereo, 6=5.1, 8=7.1) */
  channels: number
  /** Whether this is the default audio track */
  isDefault: boolean
  /** Whether the track is a separate file, which the direct-played file lacks */
  isExternal: boolean
}

/**
 * Subtitle track metadata extracted from Jellyfin MediaStream.
 * Contains all information needed to display and select subtitle tracks.
 *
 * Index mapping:
 * - `index`: Original Jellyfin MediaStream index (includes all stream types: video, audio, subtitle)
 * - `relativeIndex`: 0-based position within subtitle tracks only (for HTML5 textTracks)
 */
export interface SubtitleTrackInfo {
  /**
   * Original Jellyfin MediaStream index.
   * This is the index within the MediaSource that includes all stream types (video, audio, subtitle).
   * Use this for Jellyfin API calls.
   */
  index: number
  /**
   * 0-based position within subtitle tracks only.
   * Use this for HTML5 textTracks access (the <track> captions in stream order).
   */
  relativeIndex: number
  /** ISO 639 language code (e.g., "eng", "deu") or null if unknown */
  language: string | null
  /** Human-readable display title for the track */
  displayTitle: string
  /** Subtitle format (e.g., "SRT", "ASS", "PGS") */
  format: string
  /** Whether the subtitle is an external file (not embedded) */
  isExternal: boolean
  /** Whether this is the default subtitle track */
  isDefault: boolean
}

/**
 * Current state of audio and subtitle tracks for a media item.
 * Used by the playback engine's track selection and the track menu.
 */
export interface TrackState {
  /** All available audio tracks */
  audioTracks: Array<AudioTrackInfo>
  /** All available subtitle tracks */
  subtitleTracks: Array<SubtitleTrackInfo>
  /** Index of the currently active audio track, or undefined without audio tracks */
  activeAudioIndex: number | undefined
  /** Index of the currently active subtitle track, or null if subtitles are off */
  activeSubtitleIndex: number | null
}

// ============================================================================
// Constants
// ============================================================================

/**
 * Mapping of subtitle codec names to human-readable format names.
 * Used for displaying subtitle format in the track selector UI.
 */
const SUBTITLE_FORMATS = {
  srt: 'SRT',
  subrip: 'SRT',
  ass: 'ASS',
  ssa: 'SSA',
  pgs: 'PGS',
  pgssub: 'PGS',
  hdmv_pgs_subtitle: 'PGS',
  vobsub: 'VobSub',
  dvdsub: 'DVD',
  dvd_subtitle: 'DVD',
  webvtt: 'WebVTT',
  vtt: 'WebVTT',
  mov_text: 'MOV',
  text: 'Text',
} as const

/**
 * Mapping of channel counts to human-readable labels.
 * Used for displaying audio channel configuration in the track selector UI.
 */
const CHANNEL_LABELS = {
  1: 'Mono',
  2: 'Stereo',
  6: '5.1',
  8: '7.1',
} as const

/**
 * MediaStream type identifiers from Jellyfin API.
 */
const AUDIO_STREAM_TYPE = 'Audio' as const
const SUBTITLE_STREAM_TYPE = 'Subtitle' as const

// ============================================================================
// Track Extraction Types
// ============================================================================

/**
 * Result of extracting tracks from a media item.
 */
interface TrackExtractionResult {
  /** All audio tracks found in the media source */
  audioTracks: Array<AudioTrackInfo>
  /** All subtitle tracks found in the media source */
  subtitleTracks: Array<SubtitleTrackInfo>
}

type JellyfinMediaSource = NonNullable<
  NonNullable<BaseItemDto['MediaSources']>[number]
>
type JellyfinMediaStream = NonNullable<
  NonNullable<JellyfinMediaSource['MediaStreams']>[number]
>

// ============================================================================
// Track Extraction Functions
// ============================================================================

/**
 * Returns the audio track a browser starts a direct-played file on. That is
 * the first track in the file: only MP4 outside Firefox starts on the one
 * flagged default. Playing any other track takes a native switch or a
 * transcode. A browser passes over a first track it cannot decode, but
 * `checkCompatibility` rules out direct play then.
 *
 * @param container - Container of the file, as Jellyfin reports it
 * @param audioTracks - Audio streams in MediaStream order
 */
export function getDirectPlayStartTrack<
  T extends { isDefault?: boolean; isExternal?: boolean },
>(
  container: string | null | undefined,
  audioTracks: ReadonlyArray<T>,
): T | undefined {
  const fileTracks = audioTracks.filter((track) => !track.isExternal)
  const startsOnDefault = container?.toLowerCase() === 'mp4' && !isFirefox()
  return (
    (startsOnDefault && fileTracks.find((track) => track.isDefault)) ||
    fileTracks[0]
  )
}

/**
 * Resolves the audio track a playback session should start on: the first
 * track matching the preferred language, else the one flagged default, else
 * the first, else undefined when the item has no audio tracks.
 *
 * This is the single definition of "initial audio selection": the playback
 * engine resolves it once per load and uses it both for `getPlaybackConfig`
 * and as the active audio track.
 *
 * @returns The Jellyfin MediaStream index of the track, or undefined
 */
export function findPreferredAudioStreamIndex(
  audioTracks: ReadonlyArray<AudioTrackInfo>,
  preferredLanguage: string | null,
): number | undefined {
  if (preferredLanguage) {
    const preferredTrack = audioTracks.find((track) =>
      languagesMatch(track.language, preferredLanguage),
    )
    if (preferredTrack) return preferredTrack.index
  }

  return (audioTracks.find((track) => track.isDefault) ?? audioTracks.at(0))
    ?.index
}

/**
 * Extracts audio and subtitle track information from a Jellyfin media item.
 * Parses MediaStreams from the first MediaSource and returns structured track info.
 *
 * Every track keeps its original Jellyfin MediaStream `index`; subtitles also
 * get a `relativeIndex`, their 0-based position among the subtitles.
 *
 * @param item - The Jellyfin BaseItemDto containing MediaSources
 * @returns Object containing arrays of audio and subtitle tracks
 *
 * @example
 * ```ts
 * const { audioTracks, subtitleTracks } = extractTracks(item)
 * // For a media file with streams [Video(0), Audio(1), Audio(2), Subtitle(3)]:
 * // audioTracks[0].index = 1
 * // audioTracks[1].index = 2
 * // subtitleTracks[0].index = 3, subtitleTracks[0].relativeIndex = 0
 * ```
 */
const EMPTY_TRACK_RESULT: TrackExtractionResult = {
  audioTracks: [],
  subtitleTracks: [],
}

/** Cache keyed on the item object, so one item object always yields the same track objects. */
const trackExtractionCache = new WeakMap<
  Pick<BaseItemDto, 'MediaSources'>,
  TrackExtractionResult
>()

export function extractTracks(
  item: Pick<BaseItemDto, 'MediaSources'> | null | undefined,
): TrackExtractionResult {
  if (!item?.MediaSources?.length) {
    return EMPTY_TRACK_RESULT
  }

  const cached = trackExtractionCache.get(item)
  if (cached) {
    return cached
  }

  // Use the first media source (primary source)
  const mediaSource = item.MediaSources[0]
  const streams = mediaSource.MediaStreams ?? []

  const audioTracks: Array<AudioTrackInfo> = []
  const subtitleTracks: Array<SubtitleTrackInfo> = []

  let subtitleRelativeIndex = 0

  for (const stream of streams) {
    if (stream.Type === AUDIO_STREAM_TYPE) {
      audioTracks.push(extractAudioTrack(stream))
    } else if (stream.Type === SUBTITLE_STREAM_TYPE) {
      subtitleTracks.push(extractSubtitleTrack(stream, subtitleRelativeIndex))
      subtitleRelativeIndex++
    }
  }

  const result: TrackExtractionResult = { audioTracks, subtitleTracks }
  trackExtractionCache.set(item, result)
  return result
}

/**
 * Extracts audio track info from a MediaStream.
 *
 * @param stream - The MediaStream to extract from
 */
function extractAudioTrack(stream: JellyfinMediaStream): AudioTrackInfo {
  const language = stream.Language ?? null
  const codec = stream.Codec?.toUpperCase() ?? 'Unknown'
  const channels = stream.Channels ?? 2

  return {
    index: stream.Index ?? 0,
    language,
    displayTitle:
      stream.DisplayTitle ??
      formatAudioTrackLabel({ language, codec, channels }),
    codec,
    channels,
    isDefault: stream.IsDefault ?? false,
    isExternal: stream.IsExternal ?? false,
  }
}

/**
 * Extracts subtitle track info from a MediaStream.
 *
 * @param stream - The MediaStream to extract from
 * @param relativeIndex - The 0-based position within subtitle tracks
 */
function extractSubtitleTrack(
  stream: JellyfinMediaStream,
  relativeIndex: number,
): SubtitleTrackInfo {
  const language = stream.Language ?? null
  const codec = stream.Codec?.toLowerCase() ?? ''
  const format =
    lookup(SUBTITLE_FORMATS, codec) ?? (codec.toUpperCase() || 'Unknown')

  return {
    index: stream.Index ?? 0,
    relativeIndex,
    language,
    displayTitle:
      stream.DisplayTitle ?? formatSubtitleTrackLabel({ language, format }),
    format,
    isExternal: stream.IsExternal ?? false,
    isDefault: stream.IsDefault ?? false,
  }
}

// ============================================================================
// Track Label Formatting Functions
// ============================================================================

/**
 * Formats an audio track label for display in the track selector.
 * Includes language name (or "Unknown"), codec, and channel configuration.
 *
 * @param track - Object containing language, codec, and channels
 * @returns Formatted label string (e.g., "English - AAC 5.1")
 *
 * @example
 * ```ts
 * formatAudioTrackLabel({ language: 'eng', codec: 'AAC', channels: 6 })
 * // Returns: "English - AAC 5.1"
 *
 * formatAudioTrackLabel({ language: null, codec: 'AC3', channels: 2 })
 * // Returns: "Unknown - AC3 Stereo"
 * ```
 */
function formatAudioTrackLabel(track: {
  language: string | null
  codec: string
  channels: number
}): string {
  const languageName = getLanguageName(track.language)
  const channelLabel =
    lookup(CHANNEL_LABELS, track.channels) ?? `${track.channels}ch`

  return `${languageName} - ${track.codec} ${channelLabel}`
}

/**
 * Formats a subtitle track label for display in the track selector.
 * Includes language name (or "Unknown") and format (SRT, ASS, PGS, etc.).
 *
 * @param track - Object containing language and format
 * @returns Formatted label string (e.g., "English - SRT")
 *
 * @example
 * ```ts
 * formatSubtitleTrackLabel({ language: 'eng', format: 'SRT' })
 * // Returns: "English - SRT"
 *
 * formatSubtitleTrackLabel({ language: null, format: 'ASS' })
 * // Returns: "Unknown - ASS"
 * ```
 */
function formatSubtitleTrackLabel(track: {
  language: string | null
  format: string
}): string {
  const languageName = getLanguageName(track.language)

  return `${languageName} - ${track.format}`
}
