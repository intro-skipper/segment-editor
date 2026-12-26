/**
 * @vitest-environment jsdom
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import { asElement } from './helpers/dom'
import { lookup } from '@/lib/utils'
import { resolveTranslation } from './helpers/i18n-mock'
import type { TranslationArg } from './helpers/i18n-mock'

import type { Segment } from '@/types/segment'
import { SegmentSlider } from '@/components/segment/SegmentSlider'

const translations = {
  'accessibility.deleteSegment': 'Delete segment',
  'accessibility.seekToEnd': 'Show end in player',
  'accessibility.seekToStart': 'Show start in player',
  'editor.copy': 'Copy',
  'editor.copyAll': 'Copy all',
  'editor.moreActions': 'More actions',
  'editor.setEndTime': 'Set end from player',
  'editor.setStartTime': 'Set start from player',
  'segment.edit': 'Edit segment',
  'segment.end': 'End',
  'segment.endHandle': 'End handle',
  'segment.sliderDescription': 'Segment slider description',
  'segment.sliderGroup': 'Segment slider group',
  'segment.start': 'Start',
  'segment.startHandle': 'Start handle',
}

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { changeLanguage: vi.fn(), language: 'en-US' },
    t: (key: string, fallback?: TranslationArg) =>
      lookup(translations, key) ?? resolveTranslation(key, fallback),
  }),
}))

beforeAll(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(performance.now()), 0),
  )

  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
    configurable: true,
    value: vi.fn(),
  })

  Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
    configurable: true,
    value: vi.fn(),
  })

  Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', {
    configurable: true,
    value: vi.fn(() => true),
  })
})

function createSegment(overrides: Partial<Segment> = {}): Segment {
  return {
    endSeconds: 20,
    id: 'segment-1',
    startSeconds: 10,
    type: 'Intro',
    ...overrides,
  }
}

function renderSlider(
  segment: Segment = createSegment(),
  props: Partial<React.ComponentProps<typeof SegmentSlider>> = {},
) {
  const onUpdate = vi.fn()

  const result = render(
    <SegmentSlider
      segment={segment}
      index={0}
      isActive
      runtimeSeconds={100}
      onCopyAllAsJson={vi.fn()}
      onDelete={vi.fn()}
      onPlayerTimestamp={vi.fn()}
      onSetActive={vi.fn()}
      onUpdate={onUpdate}
      {...props}
    />,
  )

  return { ...result, onUpdate }
}

const getEndHandle = () =>
  screen.getAllByRole('slider', { name: /end handle/i })[0]

const getStartHandle = () =>
  screen.getByRole('slider', { name: /start handle/i })

const getStartInput = () =>
  asElement(
    document.getElementById('segment-segment-1-start'),
    HTMLInputElement,
  )

const getEndInput = () =>
  asElement(document.getElementById('segment-segment-1-end'), HTMLInputElement)

/**
 * Lays both tracks out 300px wide, so that one second is 10px and the middle of
 * each, at 150, is its boundary.
 */
function tracksOf300px() {
  const group = screen.getByRole('group', { name: /segment slider group/i })
  const tracks = [...group.children]
    .slice(-2)
    .map((track) => asElement(track, HTMLElement))
  for (const track of tracks)
    track.getBoundingClientRect = () => new DOMRect(0, 0, 300, 20)
  const [start, end] = tracks
  return { start, end }
}

describe('SegmentSlider type menu', () => {
  afterEach(() => {
    cleanup()
  })

  it('changes the segment type through the inline type menu', async () => {
    const onChangeType = vi.fn()
    renderSlider(createSegment(), { onChangeType })

    fireEvent.click(screen.getByRole('button', { name: /Segment type/ }))

    const outroItem = await screen.findByRole('menuitem', {
      name: /segmentType\.Outro/,
    })
    fireEvent.click(outroItem)

    await waitFor(() => {
      expect(onChangeType).toHaveBeenCalledWith(0, 'Outro')
    })
  })

  it('renders a static type label without onChangeType', () => {
    renderSlider()

    expect(screen.queryByRole('button', { name: /Segment type/ })).toBeNull()
    expect(screen.getByText('Intro')).toBeTruthy()
  })
})

describe('SegmentSlider editing', () => {
  afterEach(() => {
    cleanup()
  })

  it('edits the draft with every usable keystroke and settles on blur', () => {
    const onPreview = vi.fn()
    const { onUpdate } = renderSlider(createSegment(), { onPreview })

    fireEvent.change(getStartInput(), { target: { value: '12' } })
    expect(onUpdate).toHaveBeenLastCalledWith({
      end: 20,
      id: 'segment-1',
      inProgress: true,
      start: 12,
    })
    // Not a seek for every key: 1 on the way to 12 is far off.
    expect(onPreview).not.toHaveBeenCalled()

    fireEvent.blur(getStartInput())
    expect(onPreview.mock.calls).toEqual([[12]])
    expect(onUpdate).toHaveBeenCalledTimes(2)
    expect(onUpdate.mock.lastCall?.[0]).not.toHaveProperty('inProgress')
  })

  it('edits the draft with every arrow key on a handle', () => {
    const { onUpdate } = renderSlider(createSegment(), {
      frameStepSeconds: 0.5,
    })

    fireEvent.keyDown(getEndHandle(), { key: 'ArrowRight' })
    expect(onUpdate).toHaveBeenLastCalledWith({
      end: 20.5,
      id: 'segment-1',
      inProgress: true,
      start: 10,
    })
  })

  it.each([
    [
      'seeks the player to the clicked time of the active row',
      true,
      [[15], [18]],
    ],
    ['leaves the player alone when the click selects the row', false, []],
  ])('%s', (_name, isActive, seeks) => {
    const onPlayerTimestamp = vi.fn()
    renderSlider(createSegment(), { isActive, onPlayerTimestamp })
    const { start, end } = tracksOf300px()

    fireEvent.pointerDown(start, { clientX: 200, pointerId: 1 })
    // Until here it can still become a scroll.
    expect(onPlayerTimestamp).not.toHaveBeenCalled()
    fireEvent.click(start, { clientX: 200 })
    fireEvent.click(end, { clientX: 130 })

    expect(onPlayerTimestamp.mock.calls).toEqual(seeks)
  })

  it('moves a dragged boundary slower the farther the pointer is from the track', () => {
    renderSlider()
    const { end } = tracksOf300px()

    fireEvent.pointerDown(getEndHandle(), { clientX: 150, clientY: 10 })
    fireEvent.pointerMove(end, { clientX: 180, clientY: 20 })
    expect(getEndInput().value).toBe('00:23.000')
    fireEvent.pointerMove(end, { clientX: 180, clientY: 200 })
    expect(getEndInput().value).toBe('00:23.000')
    fireEvent.pointerMove(end, { clientX: 280, clientY: 200 })
    expect(getEndInput().value).toBe('00:23.156')
  })

  it('moves the boundary of its field by a frame on ArrowUp', () => {
    const { onUpdate } = renderSlider(createSegment(), {
      frameStepSeconds: 0.5,
    })

    fireEvent.keyDown(getEndInput(), { key: 'ArrowUp' })
    expect(onUpdate.mock.lastCall?.[0]).toMatchObject({ start: 10, end: 20.5 })
  })

  it('carries the end along when the player sets the start past it', () => {
    const { onUpdate } = renderSlider(createSegment(), {
      getPlayerTime: () => 50,
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Set start from player' }),
    )
    expect(onUpdate).toHaveBeenLastCalledWith({
      end: 60,
      id: 'segment-1',
      start: 50,
    })
  })

  it.each([
    ['minutes and seconds', '22:11', 1331],
    ['a decimal comma', '22:11,5', 1331.5],
  ])('accepts a time typed with %s', (_format, typed, end) => {
    const { onUpdate } = renderSlider(createSegment({ endSeconds: 1500 }), {
      runtimeSeconds: 2000,
    })

    fireEvent.change(getEndInput(), { target: { value: typed } })

    expect(onUpdate).toHaveBeenLastCalledWith({
      end,
      id: 'segment-1',
      inProgress: true,
      start: 10,
    })
  })

  it('carries the end along when a start is typed past it', () => {
    const { onUpdate } = renderSlider()

    fireEvent.change(getStartInput(), { target: { value: '25' } })

    expect(onUpdate).toHaveBeenLastCalledWith({
      end: 35,
      id: 'segment-1',
      inProgress: true,
      start: 25,
    })
  })

  it.each([
    [
      'an unusable time restores',
      (input: HTMLInputElement) =>
        fireEvent.change(input, { target: { value: '1:50' } }),
      { inProgress: true },
    ],
    [
      'Escape restores',
      (input: HTMLInputElement) => fireEvent.keyDown(input, { key: 'Escape' }),
      {},
    ],
  ])('%s the range from before typing', (_name, undo, inProgress) => {
    const { onUpdate, rerender } = renderSlider()
    const input = getStartInput()
    // Both strokes are usable times, and the second is measured from the
    // stored range, not from what the first one left.
    fireEvent.change(input, { target: { value: '1' } })
    rerender(
      <SegmentSlider
        segment={createSegment({ startSeconds: 1 })}
        index={0}
        isActive
        runtimeSeconds={100}
        onDelete={vi.fn()}
        onPlayerTimestamp={vi.fn()}
        onSetActive={vi.fn()}
        onUpdate={onUpdate}
      />,
    )

    undo(input)

    expect(onUpdate).toHaveBeenLastCalledWith({
      end: 20,
      id: 'segment-1',
      start: 10,
      ...inProgress,
    })
  })

  it('puts the player back where it was on Escape', () => {
    const onPreview = vi.fn()
    renderSlider(createSegment(), { onPreview, getPlayerTime: () => 42 })
    const input = getStartInput()
    fireEvent.change(input, { target: { value: '15' } })
    fireEvent.keyDown(input, { key: 'Escape' })

    expect(onPreview).toHaveBeenLastCalledWith(42)
  })

  it('does not go back to the typed time after an arrow key moved on from it', () => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const onPreview = vi.fn()
    renderSlider(createSegment(), { onPreview })
    const input = getStartInput()
    fireEvent.change(input, { target: { value: '15' } })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    onPreview.mockClear()

    vi.advanceTimersByTime(1000)

    expect(onPreview).not.toHaveBeenCalled()
  })

  it('keeps an unusable time in its field on Enter', () => {
    renderSlider()
    const input = getStartInput()
    input.focus()
    fireEvent.change(input, { target: { value: '1:50' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(input.value).toBe('1:50')
    expect(screen.getByRole('alert').textContent).toBe('validation.afterMedia')
  })

  it('focuses a pressed handle, so the arrow keys carry on from the drag', () => {
    renderSlider()
    tracksOf300px()

    fireEvent.pointerDown(getEndHandle(), { clientX: 150, pointerId: 1 })

    expect(document.activeElement).toBe(getEndHandle())
  })

  it('commits exactly once on drag end', () => {
    const { onUpdate } = renderSlider()
    const { end } = tracksOf300px()

    fireEvent.pointerDown(getEndHandle(), { clientX: 150, pointerId: 1 })
    fireEvent.pointerMove(end, { clientX: 250, pointerId: 1 })
    expect(getEndInput().value).toBe('00:30.000')
    expect(onUpdate).not.toHaveBeenCalled()

    fireEvent.pointerUp(end, { clientX: 250, pointerId: 1 })
    expect(onUpdate.mock.calls).toEqual([
      [{ end: 30, id: 'segment-1', start: 10 }],
    ])
  })

  it('leaves a drag alone when a second finger touches the other handle', () => {
    const { onUpdate } = renderSlider()
    const { start, end } = tracksOf300px()

    fireEvent.pointerDown(getEndHandle(), { clientX: 150, pointerId: 1 })
    fireEvent.pointerDown(getStartHandle(), { clientX: 150, pointerId: 2 })
    fireEvent.pointerMove(start, { clientX: 130, pointerId: 2 })
    expect(getEndInput().value).toBe('00:20.000')
    fireEvent.pointerUp(start, { clientX: 130, pointerId: 2 })
    expect(onUpdate).not.toHaveBeenCalled()

    fireEvent.pointerMove(end, { clientX: 250, pointerId: 1 })
    fireEvent.pointerUp(end, { clientX: 250, pointerId: 1 })
    expect(onUpdate.mock.calls).toEqual([
      [{ end: 30, id: 'segment-1', start: 10 }],
    ])
  })

  it('follows the pointer unsnapped and snaps to a frame on release', () => {
    const { onUpdate } = renderSlider(createSegment(), {
      frameStepSeconds: 0.5,
    })
    const { end } = tracksOf300px()

    fireEvent.pointerDown(getEndHandle(), { clientX: 150, pointerId: 1 })
    fireEvent.pointerMove(end, { clientX: 203, pointerId: 1 })
    expect(getEndInput().value).toBe('00:25.300')

    fireEvent.pointerUp(end, { clientX: 203, pointerId: 1 })
    expect(onUpdate.mock.lastCall?.[0]).toMatchObject({ start: 10, end: 25.5 })
  })

  it('commits a start drag when the stored end runs past the runtime', () => {
    const { onUpdate } = renderSlider(
      createSegment({ startSeconds: 90, endSeconds: 100.4 }),
    )
    const { start } = tracksOf300px()

    fireEvent.pointerDown(getStartHandle(), { clientX: 150, pointerId: 1 })
    fireEvent.pointerMove(start, { clientX: 50, pointerId: 1 })
    fireEvent.pointerUp(start, { clientX: 50, pointerId: 1 })

    expect(onUpdate.mock.lastCall?.[0]).toMatchObject({ start: 80, end: 100.4 })
  })

  describe('with the pointer held past the end of a track', () => {
    /** Runs the next frame, `milliseconds` after the last. */
    let nextFrame: (milliseconds: number) => void
    beforeEach(() => {
      let now = 0
      let pending: FrameRequestCallback | null = null
      vi.spyOn(performance, 'now').mockImplementation(() => now)
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
        pending = run
        return 1
      })
      nextFrame = (milliseconds) => {
        now += milliseconds
        const run = pending
        pending = null
        act(() => run?.(now))
      }
    })
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('scrolls on until the pointer is back, without a jump', () => {
      const onPreview = vi.fn()
      renderSlider(createSegment({ startSeconds: 40, endSeconds: 90 }), {
        onPreview,
      })
      const { start } = tracksOf300px()

      fireEvent.pointerDown(getStartHandle(), { clientX: 150, pointerId: 1 })
      // Ten pixels past the end scroll 8 seconds per second.
      fireEvent.pointerMove(start, { clientX: 310, pointerId: 1 })
      expect(getStartInput().value).toBe('00:55.000')
      nextFrame(100)
      nextFrame(100)
      expect(getStartInput().value).toBe('00:56.600')
      // The time went on under the handle, which stays at the end.
      const { left } = getStartHandle().parentElement?.style ?? {}
      expect(Number.parseFloat(left ?? '')).toBeCloseTo(100)

      fireEvent.pointerMove(start, { clientX: 290, pointerId: 1 })
      onPreview.mockClear()
      nextFrame(100)
      expect(getStartInput().value).toBe('00:55.600')
      expect(onPreview).not.toHaveBeenCalled()
    })

    it('stops at the end of the media, where the handle stays put', () => {
      const onPreview = vi.fn()
      renderSlider(createSegment({ startSeconds: 40, endSeconds: 84.8 }), {
        onPreview,
      })
      const { end } = tracksOf300px()
      fireEvent.pointerDown(getEndHandle(), { clientX: 150, pointerId: 1 })
      fireEvent.pointerMove(end, { clientX: 310, pointerId: 1 })
      for (let frame = 0; frame < 5; frame++) nextFrame(100)
      expect(getEndInput().value).toBe('01:40.000')
      // One for the move and one for the way to the end, then no more.
      expect(onPreview.mock.calls).toEqual([[99.8], [100]])

      // The first second back shows at once, as nothing ran on past the end.
      fireEvent.pointerMove(end, { clientX: 290, pointerId: 1 })
      expect(getEndInput().value).toBe('01:39.000')
    })

    it('stops when the handle is released', () => {
      const onPreview = vi.fn()
      const { onUpdate } = renderSlider(
        createSegment({ startSeconds: 40, endSeconds: 60 }),
        { onPreview },
      )
      const { end } = tracksOf300px()
      fireEvent.pointerDown(getEndHandle(), { clientX: 150, pointerId: 1 })
      fireEvent.pointerMove(end, { clientX: 310, pointerId: 1 })
      fireEvent.pointerUp(end, { clientX: 310, pointerId: 1 })
      onPreview.mockClear()
      nextFrame(100)

      expect(onUpdate.mock.calls).toEqual([
        [{ end: 75, id: 'segment-1', start: 40 }],
      ])
      expect(onPreview).not.toHaveBeenCalled()
    })

    it('stops at a runtime that loads meanwhile', () => {
      const segment = createSegment({ startSeconds: 40, endSeconds: 84.8 })
      const props = { index: 0, isActive: true, segment }
      const callbacks = {
        onDelete: vi.fn(),
        onPlayerTimestamp: vi.fn(),
        onSetActive: vi.fn(),
        onUpdate: vi.fn(),
      }
      const { rerender } = render(
        <SegmentSlider {...props} {...callbacks} runtimeSeconds={0} />,
      )
      const { end } = tracksOf300px()
      fireEvent.pointerDown(getEndHandle(), { clientX: 150, pointerId: 1 })
      fireEvent.pointerMove(end, { clientX: 310, pointerId: 1 })
      rerender(<SegmentSlider {...props} {...callbacks} runtimeSeconds={100} />)
      for (let frame = 0; frame < 5; frame++) nextFrame(100)

      expect(getEndInput().value).toBe('01:40.000')
    })
  })

  it('drags the end, but does not send it to the end of the media, while the runtime is unknown', () => {
    const { onUpdate } = renderSlider(createSegment(), { runtimeSeconds: 0 })
    const { end } = tracksOf300px()

    fireEvent.keyDown(getEndHandle(), { key: 'End' })
    fireEvent.blur(getEndHandle())
    expect(onUpdate).not.toHaveBeenCalled()

    fireEvent.pointerDown(getEndHandle(), { clientX: 150, pointerId: 1 })
    fireEvent.pointerMove(end, { clientX: 250, pointerId: 1 })
    fireEvent.pointerUp(end, { clientX: 250, pointerId: 1 })
    expect(onUpdate.mock.lastCall?.[0]).toMatchObject({ start: 10, end: 30 })
  })

  it('moves the start up to the end on End while the runtime is unknown', () => {
    const { onUpdate } = renderSlider(createSegment(), { runtimeSeconds: 0 })

    fireEvent.keyDown(screen.getByRole('slider', { name: /start handle/i }), {
      key: 'End',
    })

    const { start, end } = onUpdate.mock.lastCall?.[0] ?? {}
    expect(end).toBe(20)
    expect(start).toBeGreaterThan(19)
    expect(start).toBeLessThan(20)
  })

  it('exposes frame step precision on range handles', () => {
    renderSlider(createSegment(), { frameStepSeconds: 1001 / 24000 })

    const startHandle = screen.getByRole('slider', { name: /start handle/i })
    const endHandle = screen.getByRole('slider', { name: /end handle/i })

    expect(startHandle.getAttribute('step')).toBe(String(1001 / 24000))
    expect(endHandle.getAttribute('step')).toBe(String(1001 / 24000))
  })

  it('moves a handle one frame per arrow key, onto the source frames', () => {
    const { onUpdate } = renderSlider(createSegment(), {
      frameStepSeconds: 1001 / 24000,
    })

    fireEvent.keyDown(screen.getByRole('slider', { name: /start handle/i }), {
      key: 'ArrowRight',
    })
    // 10 s lies between frames 239 and 240.
    expect(onUpdate.mock.lastCall?.[0].start).toBeCloseTo((241 * 1001) / 24000)
  })

  it('does not overwrite an active draft when the segment prop refreshes', () => {
    const onUpdate = vi.fn()

    const { rerender } = render(
      <SegmentSlider
        segment={createSegment()}
        index={0}
        isActive
        runtimeSeconds={100}
        onCopyAllAsJson={vi.fn()}
        onDelete={vi.fn()}
        onPlayerTimestamp={vi.fn()}
        onSetActive={vi.fn()}
        onUpdate={onUpdate}
      />,
    )

    const startInput = asElement(
      document.getElementById('segment-segment-1-start'),
      HTMLInputElement,
    )
    fireEvent.focus(startInput)
    fireEvent.change(startInput, { target: { value: '12' } })

    rerender(
      <SegmentSlider
        segment={createSegment({ endSeconds: 40, startSeconds: 30 })}
        index={0}
        isActive
        runtimeSeconds={100}
        onCopyAllAsJson={vi.fn()}
        onDelete={vi.fn()}
        onPlayerTimestamp={vi.fn()}
        onSetActive={vi.fn()}
        onUpdate={onUpdate}
      />,
    )

    expect(startInput.value).toBe('12')
  })
})
