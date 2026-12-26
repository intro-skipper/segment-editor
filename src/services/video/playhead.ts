import type { Segment } from '@/types/segment'
import {
  buildSegmentTimeIndex,
  findActiveSegmentRange,
  getSegmentSkipTargetEndSeconds,
} from '@/services/video/segment-skip'
import { useAppStore } from '@/stores/app-store'
import {
  getFrameStepTargetTime,
  getSkipStepSeconds,
} from '@/lib/player-timing-utils'
import { shownFrameStart, snapToFrame } from '@/lib/time-utils'

const PUBLISH_INTERVAL_MS = 120

/**
 * How far past the asked position a seek aims. Browsers cut a position to
 * microseconds and containers round frame times, MKV to the millisecond, so
 * a seek to the exact start of a frame can show the frame before it.
 */
const SEEK_LEAD_SECONDS = 0.001

/** The parts of the video element the playhead reads and seeks; `HTMLVideoElement` satisfies it. */
export interface PlayheadMedia {
  currentTime: number
  readonly duration: number
  readonly paused: boolean
  readonly seeking: boolean
  readonly buffered: {
    readonly length: number
    end: (index: number) => number
  }
  addEventListener: (
    type: string,
    listener: () => void,
    options?: { signal?: AbortSignal },
  ) => void
}

/** The published position, replaced at most every 120 ms and at once on a seek. */
export interface PlayheadTimeline {
  currentTime: number
  duration: number
  /** End of the last buffered range. */
  buffered: number
}

/**
 * Where playback stands on the timeline: publishes the position for the
 * scrubber, seeks, steps and skips, and tracks segment skipping in the app's
 * skip mode. The engine owns one and connects it with itself.
 */
export class Playhead {
  /** The frame length of the loaded source; the engine sets it per load. */
  frameStepSeconds = 0

  private timeline: PlayheadTimeline = {
    currentTime: 0,
    duration: 0,
    buffered: 0,
  }
  private readonly listeners = new Set<() => void>()
  private publishTimer: ReturnType<typeof setTimeout> | null = null
  private lastPublishAt = 0
  private segments = buildSegmentTimeIndex(undefined)
  private activeSegmentId: string | null = null
  private autoSkippedSegmentId: string | null = null
  /** The segment entered in button mode, as it was then. */
  private offer: Segment | null = null
  private playbackReady = false
  /** The position to seek to once the running seek ends; already the published one. */
  private nextPreview: number | null = null

  constructor(
    private readonly media: { readonly current: PlayheadMedia | null },
    /** The position to restore once the loading source can play; it stands in for the element's. */
    private readonly carry: { readonly current: { time: number } | null },
  ) {}

  /** One listener set for both the timeline and the skip offer. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getTimeline = (): PlayheadTimeline => this.timeline

  /**
   * The segment the skip button offers: button mode only, never while
   * playback loads or fails, and as the latest segments describe it.
   */
  getSkipOffer = (): Segment | null => {
    const offer = this.offer
    if (!offer || !this.playbackReady) return null
    return this.segments.rangeById.get(offer.id)?.segment ?? null
  }

  /** The live position; where a seek leads or left the element, the position it asked for. */
  getCurrentTime = (): number => {
    if (this.carry.current) return this.carry.current.time
    if (this.nextPreview !== null) return this.nextPreview
    const time = this.media.current?.currentTime ?? 0
    const { currentTime } = this.timeline
    const isAtSeek = Math.abs(time - SEEK_LEAD_SECONDS - currentTime) < 1e-5
    return isAtSeek ? currentTime : time
  }

  /** The start of the frame on screen, for timestamps. */
  getSnappedTime = (): number =>
    shownFrameStart(this.getCurrentTime(), this.frameStepSeconds)

  seek = (seconds: number): void => {
    const media = this.media.current
    if (!media) return

    this.nextPreview = null
    this.clearPublishTimer()
    if (this.carry.current) this.carry.current.time = seconds
    media.currentTime = seconds + SEEK_LEAD_SECONDS
    this.lastPublishAt = performance.now()
    this.publish({ currentTime: seconds })
  }

  /**
   * Follows a boundary being moved, or a held key, with the paused video. Seeks
   * run one at a time, so the newest position shows instead of none. The last
   * one does not wait for a frame nobody needs.
   */
  preview = (seconds: number, isLast = false): void => {
    const media = this.media.current
    if (!media?.paused) return
    if (isLast || !media.seeking) {
      this.seek(seconds)
      return
    }
    this.nextPreview = seconds
    this.publishSoon()
  }

  stepFrame = (direction: -1 | 1): void => {
    const target = getFrameStepTargetTime(
      this.getCurrentTime(),
      direction,
      this.frameStepSeconds,
      this.timeline.duration || Infinity,
    )
    // A held key steps faster than the video seeks.
    if (this.media.current?.paused) this.preview(target)
    else this.seek(target)
  }

  /** Moves by the skip size at `skipTimeIndex`, snapped, within [0, duration]. */
  skip = (direction: -1 | 1, skipTimeIndex: number): void => {
    const step = getSkipStepSeconds(skipTimeIndex, this.frameStepSeconds)
    const target = snapToFrame(
      this.getSnappedTime() + direction * step,
      this.frameStepSeconds,
    )
    this.seek(
      direction > 0
        ? Math.min(target, this.timeline.duration || Infinity)
        : Math.max(target, 0),
    )
  }

  /** Seeks past `segment` and withdraws its offer. */
  skipSegment = (segment: Segment): void => {
    const range = this.segments.rangeById.get(segment.id)
    const targetEndSeconds = getSegmentSkipTargetEndSeconds(segment, range)
    if (targetEndSeconds === null) return
    this.seek(targetEndSeconds)
    this.activeSegmentId = null
    this.autoSkippedSegmentId = null
    this.setOffer(null)
  }

  setSegments(segments: ReadonlyArray<Segment> | undefined): void {
    this.segments = buildSegmentTimeIndex(segments)
    if (this.offer) this.notify()
  }

  /** Follows the element and the skip mode; the returned cleanup stops both. */
  connect(): () => void {
    const controller = new AbortController()
    const { signal } = controller
    const media = this.media.current
    media?.addEventListener('timeupdate', this.handleTimeUpdate, { signal })
    media?.addEventListener('durationchange', this.handleDurationChange, {
      signal,
    })
    media?.addEventListener('progress', this.handleProgress, { signal })
    media?.addEventListener('seeked', this.handleSeeked, { signal })
    media?.addEventListener('emptied', this.handleEmptied, { signal })

    const unsubscribe = useAppStore.subscribe((state, previous) => {
      if (
        state.segmentSkipMode !== previous.segmentSkipMode ||
        state.segmentSkipModeRevision !== previous.segmentSkipModeRevision
      ) {
        this.rearm()
      }
    })

    return () => {
      controller.abort()
      unsubscribe()
      this.clearPublishTimer()
      this.nextPreview = null
    }
  }

  /** Starts a new item at zero. */
  reset(): void {
    this.nextPreview = null
    this.publish({ currentTime: 0, duration: 0, buffered: 0 })
  }

  setPlaybackReady(ready: boolean): void {
    if (ready === this.playbackReady) return
    this.playbackReady = ready
    if (this.offer) this.notify()
  }

  private readonly handleTimeUpdate = () => {
    if (!this.media.current) return
    this.trackSegments(this.getCurrentTime())
    this.publishSoon()
  }

  /** Publishes the live position, now or once the interval has passed. */
  private publishSoon() {
    if (this.publishTimer !== null) return
    const now = performance.now()
    const elapsed = now - this.lastPublishAt
    if (elapsed >= PUBLISH_INTERVAL_MS) {
      this.lastPublishAt = now
      this.publish({ currentTime: this.getCurrentTime() })
      return
    }

    this.publishTimer = setTimeout(() => {
      this.publishTimer = null
      if (!this.media.current) return
      this.lastPublishAt = performance.now()
      this.publish({ currentTime: this.getCurrentTime() })
    }, PUBLISH_INTERVAL_MS - elapsed)
  }

  private readonly handleSeeked = () => {
    // Also once playback has started, which must go on from there.
    if (this.nextPreview !== null) this.seek(this.nextPreview)
  }

  private readonly handleEmptied = () => {
    // A load cancels the running seek, so its 'seeked' never comes.
    this.nextPreview = null
  }

  private readonly handleDurationChange = () => {
    const media = this.media.current
    if (media) this.publish({ duration: media.duration })
  }

  private readonly handleProgress = () => {
    const buffered = this.media.current?.buffered
    if (buffered?.length) {
      this.publish({ buffered: buffered.end(buffered.length - 1) })
    }
  }

  /**
   * Offers (button mode) or skips (skip mode) each segment once as playback
   * enters it. While paused it does neither, so a frame can be looked at.
   */
  private trackSegments(time: number) {
    const mode = useAppStore.getState().segmentSkipMode
    const { ranges } = this.segments
    const isPaused = this.media.current?.paused
    if (mode === 'disabled' || ranges.length === 0 || isPaused) {
      if (this.activeSegmentId !== null) this.rearm()
      return
    }

    const range = findActiveSegmentRange(ranges, time)
    const id = range?.segment.id ?? null
    if (id !== this.activeSegmentId) {
      this.activeSegmentId = id
      if (!range) this.autoSkippedSegmentId = null
      if (mode === 'button') this.setOffer(range?.segment ?? null)
    }

    if (mode === 'skip' && range && this.autoSkippedSegmentId !== id) {
      this.autoSkippedSegmentId = id
      this.seek(range.endSeconds)
    }
  }

  private rearm() {
    this.activeSegmentId = null
    this.autoSkippedSegmentId = null
    this.setOffer(null)
  }

  private setOffer(segment: Segment | null) {
    if (segment === this.offer) return
    this.offer = segment
    this.notify()
  }

  private clearPublishTimer() {
    if (this.publishTimer === null) return
    clearTimeout(this.publishTimer)
    this.publishTimer = null
  }

  private publish(changes: Partial<PlayheadTimeline>) {
    const next = { ...this.timeline, ...changes }
    if (
      Object.is(next.currentTime, this.timeline.currentTime) &&
      Object.is(next.duration, this.timeline.duration) &&
      Object.is(next.buffered, this.timeline.buffered)
    ) {
      return
    }
    this.timeline = next
    this.notify()
  }

  private notify() {
    for (const listener of this.listeners) listener()
  }
}
