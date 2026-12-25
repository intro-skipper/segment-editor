import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  extractTracks,
  findPreferredAudioStreamIndex,
  getDirectPlayStartTrack,
} from '@/services/video/tracks'
import type { BaseItemDto } from '@/types/jellyfin'

/**
 * One media stream as Jellyfin actually sends it. The generated client type
 * declares Index, IsDefault and IsExternal as plain optionals, but the server
 * emits explicit nulls for them.
 */
interface WireMediaStream {
  Type?: string | null
  Index?: number | null
  Language?: string | null
  DisplayTitle?: string | null
  Codec?: string | null
  Channels?: number | null
  IsDefault?: boolean | null
  IsExternal?: boolean | null
}

/** The slice of an item carrying those streams. */
interface WireItem {
  MediaSources?: Array<{ MediaStreams?: Array<WireMediaStream> | null }> | null
}

describe('extractTracks null-tolerant Jellyfin input', () => {
  it('returns empty tracks for missing, null, or empty media sources', () => {
    expect(extractTracks(undefined)).toEqual({
      audioTracks: [],
      subtitleTracks: [],
    })
    expect(extractTracks(null)).toEqual({
      audioTracks: [],
      subtitleTracks: [],
    })
    expect(extractTracks({ MediaSources: null })).toEqual({
      audioTracks: [],
      subtitleTracks: [],
    })
    expect(extractTracks({ MediaSources: [] })).toEqual({
      audioTracks: [],
      subtitleTracks: [],
    })
  })

  it('returns empty tracks when the primary media source has null streams', () => {
    expect(extractTracks({ MediaSources: [{ MediaStreams: null }] })).toEqual({
      audioTracks: [],
      subtitleTracks: [],
    })
  })

  it('normalizes nullable stream fields', () => {
    const item: WireItem = {
      MediaSources: [
        {
          MediaStreams: [
            {
              Type: 'Audio',
              Index: null,
              Language: null,
              DisplayTitle: null,
              Codec: null,
              Channels: null,
              IsDefault: null,
              IsExternal: null,
            },
            {
              Type: 'Subtitle',
              Index: null,
              Language: null,
              DisplayTitle: null,
              Codec: null,
              IsExternal: null,
              IsDefault: null,
            },
          ],
        },
      ],
    }

    // SAFETY: the server sends explicit nulls for Index, IsDefault and
    // IsExternal, which the generated client type declares as plain optionals;
    // normalising those nulls is exactly what this test covers.
    const result = extractTracks(item as BaseItemDto)

    expect(result.audioTracks).toEqual([
      {
        index: 0,
        language: null,
        displayTitle: 'Unknown - Unknown Stereo',
        codec: 'Unknown',
        channels: 2,
        isDefault: false,
        isExternal: false,
      },
    ])
    expect(result.subtitleTracks).toEqual([
      {
        index: 0,
        relativeIndex: 0,
        language: null,
        displayTitle: 'Unknown - Unknown',
        format: 'Unknown',
        isExternal: false,
        isDefault: false,
      },
    ])
  })
})

describe('findPreferredAudioStreamIndex', () => {
  const makeTrack = (
    index: number,
    language: string | null,
    isDefault = false,
  ) => ({
    index,
    language,
    displayTitle: `Track ${index}`,
    codec: 'aac',
    channels: 2,
    isDefault,
    isExternal: false,
  })

  it('prefers a language match over the default flag', () => {
    const tracks = [makeTrack(1, 'eng', true), makeTrack(2, 'jpn')]
    expect(findPreferredAudioStreamIndex(tracks, 'jpn')).toBe(2)
  })

  it('falls back to the default-flagged track, then the first track', () => {
    expect(
      findPreferredAudioStreamIndex(
        [makeTrack(1, 'eng'), makeTrack(2, 'jpn', true)],
        'deu',
      ),
    ).toBe(2)
    expect(
      findPreferredAudioStreamIndex(
        [makeTrack(1, 'eng'), makeTrack(2, 'jpn')],
        null,
      ),
    ).toBe(1)
  })

  it('returns undefined when there are no audio tracks', () => {
    expect(findPreferredAudioStreamIndex([], 'eng')).toBeUndefined()
  })
})

describe('getDirectPlayStartTrack', () => {
  const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Firefox/162.0'
  const CHROME =
    'Mozilla/5.0 (X11; Linux x86_64) Chrome/159.0.0.0 Safari/537.36'
  const external = { index: 0, isDefault: false, isExternal: true }
  const first = { index: 1, isDefault: false, isExternal: false }
  const flagged = { index: 2, isDefault: true, isExternal: false }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // Measured with files whose tracks each hold a different tone.
  it.each([
    { container: 'mkv', userAgent: CHROME, expected: first },
    { container: 'webm', userAgent: CHROME, expected: first },
    { container: 'mp4', userAgent: CHROME, expected: flagged },
    { container: 'mkv', userAgent: FIREFOX, expected: first },
    { container: 'mp4', userAgent: FIREFOX, expected: first },
  ])(
    'is track $expected.index of an $container in $userAgent',
    ({ container, userAgent, expected }) => {
      vi.stubGlobal('navigator', { userAgent })

      expect(
        getDirectPlayStartTrack(container, [external, first, flagged]),
      ).toBe(expected)
    },
  )
})
