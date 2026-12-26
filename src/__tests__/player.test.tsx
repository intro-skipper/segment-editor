// @vitest-environment jsdom
/**
 * The real Player under the editor's playback owner, whose Jellyfin calls and
 * hls.js are faked: clicking its controls and pressing its shortcuts drives
 * the <video>, the engine's state and the persisted settings. In the real
 * PlayerEditor, playback outlives a version switch and the player being
 * hidden, and its shortcuts and segment rows edit the segments.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'

import { asElement } from './helpers/dom'
import { fakeSegmentServer } from './helpers/fake-segment-server'
import { isTranslationOptions, resolveTranslation } from './helpers/i18n-mock'
import type { TranslationArg, TranslationOptions } from './helpers/i18n-mock'
import {
  FakeHls,
  createItem,
  deferred,
  failMedia,
  latestHls,
  setPaused,
  settle,
} from './helpers/playback-fakes'
import type { BaseItemDto } from '@/types/jellyfin'
import type { Segment } from '@/types/segment'
import type { PlaybackStrategy } from '@/services/video/api'
import type * as VideoApiModule from '@/services/video/api'
import type * as SubtitleModule from '@/services/video/subtitle'
import type * as NotificationsModule from '@/lib/notifications'
import { getPlaybackConfig } from '@/services/video/api'
import {
  startPlaybackStatus,
  stopPlaybackStatus,
} from '@/services/video/playback-session'
import { stopActiveEncoding } from '@/services/video/transcode-session'
import { dismissNotification, showNotification } from '@/lib/notifications'
import { Player } from '@/components/player/Player'
import { PlayerEditor } from '@/components/player/PlayerEditor'
import { PlaybackProvider } from '@/components/player/playback-context'
import { usePlaybackSession } from '@/hooks/use-playback-session'
import { useApiStore } from '@/stores/api-store'
import { useAppStore } from '@/stores/app-store'
import { useSessionStore } from '@/stores/session-store'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, arg?: TranslationArg, params?: TranslationOptions) => {
      if (key.startsWith('segmentType.')) return key.slice(12)
      if (key === 'player.skipSegment' && isTranslationOptions(arg)) {
        return `Skip ${arg.type}`
      }
      return resolveTranslation(
        key,
        typeof arg === 'string' && params
          ? { ...params, defaultValue: arg }
          : arg,
      )
    },
  }),
}))

vi.mock('hls.js', async () => ({
  default: (await import('./helpers/playback-fakes')).FakeHls,
}))

vi.mock('@/services/video/api', async (importOriginal) => ({
  ...(await importOriginal<typeof VideoApiModule>()),
  getPlaybackConfig: vi.fn(),
  getVideoStreamUrl: vi.fn(
    (options: { itemId: string }, audioStreamIndex?: number) =>
      `https://jellyfin.example/Videos/${options.itemId}/master.m3u8?AudioStreamIndex=${audioStreamIndex}`,
  ),
}))

vi.mock('@/services/video/playback-session', () => ({
  reportPlaybackProgress: vi.fn(() => Promise.resolve()),
  startPlaybackStatus: vi.fn(() => Promise.resolve()),
  stopPlaybackStatus: vi.fn(() => Promise.resolve()),
  stopPlaybackStatusKeepalive: vi.fn(),
}))

const { setTimeOffset } = vi.hoisted(() => ({
  setTimeOffset:
    vi.fn<(transcodingTicks: number, userOffset: number) => void>(),
}))

// The JASSUB renderer (a worker and WASM) stands in for ASS subtitles only.
vi.mock('@/services/video/subtitle', async (importOriginal) => ({
  ...(await importOriginal<typeof SubtitleModule>()),
  preloadJassubRenderer: () => Promise.resolve(),
  createJassubRenderer: () =>
    Promise.resolve({
      instance: { resize: async () => {} },
      destroy: () => {},
      setTimeOffset,
      setTrack: () => Promise.resolve(),
    }),
}))

vi.mock('@/lib/notifications', async (importOriginal) => ({
  ...(await importOriginal<typeof NotificationsModule>()),
  showNotification: vi.fn(),
  dismissNotification: vi.fn(),
}))

vi.mock('@/services/video/transcode-session', () => ({
  stopActiveEncoding: vi.fn(() => Promise.resolve()),
  stopActiveEncodingKeepalive: vi.fn(),
}))

const ENGLISH = 1
const JAPANESE = 2
const SPANISH_SRT = 3
const FRENCH_SRT = 4

/** One video stream at 4 fps (quarter-second frames), two audio tracks and two text subtitles. */
const ITEM: BaseItemDto = {
  ...createItem(),
  MediaSources: [
    {
      Id: 'item-1-media-source',
      MediaStreams: [
        { Type: 'Video', Index: 0, RealFrameRate: 4 },
        {
          Type: 'Audio',
          Index: ENGLISH,
          Codec: 'aac',
          Language: 'eng',
          DisplayTitle: 'English',
          IsDefault: true,
        },
        {
          Type: 'Audio',
          Index: JAPANESE,
          Codec: 'aac',
          Language: 'jpn',
          DisplayTitle: 'Japanese',
        },
        {
          Type: 'Subtitle',
          Index: SPANISH_SRT,
          Codec: 'subrip',
          Language: 'spa',
          DisplayTitle: 'Spanish',
        },
        {
          Type: 'Subtitle',
          Index: FRENCH_SRT,
          Codec: 'subrip',
          Language: 'fre',
          DisplayTitle: 'French',
        },
      ],
    },
  ],
}

/** ITEM with an ASS subtitle in place of the text ones. */
const ASS_ITEM: BaseItemDto = {
  ...ITEM,
  MediaSources: [
    {
      Id: 'item-1-media-source',
      MediaStreams: [
        ...(ITEM.MediaSources?.[0].MediaStreams ?? []).filter(
          (stream) => stream.Type !== 'Subtitle',
        ),
        {
          Type: 'Subtitle',
          Index: SPANISH_SRT,
          Codec: 'ass',
          Language: 'spa',
          DisplayTitle: 'Spanish',
        },
      ],
    },
  ],
}

/** ITEM, 100 s long, in two versions of the same streams. */
const TWO_VERSIONS: BaseItemDto = {
  ...ITEM,
  // Saving accepts only a valid Jellyfin Id.
  Id: '6872cc2e33a9909b7b2d07ab03abcb03',
  RunTimeTicks: 1_000_000_000,
  MediaSources: [
    { ...ITEM.MediaSources?.[0], Name: 'Theatrical' },
    { ...ITEM.MediaSources?.[0], Id: 'item-1-extended', Name: 'Extended' },
  ],
}

/** Another episode, with ITEM's streams. */
const NEXT_EPISODE: BaseItemDto = {
  ...ITEM,
  Id: 'item-2',
  MediaSources: [{ ...ITEM.MediaSources?.[0], Id: 'item-2-media-source' }],
}

const INTRO: Segment = {
  id: 'intro',
  itemId: 'item-1',
  type: 'Intro',
  startSeconds: 10,
  endSeconds: 20,
}

/** What the first config resolution returns; a forced one is always HLS. */
let initialStrategy: PlaybackStrategy = 'direct'

type PlayerProps = ComponentProps<typeof Player>

/** What PlayerEditor puts around Player: the playback owner and its provider. */
function Owner({ item, ...playerProps }: Omit<PlayerProps, 'videoRef'>) {
  const { engine, videoRef } = usePlaybackSession({ item })
  return (
    <PlaybackProvider engine={engine}>
      <Player item={item} videoRef={videoRef} {...playerProps} />
    </PlaybackProvider>
  )
}

interface RenderOptions {
  item?: BaseItemDto
  segments?: Array<Segment>
}

async function renderPlayer({ item = ITEM, segments }: RenderOptions = {}) {
  const props = {
    item,
    segments,
    onCreateSegment: vi.fn<PlayerProps['onCreateSegment']>(),
    onUpdateSegmentTimestamp: vi.fn<PlayerProps['onUpdateSegmentTimestamp']>(),
  }
  const utils = render(<Owner {...props} />)
  const video = await mountedVideo(utils.container)
  return { ...utils, props, video }
}

/** PlayerEditor on TWO_VERSIONS until "Next episode" switches it, as the header's picker does. */
function EditorRoute() {
  const [item, setItem] = useState(TWO_VERSIONS)
  return (
    <>
      <button type="button" onClick={() => setItem(NEXT_EPISODE)}>
        Next episode
      </button>
      <PlayerEditor item={item} fetchSegments={false} />
    </>
  )
}

/** The real PlayerEditor, with no segments yet, in a router and a query client. */
async function renderEditor({ strict = false } = {}) {
  const rootRoute = createRootRoute({ component: EditorRoute })
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory(),
  })
  const utils = render(
    <QueryClientProvider client={new QueryClient()}>
      {/* SAFETY: the generated app route tree owns the registered router
          type; this harness mounts a one-route tree instead. */}
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
    { reactStrictMode: strict },
  )
  await screen.findByRole('button', { name: 'Player settings' })
  const video = await mountedVideo(utils.container)
  return { ...utils, router, video }
}

/**
 * The real PlayerEditor with an Intro from 12.25 to 13.25 s, created from the
 * editor's own new-segment button at the frame-snapped 12.3 s plus a second.
 */
async function renderEditorWithIntro() {
  const editor = await renderEditor()
  playAt(editor.video, 12.3)
  // The editor's own, below the player's.
  const newSegment = screen
    .getAllByRole('button', { name: 'editor.newSegment' })
    .at(-1)
  fireEvent.click(asElement(newSegment, HTMLElement))
  fireEvent.click(menuItem('Intro'))
  return editor
}

/**
 * The <video> on screen, with the text tracks and duration jsdom does not
 * provide, once its source is applied.
 */
async function mountedVideo(container: HTMLElement) {
  const video = asElement(container.querySelector('video'), HTMLVideoElement)
  // The subtitles' text tracks, which jsdom does not build from <track>.
  Object.defineProperty(video, 'textTracks', {
    configurable: true,
    value: [{ mode: 'disabled' }, { mode: 'disabled' }],
  })
  Object.defineProperty(video, 'duration', { configurable: true, value: 100 })
  await act(settle)
  act(() => {
    video.dispatchEvent(new Event('durationchange'))
  })
  return video
}

function hidePlayer() {
  openMenu('Player settings')
  fireEvent.click(menuItem('player.hide'))
}

/** Shows the player again, as the editor's button does; resolves to its new <video>. */
function showPlayer(container: HTMLElement) {
  fireEvent.click(button('Show player'))
  return mountedVideo(container)
}

function canPlay(video: HTMLVideoElement) {
  act(() => {
    video.dispatchEvent(new Event('canplay'))
  })
}

/** Plays from `seconds`, as far as the playhead can tell. */
function playAt(video: HTMLVideoElement, seconds: number) {
  video.currentTime = seconds
  act(() => {
    video.dispatchEvent(new Event('timeupdate'))
  })
}

function press(key: string, init: KeyboardEventInit = {}) {
  act(() => {
    fireEvent.keyDown(document.body, { key, ...init })
  })
}

function openMenu(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}

function button(name: string) {
  return screen.getByRole('button', { name })
}

function menuItem(name: string) {
  return screen.getByRole('menuitem', { name })
}

beforeEach(() => {
  FakeHls.instances.length = 0
  useSessionStore.setState(useSessionStore.getInitialState())
  initialStrategy = 'direct'
  vi.mocked(getPlaybackConfig).mockImplementation(
    async (item, _startTicks, audioStreamIndex, forceHls = false) =>
      forceHls || initialStrategy === 'hls'
        ? {
            strategy: 'hls',
            url: `https://jellyfin.example/Videos/${item.Id}/master.m3u8?AudioStreamIndex=${audioStreamIndex}`,
          }
        : {
            strategy: 'direct',
            url: `https://jellyfin.example/Videos/${item.Id}/stream`,
          },
  )
  // jsdom plays nothing; these follow the media element algorithms.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    setPaused(this, false)
    this.dispatchEvent(new Event('play'))
    return Promise.resolve()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    setPaused(this, true)
    this.dispatchEvent(new Event('pause'))
  })
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    this.currentTime = 0
    setPaused(this, true)
    this.playbackRate = this.defaultPlaybackRate
    this.dispatchEvent(new Event('emptied'))
  })
  // Subtitle URLs are built from the signed-in server.
  useApiStore.setState({
    serverAddress: 'https://jellyfin.example',
    apiKey: 'api-key',
  })
  useAppStore.setState({
    showVideoPlayer: true,
    segmentSkipMode: 'button',
    jellyfinPlaybackSyncEnabled: false,
  })
  const preferences = useAppStore.getState()
  preferences.setPreferredAudioLanguage(null)
  preferences.setPreferredSubtitleLanguage(null)
  preferences.setSubtitlesEnabled(false)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Player transport', () => {
  it('plays and pauses from the play button', async () => {
    const { video } = await renderPlayer()
    const play = button('Play or pause video')
    expect(play.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(play)
    expect(video.paused).toBe(false)
    expect(play.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(play)
    expect(video.paused).toBe(true)
    expect(play.getAttribute('aria-pressed')).toBe('false')
  })

  it('applies the persisted volume and mute to the element on mount', async () => {
    useSessionStore.setState({ playerVolume: 0.3, playerMuted: true })
    const { video } = await renderPlayer()

    expect(video.volume).toBe(0.3)
    expect(video.muted).toBe(true)
    expect(button('Volume muted')).toBeTruthy()
  })

  it('mutes at volume 0, unmutes when raised, and persists both', async () => {
    const { video } = await renderPlayer()
    openMenu('Volume')
    const slider = screen.getByRole('slider', { name: 'player.volumeSlider' })

    fireEvent.change(slider, { target: { value: '0' } })
    expect(video).toMatchObject({ volume: 0, muted: true })
    expect(useSessionStore.getState()).toMatchObject({
      playerVolume: 0,
      playerMuted: true,
    })
    expect(screen.getByRole('button', { name: 'Volume muted' })).toBeTruthy()

    fireEvent.change(slider, { target: { value: '0.5' } })
    expect(video).toMatchObject({ volume: 0.5, muted: false })
    expect(useSessionStore.getState()).toMatchObject({
      playerVolume: 0.5,
      playerMuted: false,
    })
    expect(slider.getAttribute('aria-valuenow')).toBe('0.5')

    fireEvent.click(button('player.mute'))
    expect(video.muted).toBe(true)
    expect(useSessionStore.getState().playerMuted).toBe(true)
    expect(slider.getAttribute('aria-valuenow')).toBe('0')
  })

  it('follows a volume change made outside the player, such as native fullscreen', async () => {
    const { video } = await renderPlayer()

    video.muted = true
    await act(settle)

    expect(button('Volume muted')).toBeTruthy()
    expect(useSessionStore.getState().playerMuted).toBe(true)
  })

  it('keeps the chosen speed in the menu and across the HLS fallback', async () => {
    const { video } = await renderPlayer()
    openMenu('Player settings')
    fireEvent.click(screen.getByRole('radio', { name: '1.5x speed' }))
    expect(video.playbackRate).toBe(1.5)

    act(() => {
      failMedia(video)
    })
    await act(settle)

    expect(latestHls().media).toBe(video)
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled()
    expect(video.playbackRate).toBe(1.5)
    expect(
      screen
        .getByRole('radio', { name: '1.5x speed' })
        .getAttribute('aria-checked'),
    ).toBe('true')
  })

  it('tells the user when direct play gives way to transcoding', async () => {
    const { video } = await renderPlayer()
    act(() => {
      failMedia(video)
    })
    await act(settle)
    canPlay(video)

    expect(showNotification).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message: 'player.notification.switchedToTranscode',
      }),
    )
  })

  it('hides the player from its settings menu', async () => {
    await renderPlayer()
    hidePlayer()
    expect(useAppStore.getState().showVideoPlayer).toBe(false)
  })
})

describe('PlayerEditor playback', () => {
  it('plays another version on the same <video>, where it was and still playing', async () => {
    const { container, video } = await renderEditor()
    playAt(video, 42)
    fireEvent.click(button('Play or pause video'))

    openMenu('editor.videoVersion')
    fireEvent.click(menuItem('Extended'))
    await act(settle)

    expect(
      vi.mocked(getPlaybackConfig).mock.lastCall?.[0].MediaSources,
    ).toEqual([expect.objectContaining({ Id: 'item-1-extended' })])
    expect(container.querySelector('video')).toBe(video)
    // The released source started the element over.
    expect(video.currentTime).toBe(0)
    canPlay(video)
    expect(video.currentTime).toBeCloseTo(42, 2)
    expect(video.paused).toBe(false)
    expect(button('Play or pause video').getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  it('resumes where it was when the hidden player is shown again', async () => {
    useAppStore.setState({ jellyfinPlaybackSyncEnabled: true })
    const { container, video } = await renderEditor()
    playAt(video, 42)
    fireEvent.click(button('Play or pause video'))

    hidePlayer()
    expect(container.querySelector('video')).toBe(null)
    expect(stopPlaybackStatus).toHaveBeenCalledTimes(1)

    const shown = await showPlayer(container)
    expect(shown).not.toBe(video)
    expect(button('Play or pause video').getAttribute('aria-pressed')).toBe(
      'false',
    )
    canPlay(shown)
    expect(shown.currentTime).toBeCloseTo(42, 2)
    expect(shown.paused).toBe(false)
    expect(button('Play or pause video').getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(startPlaybackStatus).toHaveBeenCalledTimes(2)
    expect(startPlaybackStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ positionTicks: 420_000_000 }),
    )
  })

  it('offers a segment the player position and a seek only while the player is shown', async () => {
    const { container } = await renderEditorWithIntro()

    hidePlayer()
    for (const name of ['Set start from player', 'accessibility.seekToEnd']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }

    const shown = await showPlayer(container)
    canPlay(shown)
    fireEvent.click(button('accessibility.seekToEnd'))
    expect(shown.currentTime).toBeCloseTo(13.25, 2)
  })

  it('starts another episode at 0, paused, without a subtitle offset, at the same speed and skip size', async () => {
    const { container, video } = await renderEditor()
    fireEvent.click(button('Audio and subtitle tracks'))
    fireEvent.click(menuItem('French'))
    await act(settle)
    playAt(video, 42)
    fireEvent.click(button('Play or pause video'))
    openMenu('Player settings')
    fireEvent.click(screen.getByRole('radio', { name: '1.5x speed' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Skip 10 seconds' }))
    fireEvent.change(screen.getByRole('slider', { name: 'Subtitle Offset' }), {
      target: { value: '2.5' },
    })
    expect(
      asElement(
        screen.getByRole('slider', { name: 'Subtitle Offset' }),
        HTMLInputElement,
      ).value,
    ).toBe('2.5')

    fireEvent.click(button('Next episode'))
    await act(settle)

    expect(
      vi
        .mocked(getPlaybackConfig)
        .mock.calls.filter(([item]) => item.Id === 'item-2'),
    ).toHaveLength(1)
    expect(container.querySelector('video')).toBe(video)
    canPlay(video)
    expect(video.currentTime).toBe(0)
    expect(video.paused).toBe(true)
    expect(button('Play or pause video').getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(video.playbackRate).toBe(1.5)
    expect(
      screen
        .getByRole('radio', { name: '1.5x speed' })
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(
      screen
        .getByRole('radio', { name: 'Skip 10 seconds' })
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(
      asElement(
        screen.getByRole('slider', { name: 'Subtitle Offset' }),
        HTMLInputElement,
      ).value,
    ).toBe('0')
  })

  it('starts one playback under StrictMode, and keeps it across renders', async () => {
    initialStrategy = 'hls'
    useAppStore.setState({ jellyfinPlaybackSyncEnabled: true })
    await renderEditor({ strict: true })
    fireEvent.click(button('Play or pause video'))
    fireEvent.click(button('Play or pause video'))
    await act(settle)

    expect(FakeHls.instances).toHaveLength(1)
    expect(startPlaybackStatus).toHaveBeenCalledTimes(1)
    expect(stopPlaybackStatus).not.toHaveBeenCalled()
  })
})

describe('leaving PlayerEditor with an unsaved Intro', () => {
  /** Tries to leave a new Intro, which asks first. */
  async function leaveUnsavedIntro() {
    const server = fakeSegmentServer({
      itemId: TWO_VERSIONS.Id ?? '',
      bulk: false,
    })
    const { router } = await renderEditorWithIntro()
    act(() => router.history.push('/next'))
    const saveAndLeave = await screen.findByRole('button', {
      name: 'editor.saveAndLeave',
    })
    return { server, saveAndLeave, path: () => router.state.location.pathname }
  }

  it('saves once and then leaves', async () => {
    const { server, saveAndLeave, path } = await leaveUnsavedIntro()
    // Enter must not discard, although Discard is the first button.
    await waitFor(() => {
      expect(document.activeElement).toBe(saveAndLeave)
    })

    fireEvent.click(saveAndLeave)

    await waitFor(() => {
      expect(path()).toBe('/next')
    })
    expect(server.writes()).toEqual([
      `POST MediaSegmentsApi/${TWO_VERSIONS.Id}`,
    ])
    expect(server.stored()).toMatchObject([{ type: 'Intro' }])
  })

  it('waits for a quick save without a dialog, and stays when the save fails', async () => {
    const { server, saveAndLeave, path } = await leaveUnsavedIntro()
    server.fail('POST', 400)
    const release = server.hold('POST')
    const start = asElement(
      screen.getByLabelText('segment.start'),
      HTMLInputElement,
    )
    const typedStart = start.value

    fireEvent.click(saveAndLeave)
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    await screen.findByRole('button', { name: 'Leave' }, { timeout: 3000 })
    // Holding Enter must not leave before the save has succeeded.
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('role')).toBe('alertdialog')
    })
    expect(server.writes()).toHaveLength(1)
    release()
    await screen.findByText('editor.unsavedTitle')

    expect(path()).toBe('/')
    expect(document.activeElement).toBe(button('editor.saveAndLeave'))
    fireEvent.click(button('Cancel'))
    expect(start.value).toBe(typedStart)
  })
})

describe('PlayerEditor segment edits', () => {
  /** The segment row's start and end inputs, as shown. */
  function shownRange() {
    return [
      asElement(screen.getByLabelText('segment.start'), HTMLInputElement).value,
      asElement(screen.getByLabelText('segment.end'), HTMLInputElement).value,
    ]
  }

  it('sets the end on F and the start on E from the player position', async () => {
    const { video } = await renderEditorWithIntro()

    playAt(video, 40)
    press('f')
    playAt(video, 2)
    press('e')

    expect(shownRange()).toEqual(['00:02.000', '00:40.000'])
  })

  it('sets both boundaries from the buttons of the fullscreen player', async () => {
    const { container, video } = await renderEditorWithIntro()
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => container,
    })
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'fullscreenElement')
    })
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    const controls = within(
      screen.getByRole('group', { name: 'Video player controls' }),
    )

    playAt(video, 40)
    fireEvent.click(controls.getByRole('button', { name: 'editor.setEndTime' }))
    playAt(video, 2)
    fireEvent.click(
      controls.getByRole('button', { name: 'editor.setStartTime' }),
    )

    expect(shownRange()).toEqual(['00:02.000', '00:40.000'])
  })

  it('sets no time while the video cannot play', async () => {
    const { video } = await renderEditorWithIntro()
    const range = shownRange()
    playAt(video, 2)
    act(() => {
      failMedia(video)
    })
    await act(settle)
    act(() => {
      latestHls().emit(FakeHls.Events.ERROR, {
        fatal: true,
        type: 'otherError',
      })
    })

    press('e')

    expect(shownRange()).toEqual(range)
    expect(
      screen.queryByRole('button', { name: 'Set start from player' }),
    ).toBeNull()
  })

  it('moves the player to the start on Shift+E and to the end on Shift+F', async () => {
    const { video } = await renderEditorWithIntro()
    playAt(video, 2)
    press('e')
    playAt(video, 40)
    press('f')

    press('E', { shiftKey: true })
    expect(video.currentTime).toBeCloseTo(2, 2)
    press('F', { shiftKey: true })
    expect(video.currentTime).toBeCloseTo(40, 2)
    expect(shownRange()).toEqual(['00:02.000', '00:40.000'])
  })

  it('carries the end along when E stamps a start past it', async () => {
    const { video } = await renderEditorWithIntro()

    playAt(video, 50)
    press('e')

    expect(shownRange()).toEqual(['00:50.000', '00:51.000'])
  })

  it('takes the runtime from the video when Jellyfin has another one', async () => {
    const { video } = await renderEditorWithIntro()
    Object.defineProperty(video, 'duration', { configurable: true, value: 200 })
    act(() => {
      video.dispatchEvent(new Event('durationchange'))
    })

    playAt(video, 150)
    press('f')

    expect(shownRange()).toEqual(['00:12.250', '02:30.000'])
  })

  it('saves a time that is still being typed', async () => {
    const server = fakeSegmentServer({
      itemId: TWO_VERSIONS.Id ?? '',
      bulk: false,
    })
    await renderEditorWithIntro()

    fireEvent.change(screen.getByLabelText('segment.end'), {
      target: { value: '30' },
    })
    press('s', { ctrlKey: true })

    await waitFor(() => {
      expect(server.stored()).toMatchObject([{ endSeconds: 30 }])
    })
  })

  it('keeps a saved time when Escape follows the save', async () => {
    const server = fakeSegmentServer({
      itemId: TWO_VERSIONS.Id ?? '',
      bulk: false,
    })
    await renderEditorWithIntro()

    const end = screen.getByLabelText('segment.end')
    end.focus()
    fireEvent.change(end, { target: { value: '30' } })
    press('s', { ctrlKey: true })
    await waitFor(() => {
      expect(server.stored()).toMatchObject([{ endSeconds: 30 }])
    })
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    })

    expect(shownRange()).toEqual(['00:12.250', '00:30.000'])
  })

  it('copies all segments on Ctrl+C and pastes them on Ctrl+V, but not in a field', async () => {
    await renderEditorWithIntro()
    let clipboard = ''
    const send = (type: 'copy' | 'paste', target: Element) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', {
        value: {
          setData: (_: string, text: string) => (clipboard = text),
          getData: () => clipboard,
        },
      })
      fireEvent(target, event)
      return event.defaultPrevented
    }

    const end = screen.getByLabelText('segment.end')
    expect(send('copy', end)).toBe(false)
    expect(send('copy', document.body)).toBe(true)

    press('Delete')
    expect(send('paste', document.body)).toBe(true)
    expect(shownRange()).toEqual(['00:12.250', '00:13.250'])

    // Pasted once more, the segment is there already.
    press('n')
    fireEvent.click(menuItem('Outro'))
    send('paste', document.body)
    const merge = await screen.findByRole('button', {
      name: 'editor.importMerge',
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(merge)
    })
    fireEvent.click(merge)
    expect(screen.getAllByLabelText('segment.start')).toHaveLength(2)
  })

  it('takes the Undo of a deletion away once something else is edited', async () => {
    await renderEditorWithIntro()
    press('n')
    fireEvent.click(menuItem('Outro'))
    fireEvent.click(
      asElement(
        screen.getAllByRole('button', {
          name: 'accessibility.deleteSegment',
        })[0],
        HTMLElement,
      ),
    )
    expect(dismissNotification).not.toHaveBeenCalled()

    press('z', { ctrlKey: true })
    expect(dismissNotification).toHaveBeenCalledWith('edit')
  })

  it('presses the button it was aimed at when leaving a time field re-sorts the rows', async () => {
    await renderEditorWithIntro()
    playAt(asElement(document.querySelector('video'), HTMLVideoElement), 40)
    press('n')
    fireEvent.click(menuItem('Outro'))
    const start = screen.getAllByLabelText('segment.start')[0]
    start.focus()
    fireEvent.change(start, { target: { value: '60' } })
    const [remove] = screen.getAllByRole('button', {
      name: 'accessibility.deleteSegment',
    })

    fireEvent.mouseDown(remove)
    fireEvent.blur(start)
    // Still where it was pressed.
    expect(
      screen.getAllByRole('button', {
        name: 'accessibility.deleteSegment',
      })[0],
    ).toBe(remove)
    fireEvent.mouseUp(remove)
    fireEvent.click(remove)

    expect(shownRange()).toEqual(['00:40.000', '00:41.000'])
  })

  it('deletes the active segment on Delete, but not from a time field', async () => {
    await renderEditorWithIntro()
    fireEvent.keyDown(screen.getByLabelText('segment.end'), { key: 'Delete' })
    expect(screen.queryByLabelText('segment.end')).not.toBeNull()

    press('Delete')
    expect(screen.queryByLabelText('segment.end')).toBeNull()
  })

  it('takes the focus out of the row it leaves on ], so the arrow keys skip again', async () => {
    const { video } = await renderEditorWithIntro()
    playAt(video, 40)
    press('n')
    fireEvent.click(menuItem('Outro'))
    const [handle] = screen.getAllByRole('slider', { name: /start/i })
    handle.focus()

    fireEvent.keyDown(handle, { key: ']' })
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'ArrowRight',
    })

    expect(video.currentTime).toBeCloseTo(45, 2)
  })

  it('skips with the arrow keys', async () => {
    const { video } = await renderEditorWithIntro()
    playAt(video, 40)
    press('ArrowRight')
    expect(video.currentTime).toBeCloseTo(45, 2)
    press('ArrowLeft')
    expect(video.currentTime).toBeCloseTo(40, 2)

    // From a pressed button as well, which a toolbar would keep the arrows from.
    const skip = screen.getByRole('button', { name: 'Play or pause video' })
    skip.focus()
    fireEvent.keyDown(skip, { key: 'ArrowRight' })
    expect(video.currentTime).toBeCloseTo(45, 2)
  })

  it('does not save while a time field holds text that is not a time', async () => {
    const server = fakeSegmentServer({
      itemId: TWO_VERSIONS.Id ?? '',
      bulk: false,
    })
    await renderEditorWithIntro()

    const end = screen.getByLabelText('segment.end')
    end.focus()
    fireEvent.change(end, { target: { value: '99:99' } })
    press('s', { ctrlKey: true })
    // Saving again must work once the time is corrected.
    expect(document.activeElement).toBe(end)
    fireEvent.change(end, { target: { value: '30' } })
    press('s', { ctrlKey: true })

    await waitFor(() => {
      expect(server.stored()).toMatchObject([{ endSeconds: 30 }])
    })
    expect(showNotification).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'editor.correctTime' }),
    )
  })

  it('brings a deleted segment back with Ctrl+Z', async () => {
    await renderEditorWithIntro()

    fireEvent.click(button('accessibility.deleteSegment'))
    expect(screen.queryByLabelText('segment.start')).toBeNull()

    press('z', { ctrlKey: true })
    expect(shownRange()).toEqual(['00:12.250', '00:13.250'])
  })

  it('plays on Space after a click, and presses a button reached by keyboard', async () => {
    const { video } = await renderEditorWithIntro()
    const stamp = button('Set start from player')

    fireEvent.pointerDown(stamp)
    expect(fireEvent.keyDown(stamp, { key: ' ' })).toBe(false)
    expect(video.paused).toBe(false)

    fireEvent.keyDown(stamp, { key: 'Tab' })
    expect(fireEvent.keyDown(stamp, { key: ' ' })).toBe(true)
    expect(video.paused).toBe(false)

    // M leaves the focus where Tab put it.
    fireEvent.keyDown(stamp, { key: 'm' })
    expect(fireEvent.keyDown(stamp, { key: ' ' })).toBe(true)

    // The ? of the shortcuts dialog, which gives the focus back on closing.
    fireEvent.keyDown(stamp, { key: '?' })
    fireEvent.focusIn(stamp)
    expect(fireEvent.keyDown(stamp, { key: ' ' })).toBe(false)
  })
})

describe('Player tracks and segments', () => {
  it('switches audio from the track menu, locking the menu until the switch lands', async () => {
    initialStrategy = 'hls'
    await renderPlayer()
    // The transcode restart waits for the previous encoding to stop.
    const encoding = deferred()
    vi.mocked(stopActiveEncoding).mockReturnValueOnce(encoding.promise)
    const trigger = button('Audio and subtitle tracks')

    fireEvent.click(trigger)
    expect(menuItem('English').getAttribute('aria-current')).toBe('true')
    fireEvent.click(menuItem('Japanese'))
    expect(trigger.hasAttribute('disabled')).toBe(true)

    await act(async () => {
      encoding.resolve()
      await settle()
    })

    expect(trigger.hasAttribute('disabled')).toBe(false)
    expect(latestHls().loadedUrls.at(-1)).toContain(
      `AudioStreamIndex=${JAPANESE}`,
    )
    expect(useAppStore.getState().trackPreferences.preferredAudioLanguage).toBe(
      'jpn',
    )
    fireEvent.click(trigger)
    expect(menuItem('Japanese').getAttribute('aria-current')).toBe('true')
  })

  it('renders a caption <track> per text subtitle under HLS too', async () => {
    initialStrategy = 'hls'
    const { container } = await renderPlayer()

    const tracks = Array.from(container.querySelectorAll('track'))
    expect(tracks.map((track) => track.srclang)).toEqual(['spa', 'fre'])
  })

  it('picks a subtitle from the track menu, and offers its offset until Off', async () => {
    const { video } = await renderPlayer()
    const trigger = button('Audio and subtitle tracks')

    fireEvent.click(trigger)
    expect(menuItem('Off').getAttribute('aria-current')).toBe('true')
    openMenu('Player settings')
    expect(screen.queryByText('Subtitle Offset')).toBe(null)

    fireEvent.click(menuItem('French'))
    await act(settle)
    expect(Array.from(video.textTracks, (track) => track.mode)).toEqual([
      'disabled',
      'showing',
    ])
    expect(useAppStore.getState().trackPreferences).toMatchObject({
      subtitlesEnabled: true,
      preferredSubtitleLanguage: 'fre',
    })
    expect(screen.getByText('Subtitle Offset')).toBeTruthy()

    fireEvent.click(trigger)
    expect(menuItem('French').getAttribute('aria-current')).toBe('true')
    fireEvent.click(menuItem('Off'))
    await act(settle)
    expect(video.textTracks[1].mode).toBe('disabled')
    expect(useAppStore.getState().trackPreferences.subtitlesEnabled).toBe(false)
    expect(screen.queryByText('Subtitle Offset')).toBe(null)
  })

  it('moves ASS subtitles with the offset slider', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    const { video } = await renderPlayer({ item: ASS_ITEM })
    // The renderer starts once the video has metadata and a size.
    Object.defineProperties(video, {
      readyState: { configurable: true, value: 1 },
      videoWidth: { configurable: true, value: 1280 },
    })

    openMenu('Audio and subtitle tracks')
    fireEvent.click(menuItem('Spanish'))
    await act(settle)
    openMenu('Player settings')
    fireEvent.change(screen.getByRole('slider', { name: 'Subtitle Offset' }), {
      target: { value: '1.5' },
    })

    expect(setTimeOffset).toHaveBeenLastCalledWith(0, 1.5)
  })

  it('offers to skip the segment playing and seeks past it', async () => {
    const { video } = await renderPlayer({ segments: [INTRO] })
    setPaused(video, false)
    playAt(video, 12)

    fireEvent.click(button('Skip Intro'))

    expect(video.currentTime).toBeCloseTo(20, 2)
    expect(screen.queryByRole('button', { name: 'Skip Intro' })).toBe(null)
  })

  it('creates a segment at the frame-snapped live position', async () => {
    const { video, props } = await renderPlayer()
    video.currentTime = 12.3

    openMenu('editor.newSegment')
    fireEvent.click(menuItem('Intro'))

    expect(props.onCreateSegment).toHaveBeenCalledWith({
      type: 'Intro',
      start: 12.25,
    })
  })
})

describe('Player keyboard shortcuts', () => {
  it('lists the shortcuts by group in a dialog that ? toggles and the settings menu opens', async () => {
    const { container } = await renderPlayer()

    press('?')
    const dialog = await screen.findByRole('dialog', {
      name: 'player.keyboardShortcuts',
    })
    // Windowed, it portals to body so it stacks above any dialog already open.
    expect(container.querySelector('section')?.contains(dialog)).toBe(false)
    const segments = within(dialog).getByRole('heading', {
      name: 'shortcuts.groupSegments',
    })
    expect(
      within(asElement(segments.closest('section'), HTMLElement)).getByText(
        'shortcuts.setStartTime',
      ),
    ).toBeTruthy()

    press('?')
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'player.keyboardShortcuts' }),
      ).toBeNull(),
    )

    openMenu('Player settings')
    fireEvent.click(menuItem('player.keyboardShortcuts?'))
    expect(
      await screen.findByRole('dialog', { name: 'player.keyboardShortcuts' }),
    ).toBeTruthy()
  })

  it('keeps Up and Down on the settings menu radios instead of jumping to the shortcuts item', async () => {
    await renderPlayer()
    openMenu('Player settings')
    const radio = screen.getByRole('radio', { name: '1.5x speed' })
    radio.focus()

    fireEvent.keyDown(radio, { key: 'ArrowDown' })

    expect(document.activeElement).toBe(radio)
  })

  it('plays and pauses on Space', async () => {
    const { video } = await renderPlayer()
    press(' ', { code: 'Space' })
    expect(video.paused).toBe(false)
    press(' ', { code: 'Space' })
    expect(video.paused).toBe(true)
  })

  it('skips by the skip size on A and D, which W and S change', async () => {
    const { video } = await renderPlayer()
    playAt(video, 10)

    press('d')
    expect(video.currentTime).toBeCloseTo(15, 2)
    press('w')
    press('w') // Already the largest.
    press('d')
    expect(video.currentTime).toBeCloseTo(25, 2)
    press('s')
    press('s')
    press('a')
    expect(video.currentTime).toBeCloseTo(24, 2)
  })

  it('steps one frame on , and .', async () => {
    const { video } = await renderPlayer()
    playAt(video, 10)

    press('.')
    expect(video.currentTime).toBeCloseTo(10.25, 2)
    press(',')
    press(',')
    expect(video.currentTime).toBeCloseTo(9.75, 2)
  })

  it('stamps the active segment with the frame-snapped position on E and F', async () => {
    const { video, props } = await renderPlayer()
    video.currentTime = 12.3

    press('e')
    press('f')

    expect(props.onUpdateSegmentTimestamp.mock.calls).toEqual([
      [{ currentTime: 12.25, start: true }],
      [{ currentTime: 12.25, start: false }],
    ])
  })

  it('toggles mute on M and persists it', async () => {
    const { video } = await renderPlayer()
    press('m')
    expect(video.muted).toBe(true)
    expect(useSessionStore.getState().playerMuted).toBe(true)
    press('m')
    expect(video.muted).toBe(false)
    expect(useSessionStore.getState().playerMuted).toBe(false)
  })

  it('toggles the first subtitle on C and persists it', async () => {
    const { video } = await renderPlayer()

    press('c')
    await act(settle)
    expect(video.textTracks[0].mode).toBe('showing')
    expect(useAppStore.getState().trackPreferences).toMatchObject({
      subtitlesEnabled: true,
      preferredSubtitleLanguage: 'spa',
    })

    press('c')
    await act(settle)
    expect(video.textTracks[0].mode).toBe('disabled')
    expect(useAppStore.getState().trackPreferences.subtitlesEnabled).toBe(false)
  })

  // The player alone would hide the toasts, menus and dialogs.
  it('requests fullscreen for the whole app on F11 and from its button', async () => {
    const { container } = await renderPlayer()
    container.id = 'segment-editor-root'
    const requestFullscreen = vi.fn(async () => {})
    container.requestFullscreen = requestFullscreen

    press('F11')
    fireEvent.click(button('Fullscreen'))

    expect(requestFullscreen).toHaveBeenCalledTimes(2)
  })

  it('leaves fullscreen with the player', async () => {
    const { container, unmount } = await renderPlayer()
    container.id = 'segment-editor-root'
    const exitFullscreen = vi.fn(async () => {})
    Object.defineProperties(document, {
      fullscreenElement: { configurable: true, get: () => container },
      exitFullscreen: { configurable: true, value: exitFullscreen },
    })
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'fullscreenElement')
      Reflect.deleteProperty(document, 'exitFullscreen')
    })

    unmount()

    expect(exitFullscreen).toHaveBeenCalledOnce()
  })

  it('switches between fit and fill from the fullscreen controls', async () => {
    const { container, video } = await renderPlayer()
    const section = asElement(container.querySelector('section'), HTMLElement)
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => section,
    })
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'fullscreenElement')
    })
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'))
    })

    fireEvent.click(button('Fill screen'))
    expect(video.classList.contains('object-cover')).toBe(true)

    fireEvent.click(button('Fit to screen'))
    expect(video.classList.contains('object-contain')).toBe(true)
  })

  it('changes speed on Alt+. and Alt+, and stops at either end', async () => {
    const { video } = await renderPlayer()
    const faster = () => press('.', { altKey: true, code: 'Period' })
    const slower = () => press(',', { altKey: true, code: 'Comma' })
    const checkedSpeeds = () =>
      screen
        .getAllByRole('radio', { name: /x speed$/ })
        .filter((radio) => radio.getAttribute('aria-checked') === 'true')
        .map((radio) => radio.getAttribute('aria-label'))

    faster()
    expect(video.playbackRate).toBe(1.25)
    slower()
    slower()
    expect(video.playbackRate).toBe(0.75)

    openMenu('Player settings')
    for (let i = 0; i < 6; i++) faster()
    expect(video.playbackRate).toBe(2)
    expect(checkedSpeeds()).toEqual(['2x speed'])
    slower()
    expect(video.playbackRate).toBe(1.75)

    for (let i = 0; i < 8; i++) slower()
    expect(video.playbackRate).toBe(0.25)
    expect(checkedSpeeds()).toEqual(['0.25x speed'])
    faster()
    expect(video.playbackRate).toBe(0.5)
  })
})
