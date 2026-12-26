/**
 * @vitest-environment jsdom
 */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  afterEach,
  beforeAll,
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

const getStartInput = () =>
  asElement(
    document.getElementById('segment-segment-1-start'),
    HTMLInputElement,
  )

const getEndInput = () =>
  asElement(document.getElementById('segment-segment-1-end'), HTMLInputElement)

/** The slider track laid out 100px wide, so clientX reads as seconds at a runtime of 100. */
function trackOf100px() {
  const group = screen.getByRole('group', { name: /segment slider group/i })
  const track = asElement(group.lastElementChild, HTMLElement)
  Object.defineProperty(track, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      bottom: 20,
      height: 20,
      left: 0,
      right: 100,
      toJSON: () => ({}),
      top: 0,
      width: 100,
      x: 0,
      y: 0,
    }),
  })
  return track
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
      'seeks the player to a click on the track of the active row',
      true,
      [[70]],
    ],
    ['leaves the player alone when the click selects the row', false, []],
  ])('%s', (_name, isActive, seeks) => {
    const onPlayerTimestamp = vi.fn()
    renderSlider(createSegment(), { isActive, onPlayerTimestamp })
    const track = trackOf100px()

    fireEvent.pointerDown(track, { clientX: 70, pointerId: 1 })
    // Until here it can still become a scroll.
    expect(onPlayerTimestamp).not.toHaveBeenCalled()
    fireEvent.click(track, { clientX: 70 })

    expect(onPlayerTimestamp.mock.calls).toEqual(seeks)
  })

  it('moves a dragged boundary slower the farther the pointer is from the track', () => {
    renderSlider(createSegment(), { runtimeSeconds: 100 })
    const track = trackOf100px()

    fireEvent.pointerDown(getEndHandle(), { clientX: 20, clientY: 10 })
    fireEvent.pointerMove(track, { clientX: 30, clientY: 20 })
    expect(getEndInput().value).toBe('00:30.000')
    fireEvent.pointerMove(track, { clientX: 30, clientY: 200 })
    expect(getEndInput().value).toBe('00:30.000')
    fireEvent.pointerMove(track, { clientX: 40, clientY: 200 })
    expect(getEndInput().value).toBe('00:30.156')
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
  ])('%s the range from before typing', (_name, act, inProgress) => {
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

    act(input)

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
    trackOf100px()

    fireEvent.pointerDown(getEndHandle(), { clientX: 20, pointerId: 1 })

    expect(document.activeElement).toBe(getEndHandle())
  })

  it('commits exactly once on drag end', async () => {
    const { onUpdate } = renderSlider()

    const endHandle = getEndHandle()
    const sliderTrack = trackOf100px()

    fireEvent.pointerDown(endHandle, { clientX: 20, pointerId: 1 })
    fireEvent.pointerMove(sliderTrack, { clientX: 35, pointerId: 1 })

    const endInput = asElement(
      document.getElementById('segment-segment-1-end'),
      HTMLInputElement,
    )
    await waitFor(() => {
      expect(endInput.value).toBe('00:35.000')
    })

    expect(onUpdate).not.toHaveBeenCalled()

    fireEvent.pointerUp(sliderTrack, { clientX: 35, pointerId: 1 })

    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledTimes(1)
    })
    expect(onUpdate).toHaveBeenCalledWith({
      end: 35,
      id: 'segment-1',
      start: 10,
    })
  })

  it('follows the pointer unsnapped and snaps to a frame on release', async () => {
    const { onUpdate } = renderSlider(createSegment(), {
      frameStepSeconds: 0.5,
    })
    const sliderTrack = trackOf100px()

    fireEvent.pointerDown(getEndHandle(), { clientX: 20, pointerId: 1 })
    fireEvent.pointerMove(sliderTrack, { clientX: 35.3, pointerId: 1 })
    await waitFor(() => {
      expect(getEndInput().value).toBe('00:35.300')
    })

    fireEvent.pointerUp(sliderTrack, { clientX: 35.3, pointerId: 1 })
    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith({
        end: 35.5,
        id: 'segment-1',
        start: 10,
      })
    })
  })

  it('commits a start drag when the stored end runs past the runtime', async () => {
    const { onUpdate } = renderSlider(
      createSegment({ startSeconds: 90, endSeconds: 100.4 }),
    )
    const sliderTrack = trackOf100px()
    const startHandle = screen.getByRole('slider', { name: /start handle/i })

    fireEvent.pointerDown(startHandle, { clientX: 90, pointerId: 1 })
    fireEvent.pointerMove(sliderTrack, { clientX: 80, pointerId: 1 })
    fireEvent.pointerUp(sliderTrack, { clientX: 80, pointerId: 1 })

    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith({
        end: 100.4,
        id: 'segment-1',
        start: 80,
      })
    })
  })

  it('leaves the end alone while the runtime is unknown', async () => {
    const { onUpdate } = renderSlider(createSegment(), { runtimeSeconds: 0 })
    const sliderTrack = trackOf100px()

    fireEvent.keyDown(getEndHandle(), { key: 'End' })
    fireEvent.blur(getEndHandle())
    fireEvent.pointerDown(getEndHandle(), { clientX: 20, pointerId: 1 })
    fireEvent.pointerMove(sliderTrack, { clientX: 35, pointerId: 1 })
    fireEvent.pointerUp(sliderTrack, { clientX: 35, pointerId: 1 })

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(getEndInput().value).toBe('00:20.000')
    expect(onUpdate).not.toHaveBeenCalled()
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
