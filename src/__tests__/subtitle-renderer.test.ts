// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BaseItemDto } from '@/types/jellyfin'
import type { SubtitleTrackInfo } from '@/services/video/tracks'
import { createJassubRenderer } from '@/services/video/subtitle'
import { useApiStore } from '@/stores/api-store'

interface JassubOptions {
  subUrl: string
  fonts: Array<string>
  timeOffset: number
}

const { constructed, drawn } = vi.hoisted(() => ({
  constructed: vi.fn<(options: JassubOptions) => void>(),
  /** The subtitle time of every draw the app asked for. */
  drawn: vi.fn<(seconds: number) => void>(),
}))

vi.mock('jassub', () => ({
  default: class {
    ready = Promise.resolve()
    timeOffset: number
    constructor(options: JassubOptions) {
      constructed(options)
      this.timeOffset = options.timeOffset
    }
    manualRender({ mediaTime }: { mediaTime: number }) {
      drawn(mediaTime + this.timeOffset)
      return Promise.resolve()
    }
  },
}))

const ITEM: BaseItemDto = { Id: 'item-1' }

function subtitleTrack(format: string): SubtitleTrackInfo {
  return {
    index: 3,
    relativeIndex: 0,
    language: 'eng',
    displayTitle: 'Signs',
    format,
    isExternal: false,
    isDefault: false,
  }
}

function videoAt(
  currentTime: number,
  { paused = true, videoWidth = 1280 } = {},
): HTMLVideoElement {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    currentTime: { value: currentTime },
    paused: { value: paused },
    videoWidth: { value: videoWidth },
  })
  return video
}

/** The pathname of the subtitle URL JASSUB was built with. */
async function subtitlePath(format: string): Promise<string> {
  await createJassubRenderer({
    video: document.createElement('video'),
    track: subtitleTrack(format),
    item: ITEM,
    mediaSourceId: 'extended',
  })
  const options = constructed.mock.lastCall?.[0]
  return new URL(options?.subUrl ?? '').pathname
}

describe('createJassubRenderer', () => {
  beforeEach(() => {
    constructed.mockClear()
    drawn.mockClear()
    useApiStore.setState({
      serverAddress: 'https://jellyfin.example',
      apiKey: 'api-key',
    })
  })

  it("loads an ASS stream as ASS from the load's media source", async () => {
    expect(await subtitlePath('ASS')).toBe(
      '/Videos/item-1/extended/Subtitles/3/0/Stream.ass',
    )
  })

  it('loads an SSA stream as SSA', async () => {
    expect(await subtitlePath('SSA')).toBe(
      '/Videos/item-1/extended/Subtitles/3/0/Stream.ssa',
    )
  })

  it('draws the frame a paused video shows, at the start and after an offset change', async () => {
    const renderer = await createJassubRenderer({
      video: videoAt(5),
      track: subtitleTrack('ass'),
      item: ITEM,
      mediaSourceId: 'extended',
    })
    expect(drawn.mock.calls).toEqual([[5]])

    renderer.setTimeOffset(0, 1.5)
    expect(drawn).toHaveBeenCalledTimes(2)
    expect(drawn).not.toHaveBeenLastCalledWith(5)
  })

  it.each([
    ['a playing video', { paused: false }],
    ['a reloading video, which has no size yet', { videoWidth: 0 }],
  ])('leaves %s to JASSUB, which draws each new frame', async (_, state) => {
    const renderer = await createJassubRenderer({
      video: videoAt(5, state),
      track: subtitleTrack('ass'),
      item: ITEM,
      mediaSourceId: 'extended',
    })
    renderer.setTimeOffset(0, 1.5)

    expect(drawn).not.toHaveBeenCalled()
  })

  it('has the default font loaded before the first line is drawn', async () => {
    await subtitlePath('ASS')

    expect(constructed.mock.lastCall?.[0].fonts).toEqual([
      expect.stringContaining('default.woff2'),
    ])
  })
})
