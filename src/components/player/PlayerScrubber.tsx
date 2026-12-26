import * as React from 'react'
import { useTranslation } from 'react-i18next'

import type { ChapterInfo } from '@/types/jellyfin'
import type { Segment } from '@/types/segment'
import type { TrickplayData, TrickplayPosition } from '@/lib/trickplay-utils'
import type { SegmentRegion } from '@/lib/segment-utils'
import { cn } from '@/lib/utils'
import { formatTime, ticksToSeconds } from '@/lib/time-utils'
import { handleRangeKeyboard } from '@/lib/range-keyboard'
import { getSegmentRegions } from '@/lib/segment-utils'
import {
  getBestTrickplayInfo,
  getTrickplayPosition,
} from '@/lib/trickplay-utils'
import { useApiStore } from '@/stores/api-store'

const SCRUBBER_STEP_FINE = 5
const SCRUBBER_STEP_COARSE = 10
/** A press this close to a chapter's mark goes to the start of the chapter. */
const CHAPTER_SNAP_PX = 2
/** A press moved less than this is not a drag. */
const DRAG_THRESHOLD_PX = 3

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function TrickplayPreview({
  position,
  scale,
}: {
  position: TrickplayPosition
  scale: number
}) {
  return (
    <div
      className="rounded-lg overflow-clip ring-1 ring-foreground/5 shadow-2xl mbe-1 bg-black"
      style={{
        width: position.thumbnailWidth * scale,
        height: position.thumbnailHeight * scale,
      }}
    >
      <div
        className="origin-top-left"
        style={{
          transform: `scale(${scale})`,
          width: position.thumbnailWidth,
          height: position.thumbnailHeight,
          backgroundImage: `url(${position.tileUrl})`,
          backgroundPosition: `-${position.offsetX}px -${position.offsetY}px`,
          backgroundRepeat: 'no-repeat',
        }}
      />
    </div>
  )
}

interface ChapterMarker {
  name: string
  position: number
  time: number
}

function getChapterMarkers(
  chapters: Array<ChapterInfo> | null | undefined,
  duration: number,
): Array<ChapterMarker> {
  if (!chapters || chapters.length === 0 || duration <= 0) return []

  const markers: Array<ChapterMarker> = []
  for (const chapter of chapters) {
    const positionSeconds = ticksToSeconds(chapter.StartPositionTicks)
    const percentage = (positionSeconds / duration) * 100
    if (percentage >= 0 && percentage <= 100) {
      markers.push({
        name: chapter.Name || '',
        position: percentage,
        time: positionSeconds,
      })
    }
  }
  return markers
}

function ScrubberTrack({
  bufferedStyle,
  progressStyle,
  segmentRegions,
}: {
  bufferedStyle: React.CSSProperties
  progressStyle: React.CSSProperties
  segmentRegions: Array<SegmentRegion>
}) {
  return (
    <div className="absolute inset-0 rounded-full overflow-clip bg-primary/20">
      <div
        className="absolute inset-y-0 left-0 bg-muted-foreground/30 rounded-full"
        style={bufferedStyle}
      />
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-primary"
        style={progressStyle}
      />
      {/* Segment overlays render above the progress fill so the played portion never splits them */}
      {segmentRegions.map((region) => (
        <div
          key={region.id}
          className="absolute inset-y-0 opacity-80"
          style={{
            left: `${region.start}%`,
            width: `${region.width}%`,
            backgroundColor: region.color,
          }}
          title={region.type}
        />
      ))}
    </div>
  )
}

function ScrubberChapterMarkers({
  markers,
}: {
  markers: Array<ChapterMarker>
}) {
  return markers.map((marker) => (
    <span
      key={`chapter-${marker.time}-${marker.position}-${marker.name}`}
      aria-hidden="true"
      className="absolute inset-bs-1/2 h-3 w-1 rounded-sm bg-current/80 shadow-sm pointer-events-none"
      style={{
        left: `${marker.position}%`,
        transform: 'translate(-50%, -50%)',
      }}
    />
  ))
}

/** The time under the pointer with its chapter and image, kept within the ends of the track. */
function HoverTimePreview({
  hoverTime,
  trackWidth,
  percent,
  chapterName,
  trickplayPosition,
}: {
  hoverTime: number
  trackWidth: number
  percent: number
  chapterName: string | undefined
  trickplayPosition: TrickplayPosition | null
}) {
  const thumbnailWidth = trickplayPosition?.thumbnailWidth ?? 0
  // Leaves half of the picture to be seen, unless that makes it tiny.
  const imageWidth = Math.min(
    thumbnailWidth,
    trackWidth,
    Math.max(trackWidth / 2, 160),
  )
  return (
    <div className="absolute inset-x-0 inset-be-full mbe-2 pointer-events-none z-30">
      {trickplayPosition && (
        <div
          style={{
            marginLeft: `clamp(0px, ${percent}% - ${imageWidth / 2}px, 100% - ${imageWidth}px)`,
          }}
        >
          <TrickplayPreview
            position={trickplayPosition}
            scale={imageWidth / thumbnailWidth}
          />
        </div>
      )}
      <div
        className="relative flex w-fit max-w-full gap-2 rounded-full px-2.5 py-1 ring-1 ring-foreground/5 shadow-2xl bg-popover text-popover-foreground text-xs whitespace-nowrap tabular-nums"
        style={{ left: `${percent}%`, transform: `translateX(-${percent}%)` }}
      >
        {chapterName && <span className="truncate">{chapterName}</span>}
        {formatTime(hoverTime)}
      </div>
    </div>
  )
}

function ScrubberThumb({ thumbStyle }: { thumbStyle: React.CSSProperties }) {
  return (
    <div
      className="absolute inset-bs-1/2 size-4 rounded-full shadow-md ring-2 ring-background motion-safe:transition-transform ease-(--ease-out-expo) group-hover:scale-110 bg-primary"
      style={thumbStyle}
    />
  )
}

/** The time under the pointer, and how wide the track is. */
interface ScrubberHover {
  time: number
  trackWidth: number
}

function useScrubberInteraction({
  safeDuration,
  safeCurrentTime,
  chapterMarkers,
  onSeek,
  onScrub,
  setHover,
}: {
  safeDuration: number
  safeCurrentTime: number
  chapterMarkers: Array<ChapterMarker>
  onSeek: (time: number) => void
  /** Follows a drag, whose seek waits for its release. */
  onScrub?: (time: number) => void
  setHover: React.Dispatch<React.SetStateAction<ScrubberHover | null>>
}) {
  const scrubberRef = React.useRef<HTMLDivElement>(null)
  // Drag position, null when idle. Committed as the seek on release.
  const pendingScrubTimeRef = React.useRef<number | null>(null)
  /** Where a press began, until it moves enough to be a drag. */
  const pressXRef = React.useRef<number | null>(null)
  const [scrubTime, setScrubTime] = React.useState<number | null>(null)
  const scrubberRectRef = React.useRef<DOMRect | null>(null)

  const refreshScrubberRect = () => {
    const scrubber = scrubberRef.current
    if (!scrubber) {
      scrubberRectRef.current = null
      return null
    }

    const rect = scrubber.getBoundingClientRect()
    scrubberRectRef.current = rect
    return rect
  }

  const getHover = (clientX: number, isDrag: boolean): ScrubberHover => {
    const rect = scrubberRectRef.current ?? refreshScrubberRect()
    if (!rect || rect.width <= 0 || safeDuration <= 0)
      return { time: 0, trackWidth: 0 }

    const x = Math.max(0, Math.min(clientX - rect.left, rect.width))
    const chapter = isDrag
      ? undefined
      : chapterMarkers.find(
          ({ position }) =>
            Math.abs((position / 100) * rect.width - x) <= CHAPTER_SNAP_PX,
        )
    return {
      time: chapter?.time ?? (x / rect.width) * safeDuration,
      trackWidth: rect.width,
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    // Capture on the track, which outlives any child that unmounts mid-drag.
    e.currentTarget.setPointerCapture(e.pointerId)
    refreshScrubberRect()
    pressXRef.current = e.clientX
    const hover = getHover(e.clientX, false)
    pendingScrubTimeRef.current = hover.time
    setScrubTime(hover.time)
    setHover(hover)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!e.isPrimary) return
    const pressX = pressXRef.current
    if (pressX !== null) {
      if (Math.abs(e.clientX - pressX) < DRAG_THRESHOLD_PX) return
      pressXRef.current = null
    }
    const isDrag = pendingScrubTimeRef.current !== null
    const hover = getHover(e.clientX, isDrag)
    setHover(hover)

    if (isDrag) {
      pendingScrubTimeRef.current = hover.time
      setScrubTime(hover.time)
      onScrub?.(hover.time)
    }
  }

  // Also handles pointercancel, so an interrupted touch drag still seeks to
  // where the thumb was instead of silently dropping it.
  const handlePointerUp = (e: React.PointerEvent) => {
    if (!e.isPrimary) return
    scrubberRectRef.current = null
    pressXRef.current = null
    const finalTime = pendingScrubTimeRef.current
    if (finalTime === null) return
    pendingScrubTimeRef.current = null
    setScrubTime(null)
    onSeek(finalTime)
  }

  const handlePointerLeave = () => {
    scrubberRectRef.current = null
    setHover(null)
  }

  React.useEffect(() => {
    const scrubber = scrubberRef.current
    if (!scrubber) return

    const handler = () => {
      scrubberRectRef.current = null
    }

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handler) : null

    resizeObserver?.observe(scrubber)
    window.addEventListener('scroll', handler, { passive: true })

    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('scroll', handler)
    }
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (safeDuration <= 0) return

    if (chapterMarkers.length > 0 && /^Page(Up|Down)$/.test(e.key)) {
      e.preventDefault()
      const current = chapterMarkers.findLast(
        ({ time }) => time <= safeCurrentTime,
      )
      // The second lets repeated presses go on back while it plays.
      const isAtStart = current && safeCurrentTime - current.time <= 1
      const before = isAtStart ? current.time : safeCurrentTime
      const chapter =
        e.key === 'PageUp'
          ? chapterMarkers.find(({ time }) => time > safeCurrentTime)
          : chapterMarkers.findLast(({ time }) => time < before)
      if (chapter) onSeek(chapter.time)
      return
    }

    const result = handleRangeKeyboard(e.key, e.shiftKey, {
      min: 0,
      max: safeDuration,
      value: safeCurrentTime,
      stepFine: SCRUBBER_STEP_FINE,
      stepCoarse: SCRUBBER_STEP_COARSE,
    })

    if (result.handled) {
      e.preventDefault()
      onSeek(result.newValue)
    }
  }

  return {
    scrubberRef,
    scrubTime,
    refreshScrubberRect,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerLeave,
    handleKeyDown,
  }
}

interface PlayerScrubberProps {
  currentTime: number
  duration: number
  buffered?: number
  chapters?: Array<ChapterInfo> | null
  segments?: Array<Segment>
  onSeek: (time: number) => void
  /** Shows the frames a drag passes. */
  onPreview?: (time: number) => void
  /** Item ID for trickplay URL construction */
  itemId?: string
  /** Trickplay data from BaseItemDto.Trickplay */
  trickplay?: TrickplayData | null
}

const selectServerAddress = (s: { serverAddress: string }) => s.serverAddress
const selectApiKey = (s: { apiKey: string | undefined }) => s.apiKey

export function PlayerScrubber({
  currentTime,
  duration,
  buffered = 0,
  chapters,
  segments,
  onSeek,
  onPreview,
  itemId,
  trickplay,
}: PlayerScrubberProps) {
  const { t } = useTranslation()
  const serverAddress = useApiStore(selectServerAddress)
  const apiKey = useApiStore(selectApiKey)
  const [hover, setHover] = React.useState<ScrubberHover | null>(null)
  const hoverTime = hover?.time ?? null

  const trickplayInfo = getBestTrickplayInfo(trickplay)

  const previewTime = hoverTime === null ? null : Math.round(hoverTime * 4) / 4

  const trickplayPosition = (() => {
    if (!trickplayInfo || !itemId || previewTime === null) return null
    return getTrickplayPosition(
      previewTime,
      trickplayInfo.info,
      itemId,
      trickplayInfo.mediaSourceId,
      serverAddress,
      apiKey,
    )
  })()

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0
  const safeCurrentTime = Number.isFinite(currentTime)
    ? clamp(currentTime, 0, safeDuration)
    : 0
  const safeBuffered = Number.isFinite(buffered)
    ? clamp(buffered, 0, safeDuration)
    : 0
  const rangeMax = Math.round(safeDuration)
  const chapterMarkers = getChapterMarkers(chapters, safeDuration)
  const chapterName = chapterMarkers.findLast(
    ({ time }) => time <= safeCurrentTime,
  )?.name
  const rangeValue = clamp(Math.round(safeCurrentTime), 0, rangeMax)

  const {
    scrubberRef,
    scrubTime,
    refreshScrubberRect,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerLeave,
    handleKeyDown,
  } = useScrubberInteraction({
    safeDuration,
    safeCurrentTime,
    chapterMarkers,
    onSeek,
    onScrub: onPreview,
    setHover,
  })

  // While dragging, the thumb tracks the pointer, not the advancing playhead.
  const displayTime = scrubTime ?? safeCurrentTime
  const progress = safeDuration > 0 ? (displayTime / safeDuration) * 100 : 0
  const bufferedProgress =
    safeDuration > 0 ? (safeBuffered / safeDuration) * 100 : 0

  const progressStyle = {
    width: `${progress}%`,
  }

  const thumbStyle = {
    left: `${progress}%`,
    transform: 'translate(-50%, -50%)',
  }

  const bufferedStyle = { width: `${bufferedProgress}%` }

  const hoverPercent =
    hoverTime !== null && safeDuration > 0
      ? (hoverTime / safeDuration) * 100
      : 0
  const hoverIndicatorStyle = {
    left: `${hoverPercent}%`,
    transform: 'translateX(-50%)',
  }

  const segmentRegions = getSegmentRegions(segments, safeDuration)

  return (
    // In line with the tracks of the segments where they are below.
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-(--spacing-track-inset) side:px-0 short:flex-nowrap">
      <span className="order-1 min-w-(--spacing-time-display) text-sm font-semibold tabular-nums">
        {formatTime(displayTime)}
      </span>

      {/* The ::before reaches past the thin track, so a press near it counts. */}
      <div
        ref={scrubberRef}
        className="group relative h-2 basis-full cursor-pointer touch-none rounded-full before:absolute before:inset-x-0 before:-inset-y-3 pointer-coarse:before:-inset-y-4.5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 short:order-1 short:flex-1 pointer-coarse:my-3 forced-color-adjust-none"
        style={{ contain: 'layout style', touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onPointerEnter={refreshScrubberRect}
      >
        <input
          type="range"
          min={0}
          max={rangeMax}
          value={rangeValue}
          onChange={(event) => onSeek(Number(event.currentTarget.value))}
          onKeyDown={handleKeyDown}
          className="sr-only"
          aria-label={t('accessibility.player.progressLabel', 'Video progress')}
          aria-valuetext={[
            t('accessibility.player.videoProgress', {
              current: formatTime(safeCurrentTime),
              total: formatTime(safeDuration),
              defaultValue: '{{current}} of {{total}}',
            }),
            chapterName,
          ]
            .filter(Boolean)
            .join(', ')}
          aria-keyshortcuts={
            chapterMarkers.length > 0 ? 'PageUp PageDown' : undefined
          }
        />
        <ScrubberTrack
          bufferedStyle={bufferedStyle}
          progressStyle={progressStyle}
          segmentRegions={segmentRegions}
        />

        <ScrubberChapterMarkers markers={chapterMarkers} />

        <div
          className={cn(
            'absolute inset-bs-0 w-0.5 h-full bg-current/50 pointer-events-none transition-opacity',
            hoverTime !== null ? 'opacity-100' : 'opacity-0',
          )}
          style={hoverIndicatorStyle}
        />

        <ScrubberThumb thumbStyle={thumbStyle} />

        {hover && (
          <HoverTimePreview
            hoverTime={hover.time}
            trackWidth={hover.trackWidth}
            percent={hoverPercent}
            chapterName={
              chapterMarkers.findLast(({ time }) => time <= hover.time)?.name
            }
            trickplayPosition={trickplayPosition}
          />
        )}
      </div>

      <span className="order-1 min-w-(--spacing-time-display) text-end text-xs font-medium tabular-nums opacity-80">
        {formatTime(safeDuration)}
      </span>
    </div>
  )
}
