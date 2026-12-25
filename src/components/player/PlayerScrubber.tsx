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
const HOVER_TIME_EPSILON_SECONDS = 0.05
const HOVER_POSITION_EPSILON_PX = 1

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function TrickplayPreview({ position }: { position: TrickplayPosition }) {
  return (
    <div
      className="rounded-lg overflow-clip ring-1 ring-foreground/5 shadow-2xl mbe-1 bg-black"
      style={{
        width: position.thumbnailWidth,
        height: position.thumbnailHeight,
      }}
    >
      <div
        style={{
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

/** A scrubber coordinate: the seek time and its pixel offset. */
interface ScrubberPosition {
  time: number
  position: number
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
  onHover,
  onLeave,
  onSeek,
}: {
  markers: Array<ChapterMarker>
  onHover: (marker: ChapterMarker) => void
  onLeave: () => void
  onSeek: (time: number) => void
}) {
  return (
    <>
      {markers.map((marker, index) => (
        <button
          key={`chapter-${marker.time}-${marker.position}-${marker.name}`}
          type="button"
          className="absolute inset-bs-1/2 w-1 h-3 rounded-sm bg-current/80 shadow-sm pointer-events-auto cursor-pointer transition-colors motion-safe:transition-[height,background-color] hover:h-4 hover:bg-current motion-safe:active:scale-97 z-10"
          style={{
            left: `${marker.position}%`,
            transform: 'translate(-50%, -50%)',
          }}
          aria-label={marker.name || `Chapter ${index + 1}`}
          onPointerEnter={() => onHover(marker)}
          onPointerLeave={onLeave}
          // A scrub started here would seek twice: on release and on click.
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onSeek(marker.time)
          }}
          title={marker.name || `Chapter ${index + 1}`}
        />
      ))}
    </>
  )
}

function ChapterTooltip({
  chapter,
}: {
  chapter: { name: string; position: number } | null
}) {
  if (!chapter) return null
  return (
    <div
      className="absolute -inset-bs-8 max-w-xs truncate rounded-full px-2.5 py-1 ring-1 ring-foreground/5 shadow-2xl bg-popover text-popover-foreground text-xs pointer-events-none z-20"
      style={{
        left: `${chapter.position}%`,
        transform: 'translateX(-50%)',
      }}
    >
      {chapter.name}
    </div>
  )
}

function HoverTimePreview({
  hoverTime,
  hoverIndicatorStyle,
  trickplayPosition,
}: {
  hoverTime: number | null
  hoverIndicatorStyle: React.CSSProperties
  trickplayPosition: TrickplayPosition | null
}) {
  if (hoverTime === null) return null
  return (
    <div
      className="absolute inset-be-full mbe-2 flex flex-col items-center pointer-events-none z-30"
      style={hoverIndicatorStyle}
    >
      {trickplayPosition && <TrickplayPreview position={trickplayPosition} />}
      <div className="rounded-full px-2.5 py-1 ring-1 ring-foreground/5 shadow-2xl bg-popover text-popover-foreground text-xs whitespace-nowrap tabular-nums">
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

function useScrubberInteraction({
  safeDuration,
  safeCurrentTime,
  onSeek,
  onScrub,
  setHoverTime,
  setHoverPosition,
}: {
  safeDuration: number
  safeCurrentTime: number
  onSeek: (time: number) => void
  /** Follows a drag, whose seek waits for its release. */
  onScrub?: (time: number) => void
  setHoverTime: React.Dispatch<React.SetStateAction<number | null>>
  setHoverPosition: React.Dispatch<React.SetStateAction<number>>
}) {
  const scrubberRef = React.useRef<HTMLDivElement>(null)
  // Drag position, null when idle. Committed as the seek on release.
  const pendingScrubTimeRef = React.useRef<number | null>(null)
  const [scrubTime, setScrubTime] = React.useState<number | null>(null)
  const scrubberRectRef = React.useRef<DOMRect | null>(null)
  const lastHoverTimeRef = React.useRef<number | null>(null)
  const lastHoverPositionRef = React.useRef<number | null>(null)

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

  const getPositionFromClientX = (clientX: number): ScrubberPosition => {
    if (safeDuration <= 0) {
      return { time: 0, position: 0 }
    }

    const rect = scrubberRectRef.current ?? refreshScrubberRect()
    if (!rect || rect.width <= 0) {
      return { time: 0, position: 0 }
    }

    const x = Math.max(0, Math.min(clientX - rect.left, rect.width))
    const time = (x / rect.width) * safeDuration
    return { time, position: x }
  }

  // Called from pointer events, which browsers already coalesce to one per
  // frame, so the hover state and the drag's scrubTime share one commit.
  const updateHover = (time: number, position: number) => {
    if (
      lastHoverTimeRef.current === null ||
      Math.abs(time - lastHoverTimeRef.current) >= HOVER_TIME_EPSILON_SECONDS
    ) {
      lastHoverTimeRef.current = time
      setHoverTime(time)
    }

    if (
      lastHoverPositionRef.current === null ||
      Math.abs(position - lastHoverPositionRef.current) >=
        HOVER_POSITION_EPSILON_PX
    ) {
      lastHoverPositionRef.current = position
      setHoverPosition(position)
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    // Capture on the track, which outlives any child that unmounts mid-drag.
    e.currentTarget.setPointerCapture(e.pointerId)
    refreshScrubberRect()
    const { time, position } = getPositionFromClientX(e.clientX)
    pendingScrubTimeRef.current = time
    setScrubTime(time)
    updateHover(time, position)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!e.isPrimary) return
    const { time, position } = getPositionFromClientX(e.clientX)
    updateHover(time, position)

    if (pendingScrubTimeRef.current !== null) {
      pendingScrubTimeRef.current = time
      setScrubTime(time)
      onScrub?.(time)
    }
  }

  // Also handles pointercancel, so an interrupted touch drag still seeks to
  // where the thumb was instead of silently dropping it.
  const handlePointerUp = (e: React.PointerEvent) => {
    if (!e.isPrimary) return
    scrubberRectRef.current = null
    const finalTime = pendingScrubTimeRef.current
    if (finalTime === null) return
    pendingScrubTimeRef.current = null
    setScrubTime(null)
    onSeek(finalTime)
  }

  const handlePointerLeave = () => {
    scrubberRectRef.current = null
    lastHoverTimeRef.current = null
    lastHoverPositionRef.current = null
    setHoverTime(null)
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
  /** Shows the frames a drag passes, for media without trickplay images. */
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
  const [hoverTime, setHoverTime] = React.useState<number | null>(null)
  const [hoverPosition, setHoverPosition] = React.useState(0)
  const [hoveredChapter, setHoveredChapter] = React.useState<{
    name: string
    position: number
  } | null>(null)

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
    onSeek,
    onScrub: trickplayInfo ? undefined : onPreview,
    setHoverTime,
    setHoverPosition,
  })

  // While dragging, the thumb tracks the pointer, not the advancing playhead.
  const displayTime = scrubTime ?? safeCurrentTime
  const progress = safeDuration > 0 ? (displayTime / safeDuration) * 100 : 0
  const bufferedProgress =
    safeDuration > 0 ? (safeBuffered / safeDuration) * 100 : 0

  const handleChapterHover = (marker: ChapterMarker) => {
    setHoveredChapter({ name: marker.name, position: marker.position })
    setHoverTime(null)
  }

  const progressStyle = {
    width: `${progress}%`,
  }

  const thumbStyle = {
    left: `${progress}%`,
    transform: 'translate(-50%, -50%)',
  }

  const bufferedStyle = { width: `${bufferedProgress}%` }

  const hoverIndicatorStyle = {
    left: hoverPosition,
    transform: 'translateX(-50%)',
  }

  const chapterMarkers = getChapterMarkers(chapters, safeDuration)
  const segmentRegions = getSegmentRegions(segments, safeDuration)

  return (
    // In line with the tracks of the segments where they are below.
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-(--spacing-track-inset) side:px-0 short:flex-nowrap">
      <span className="order-1 min-w-(--spacing-time-display) text-xs font-medium tabular-nums opacity-80">
        {formatTime(safeCurrentTime)}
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
          aria-valuetext={t('accessibility.player.videoProgress', {
            current: formatTime(safeCurrentTime),
            total: formatTime(safeDuration),
            defaultValue: '{{current}} of {{total}}',
          })}
        />
        <ScrubberTrack
          bufferedStyle={bufferedStyle}
          progressStyle={progressStyle}
          segmentRegions={segmentRegions}
        />

        <ScrubberChapterMarkers
          markers={chapterMarkers}
          onHover={handleChapterHover}
          onLeave={() => setHoveredChapter(null)}
          onSeek={onSeek}
        />

        <ChapterTooltip chapter={hoveredChapter} />

        <div
          className={cn(
            'absolute inset-bs-0 w-0.5 h-full bg-current/50 pointer-events-none transition-opacity',
            hoverTime !== null ? 'opacity-100' : 'opacity-0',
          )}
          style={hoverIndicatorStyle}
        />

        <ScrubberThumb thumbStyle={thumbStyle} />

        <HoverTimePreview
          hoverTime={hoverTime}
          hoverIndicatorStyle={hoverIndicatorStyle}
          trickplayPosition={trickplayPosition}
        />
      </div>

      <span className="order-1 min-w-(--spacing-time-display) text-end text-xs font-medium tabular-nums opacity-80">
        {formatTime(safeDuration)}
      </span>
    </div>
  )
}
