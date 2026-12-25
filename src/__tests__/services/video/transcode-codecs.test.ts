// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BaseItemDto } from '@/types/jellyfin'
import {
  createPlayback,
  latestHls,
  settle,
} from '@/__tests__/helpers/playback-fakes'
import { getPlaybackConfig } from '@/services/video/api'
import { clearCache } from '@/services/video/compatibility'
import { useApiStore } from '@/stores/api-store'

const HEVC_MAIN = 'hvc1.1'
const HEVC_MAIN_10 = 'hvc1.2'

/** A browser that decodes AAC and the video codec strings starting with one of `video`. */
function stubDecoders(video: Array<string>) {
  const codecs = ['mp4a', ...video]
  vi.stubGlobal('navigator', {
    userAgent: '',
    mediaCapabilities: {
      decodingInfo: async (config: MediaDecodingConfiguration) => {
        const type = (config.video ?? config.audio)?.contentType ?? ''
        return { supported: codecs.some((c) => type.includes(`"${c}`)) }
      },
    },
  })
}

function hevcItem(profile: string, container = 'mp4'): BaseItemDto {
  return {
    Id: 'item-1',
    Type: 'Movie',
    MediaSources: [
      {
        Id: 'source-1',
        Container: container,
        MediaStreams: [
          { Type: 'Video', Index: 0, Codec: 'hevc', Profile: profile },
          { Type: 'Audio', Index: 1, Codec: 'aac', IsDefault: true },
          { Type: 'Audio', Index: 2, Codec: 'aac' },
        ],
      },
    ],
  }
}

const videoCodecs = (url: string | undefined) =>
  new URL(url ?? '').searchParams.get('VideoCodec')

beforeEach(() => {
  clearCache()
  useApiStore.setState({
    serverAddress: 'https://jellyfin.example',
    apiKey: 'token',
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// Jellyfin copies a video whose codec is listed, without converting it.
describe('video codecs a transcode may send', () => {
  it.each([
    {
      name: 'only H.264 when the browser reports no decoder at all',
      decoders: [],
      item: hevcItem('Main'),
      expected: 'h264',
    },
    {
      name: 'no HEVC for a 10-bit file when the browser decodes 8-bit HEVC only',
      decoders: ['avc1', HEVC_MAIN],
      item: hevcItem('Main 10'),
      expected: 'h264',
    },
    {
      name: 'HEVC when only the container keeps the file from direct play',
      decoders: ['avc1', HEVC_MAIN, HEVC_MAIN_10],
      item: hevcItem('Main 10', 'avi'),
      expected: 'hevc,h264',
    },
  ])('lists $name', async ({ decoders, item, expected }) => {
    stubDecoders(decoders)

    const { strategy, url } = await getPlaybackConfig(item)

    expect(strategy).toBe('hls')
    expect(videoCodecs(url)).toBe(expected)
  })

  it('lists the same codecs after an audio track switch', async () => {
    stubDecoders(['avc1', HEVC_MAIN])
    const { engine } = createPlayback({ strategy: 'hls' })
    engine.load(hevcItem('Main 10'))
    await settle()

    await engine.tracks.selectAudio(2)
    await settle()

    expect(videoCodecs(latestHls().loadedUrls.at(-1))).toBe('h264')
  })
})
