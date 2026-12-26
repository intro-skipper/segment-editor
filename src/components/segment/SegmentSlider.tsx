import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  ChevronDown,
  Crosshair,
  Eye,
  MoreHorizontal,
  Trash2,
} from 'lucide-react'

import type { MediaSegmentType } from '@/types/jellyfin'
import type { Segment, SegmentUpdate } from '@/types/segment'
import type { RangeRules, SegmentRange } from '@/lib/segment-range'
import { maxEndSeconds, placeRange, setBoundary } from '@/lib/segment-range'
import { afterPress } from '@/lib/after-press'
import {
  formatCompactTime,
  formatReadableTime,
  formatTime,
  snapToFrame,
} from '@/lib/time-utils'
import type { TimeTextError } from '@/lib/segment-time-text'
import { readTimeText } from '@/lib/segment-time-text'
import { getSegmentChipClass, getSegmentCssVar } from '@/lib/segment-utils'
import { segmentsToIntroSkipperClipboardText } from '@/services/plugins/intro-skipper'
import { showNotification } from '@/lib/notifications'
import type { Playhead } from '@/services/video/playhead'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SegmentTypeMenu } from '@/components/segment/SegmentTypeMenu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SEGMENT_CONFIG } from '@/lib/constants'
import { handleRangeKeyboard } from '@/lib/range-keyboard'

const { MIN_SEGMENT_GAP } = SEGMENT_CONFIG

type Boundary = keyof SegmentRange

/** How much time a track shows around its boundary. */
const TRACK_SECONDS = 30
const TICK_SECONDS = 5

/** Where `seconds` lies on a track that begins at `from`. */
const toTrackPercent = (seconds: number, from: number) =>
  ((seconds - from) / TRACK_SECONDS) * 100

function SegmentTypeChip({
  type,
  onSelect,
}: {
  type: MediaSegmentType
  onSelect?: (type: MediaSegmentType) => void
}) {
  const { t } = useTranslation()
  const label = t(`segmentType.${type}`, type)
  const className = cn(getSegmentChipClass(type), 'min-w-0 shrink')
  if (!onSelect) return <span className={className}>{label}</span>

  return (
    <SegmentTypeMenu
      onSelect={onSelect}
      render={
        <button
          type="button"
          aria-label={`${t('segment.type', 'Segment type')}: ${label}`}
          title={t('segment.type', 'Segment type')}
          className={cn(
            className,
            'cursor-pointer transition-opacity ease-(--ease-out-expo) hover:opacity-90 motion-safe:active:scale-97 aria-expanded:opacity-90 motion-safe:transition-[opacity,scale]',
          )}
        />
      }
    >
      <span className="truncate">{label}</span>
      <ChevronDown className="size-3 shrink-0 opacity-80" aria-hidden="true" />
    </SegmentTypeMenu>
  )
}

interface SegmentActionsProps {
  onCopy: () => void
  onCopyAllAsJson?: () => void
  isRuntimeKnown: boolean
  /** Moves a boundary to the beginning or end of the media. */
  onMoveToLimit: (boundary: Boundary) => void
  onDelete: () => void
}

function SegmentActions({
  onCopy,
  onCopyAllAsJson,
  isRuntimeKnown,
  onMoveToLimit,
  onDelete,
}: SegmentActionsProps) {
  const { t } = useTranslation()

  return (
    <div className="order-2 flex items-center gap-1 transition-opacity focus-within:opacity-100 sm:opacity-80 sm:group-hover:opacity-100 @4xl:order-4">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('editor.moreActions')}
            />
          }
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          <DropdownMenuItem onClick={() => onMoveToLimit('start')}>
            {t('editor.setStartToBeginning', 'Set start to beginning')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => onMoveToLimit('end')}
            disabled={!isRuntimeKnown}
          >
            {t('editor.setEndToDuration', 'Set end to duration')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onCopy}>
            {t('editor.copy', 'Copy')}
          </DropdownMenuItem>
          {onCopyAllAsJson && (
            <DropdownMenuItem onClick={onCopyAllAsJson}>
              {t('editor.copyAll', 'Copy all')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="destructive"
        size="icon-sm"
        onClick={onDelete}
        aria-label={t('accessibility.deleteSegment')}
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </Button>
    </div>
  )
}

interface BoundaryButtonsProps {
  boundary: Boundary
  /** Sets the boundary to the player's position. */
  onSetFromPlayer: (boundary: Boundary) => void
  onSeek: (boundary: Boundary) => void
}

/** The buttons of one boundary; takes no times, so a drag leaves it alone. */
function BoundaryButtons({
  boundary,
  onSetFromPlayer,
  onSeek,
}: BoundaryButtonsProps) {
  const { t } = useTranslation()
  const isStart = boundary === 'start'
  const fromPlayerLabel = isStart
    ? t('editor.setStartTime', 'Set start from player')
    : t('editor.setEndTime', 'Set end from player')
  const seekLabel = t(
    isStart ? 'accessibility.seekToStart' : 'accessibility.seekToEnd',
  )

  return (
    <>
      <Button
        variant="ghost-muted"
        size="icon-sm-label"
        onClick={() => onSetFromPlayer(boundary)}
        aria-label={fromPlayerLabel}
        title={`${fromPlayerLabel} (${isStart ? 'E' : 'F'})`}
      >
        <Crosshair className="size-4" aria-hidden="true" />
        <span className="@max-xs:hidden @lg:@max-xl:hidden @4xl:@max-5xl:hidden">
          {t('segment.setHere')}
        </span>
      </Button>
      <Button
        variant="ghost-muted"
        size="icon-sm-label"
        onClick={() => onSeek(boundary)}
        aria-label={seekLabel}
        title={`${seekLabel} (${isStart ? 'Shift+E' : 'Shift+F'})`}
      >
        <Eye className="size-4" aria-hidden="true" />
        <span className="@max-xs:hidden @lg:@max-2xl:hidden @4xl:@max-5xl:hidden">
          {t('segment.show')}
        </span>
      </Button>
    </>
  )
}

interface BoundaryFieldProps extends BoundaryButtonsProps {
  id: string
  hasPlayer: boolean
  /** The text to show: what is being typed, else the boundary's time. */
  text: string
  /** The translation key saying why the typed text is unusable. */
  error: TimeTextError | null
  onType: (boundary: Boundary, text: string) => void
  /** Ends typing, on blur and Enter. */
  onTyped: () => void
  onCancelTyping: () => void
  onNudge: (boundary: Boundary, event: React.KeyboardEvent) => void
}

function BoundaryField({
  id,
  boundary,
  text,
  error,
  onType,
  onTyped,
  onCancelTyping,
  onNudge,
  hasPlayer,
  onSetFromPlayer,
  onSeek,
}: BoundaryFieldProps) {
  const { t } = useTranslation()
  const isInvalid = error !== null

  return (
    <div className="relative order-4 flex min-w-0 shrink grow basis-68 items-center gap-1 @max-xs:touch-shrink @md:min-w-min @lg:basis-0 @4xl:order-2 @4xl:grow-0 @4xl:basis-auto">
      <label
        htmlFor={id}
        className="me-1 min-w-9 text-sm whitespace-nowrap text-muted-foreground"
      >
        {t(boundary === 'start' ? 'segment.start' : 'segment.end')}
      </label>
      <Input
        id={id}
        type="text"
        autoComplete="off"
        value={text}
        aria-invalid={isInvalid}
        aria-describedby={isInvalid ? `${id}-error` : undefined}
        onChange={(event) => onType(boundary, event.target.value)}
        onBlur={onTyped}
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            onNudge(boundary, event)
            return
          }
          if (event.key === 'Escape') onCancelTyping()
          else if (event.key !== 'Enter' || isInvalid) return
          event.currentTarget.blur()
        }}
        className="h-8 w-26 min-w-26 flex-1 pointer-coarse:h-11 font-mono @max-sm:px-2 @md:max-w-32 @4xl:w-32 @4xl:flex-none"
      />
      {hasPlayer && (
        <BoundaryButtons
          boundary={boundary}
          onSetFromPlayer={onSetFromPlayer}
          onSeek={onSeek}
        />
      )}
      {/* Over what follows, so nothing moves while typing. */}
      {isInvalid && (
        <p
          id={`${id}-error`}
          role="alert"
          className="absolute inset-s-10 inset-bs-full z-25 my-1 w-max rounded-lg bg-popover px-2.5 py-1.5 text-xs text-destructive shadow-2xl ring-1 ring-destructive/40"
        >
          {t(error)}
        </p>
      )}
    </div>
  )
}

interface BoundaryHandleProps {
  boundary: Boundary
  seconds: number
  min: number
  max: number
  step: number
  /** Where the handle stands, in percent of the track. */
  position: number
  typeLabel: string
  color: string
  onPointerDown: (boundary: Boundary, event: React.PointerEvent) => void
  onKeyDown: (boundary: Boundary, event: React.KeyboardEvent) => void
  onBlur: () => void
}

function BoundaryHandle({
  boundary,
  seconds,
  min,
  max,
  step,
  position,
  typeLabel,
  color,
  onPointerDown,
  onKeyDown,
  onBlur,
}: BoundaryHandleProps) {
  const { t } = useTranslation()
  const isStart = boundary === 'start'

  return (
    <span className="absolute inset-y-1 w-0" style={{ left: `${position}%` }}>
      <input
        type="range"
        className={cn(
          'segment-handle absolute z-10 cursor-ew-resize touch-none appearance-none border-0 bg-transparent p-0',
          isStart ? 'segment-handle-start' : 'segment-handle-end',
        )}
        aria-label={t(isStart ? 'segment.startHandle' : 'segment.endHandle', {
          type: typeLabel,
        })}
        aria-valuetext={formatTime(seconds)}
        min={min}
        max={max}
        step={step}
        value={seconds}
        readOnly
        onPointerDown={(event) => onPointerDown(boundary, event)}
        onKeyDown={(event) => onKeyDown(boundary, event)}
        onBlur={onBlur}
      />
      <span
        aria-hidden="true"
        className={cn(
          // Paler than the bar, which alone shows the segment's range.
          'segment-handle-visual pointer-events-none absolute inset-y-0 grid w-3.5 place-items-center bg-current/55 dark:bg-current/35',
          isStart ? 'inset-e-0 rounded-s-md' : 'inset-s-0 rounded-e-md',
        )}
        style={{ color }}
      >
        <span className="h-1/2 w-0.5 rounded-full bg-foreground/70 dark:bg-current" />
      </span>
    </span>
  )
}

/** Where the player stands on the track, its own component as it moves all the time. */
function TrackPlayhead({
  playhead,
  from,
}: {
  playhead: Pick<Playhead, 'subscribe' | 'getTimeline'>
  from: number
}) {
  const position = React.useSyncExternalStore(playhead.subscribe, () => {
    const percent = toTrackPercent(playhead.getTimeline().currentTime, from)
    return percent >= 0 && percent <= 100 ? percent : null
  })
  if (position === null) return null
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
      style={{ left: `${position}%` }}
    />
  )
}

interface BoundaryTrackProps {
  boundary: Boundary
  /** The time at the left end of the track. */
  from: number
  /** Where the segment starts and ends on the track, in percent, possibly outside it. */
  startPercent: number
  endPercent: number
  /** The last time of the media, or Infinity while it is unknown. */
  maxEnd: number
  color: string
  onSeek: (from: number, event: React.MouseEvent) => void
  /** The handle and the player's position. */
  children: React.ReactNode
}

/** The time around one boundary, with the part of the segment that lies in it. */
function BoundaryTrack({
  boundary,
  from,
  startPercent,
  endPercent,
  maxEnd,
  color,
  onSeek,
  children,
}: BoundaryTrackProps) {
  const isStart = boundary === 'start'
  const outerTime = isStart ? from : from + TRACK_SECONDS
  /** Not while a drag has the handle on it. */
  const hasOuterTime =
    outerTime >= 0 &&
    outerTime <= maxEnd &&
    (isStart ? startPercent > 35 : endPercent < 65)
  const mediaStart = Math.max(0, toTrackPercent(0, from))
  // Below 0 when the segment ends far past the media.
  const mediaEnd = Math.max(0, Math.min(100, toTrackPercent(maxEnd, from)))
  const left = Math.max(0, startPercent)
  const right = Math.min(100, endPercent)
  /** How far the first tick lies from the left end, as a part of the track. */
  const tickOffset =
    (((-from % TICK_SECONDS) + TICK_SECONDS) % TICK_SECONDS) / TRACK_SECONDS
  const tickWidth = TICK_SECONDS / TRACK_SECONDS

  return (
    <div
      data-track
      className={cn(
        'relative h-full min-w-0 flex-1 bg-muted/50',
        // Square on the side where a longer segment is cut off.
        isStart ? 'rounded-l-lg' : 'rounded-r-lg',
      )}
      onClick={(event) => onSeek(from, event)}
    >
      <span
        aria-hidden="true"
        className="segment-ticks absolute inset-x-0 inset-be-0 h-1"
        style={{
          backgroundSize: `${tickWidth * 100}% 100%`,
          // A percentage is one of the track's width without one tick's.
          backgroundPosition: `${(tickOffset / (1 - tickWidth)) * 100}% 0`,
        }}
      />
      {/* What lies before or after the media */}
      <span
        className={cn(
          'absolute inset-y-0 left-0 bg-background',
          isStart && 'rounded-l-lg',
        )}
        style={{ width: `${mediaStart}%` }}
      />
      <span
        className={cn(
          'absolute inset-y-0 right-0 bg-background',
          !isStart && 'rounded-r-lg',
        )}
        style={{ width: `${100 - mediaEnd}%` }}
      />
      {hasOuterTime && (
        <span
          aria-hidden="true"
          className={cn(
            'absolute inset-y-0 flex items-center px-1.5 text-xs text-muted-foreground tabular-nums',
            isStart ? 'left-0' : 'right-0',
          )}
        >
          {formatCompactTime(outerTime)}
        </span>
      )}
      <div
        className="absolute inset-y-1"
        style={{
          left: `${left}%`,
          width: `${Math.max(0, right - left)}%`,
          backgroundColor: color,
        }}
      />
      {children}
    </div>
  )
}

interface SegmentSliderProps {
  /** The segment to display and edit */
  segment: Segment
  /** Index of this segment in the list */
  index: number
  /** Whether this segment is currently active */
  isActive: boolean
  /** The type of another segment that shares time with this one */
  overlapsType?: MediaSegmentType
  /** Total runtime of the media in seconds */
  runtimeSeconds: number
  /** Optional frame-based input step in seconds (e.g. 1001/24000) */
  frameStepSeconds?: number
  /** Callback when segment boundaries are updated */
  onUpdate: (data: SegmentUpdate) => void
  /** Callback when segment is deleted */
  onDelete: (index: number) => void
  /** Callback to seek player to a timestamp */
  onPlayerTimestamp: (timestamp: number) => void
  /** Follows a boundary while it is dragged, nudged or typed; `isLast` when no newer position follows */
  onPreview?: (timestamp: number, isLast?: boolean) => void
  /** Callback to set this segment as active */
  onSetActive: (index: number) => void
  /** Returns the current player position in seconds when available */
  getPlayerTime?: () => number | undefined
  /** Shows where the player stands on the track of the active row */
  playhead?: Pick<Playhead, 'subscribe' | 'getTimeline'>
  /** Callback to copy all segments to system clipboard as JSON */
  onCopyAllAsJson?: () => void
  /** Callback to change the segment type while preserving its times */
  onChangeType?: (index: number, type: MediaSegmentType) => void
}

const frameStep = (frameStepSeconds: number | undefined) =>
  frameStepSeconds !== undefined && frameStepSeconds > 0
    ? frameStepSeconds
    : undefined

/**
 * How much slower than the pointer a boundary moves. On the track they move
 * together, where one pixel is a few frames; away from it, up or down, the
 * boundary slows down to half every 25 pixels.
 */
const dragFineness = (distanceFromTrack: number) =>
  2 ** (Math.max(0, distanceFromTrack - 40) / 25)

/** How many seconds a track scrolls per second for a pointer this far past its end. */
const scrollSpeed = (pixelsPastEnd: number) =>
  Math.sign(pixelsPastEnd) * 5 + pixelsPastEnd * 0.3

/** A drag in progress, which the draft does not know of yet. */
interface DraggedRange extends SegmentRange {
  /** How many seconds the track of the dragged boundary has scrolled. */
  scrolled: number
  boundary: Boundary
}

type RangeEditsOptions = Pick<
  SegmentSliderProps,
  | 'runtimeSeconds'
  | 'frameStepSeconds'
  | 'onUpdate'
  | 'onPreview'
  | 'onPlayerTimestamp'
  | 'getPlayerTime'
> & {
  segmentId: string
  range: SegmentRange
  setDragged: (dragged: DraggedRange | null) => void
  setTyped: (typed: { boundary: Boundary; text: string } | null) => void
}

/**
 * Every way to edit a row's range. The handlers read the range from a ref, so
 * they stay the same while it moves and a drag re-renders only what shows it.
 */
function useRangeEdits({
  segmentId,
  range,
  runtimeSeconds,
  frameStepSeconds,
  setDragged,
  setTyped,
  onUpdate,
  onPreview,
  onPlayerTimestamp,
  getPlayerTime,
}: RangeEditsOptions) {
  const dragRef = React.useRef<{
    /** A second finger must not move or end the drag. */
    pointerId: number
    boundary: Boundary
    /** The ends of the track. */
    left: number
    right: number
    /** The pointer: where on the track it was last, and the height it started at. */
    x: number
    startY: number
    /** How many seconds the track scrolls per second, 0 while the pointer is on it. */
    scrollSpeed: number
    /** The time the pointer asks for, which can lie outside the allowed range. */
    seconds: number
    range: SegmentRange
    scrolled: number
    hasMoved: boolean
  } | null>(null)
  const scrollFrameRef = React.useRef<number | null>(null)
  React.useEffect(
    () => () => {
      dragRef.current = null
    },
    [],
  )
  /** An edit is in progress until its field or handle loses focus. */
  const isEditingRef = React.useRef(false)
  /**
   * The range before typing began, which what is typed replaces a boundary of,
   * and where the player was.
   */
  const typingBaseRef = React.useRef<{
    range: SegmentRange
    playerTime: number | undefined
  } | null>(null)
  const pendingPreviewRef = React.useRef<{
    run: () => void
    timer: ReturnType<typeof setTimeout>
  } | null>(null)
  const rangeRef = React.useRef(range)
  const runtimeRef = React.useRef(runtimeSeconds)
  React.useLayoutEffect(() => {
    rangeRef.current = range
    runtimeRef.current = runtimeSeconds
  })
  const rules: RangeRules = { runtimeSeconds, frameStepSeconds }
  const maxEnd = maxEndSeconds({ runtimeSeconds })

  /** Moves one boundary, held back by the other one. */
  const move = (boundary: Boundary, seconds: number, inProgress?: true) => {
    const next = placeRange(
      { ...rangeRef.current, [boundary]: seconds },
      rules,
      boundary,
    )
    if (inProgress) isEditingRef.current = true
    onUpdate({ id: segmentId, ...next, inProgress })
    onPreview?.(next[boundary], !inProgress)
  }

  /** Ends an edit in progress, which puts the row in its place in the list. */
  const settle = () => {
    afterPress(() => {
      if (!isEditingRef.current) return
      isEditingRef.current = false
      onUpdate({ id: segmentId, ...rangeRef.current })
    })
  }

  const dropPreview = () => {
    clearTimeout(pendingPreviewRef.current?.timer)
    pendingPreviewRef.current = null
  }

  /** Seeks once the typing pauses, not to every position on the way. */
  const previewSoon = (seconds: number) => {
    dropPreview()
    const run = () => {
      pendingPreviewRef.current = null
      onPreview?.(seconds)
    }
    pendingPreviewRef.current = { run, timer: setTimeout(run, 150) }
  }

  const type = (boundary: Boundary, text: string) => {
    setTyped({ boundary, text })
    const typingBase = typingBaseRef.current ?? {
      range: rangeRef.current,
      playerTime: getPlayerTime?.(),
    }
    typingBaseRef.current = typingBase
    const base = typingBase.range
    const time = readTimeText(text, rules)
    if ('seconds' in time) {
      isEditingRef.current = true
      const next = setBoundary(base, boundary, time.seconds)
      onUpdate({ id: segmentId, ...next, inProgress: true })
      previewSoon(snapToFrame(time.seconds, frameStepSeconds))
    } else if (isEditingRef.current) {
      // Its beginning was usable: the 1 of a 1:50 past the end, for one.
      onUpdate({ id: segmentId, ...base, inProgress: true })
    }
  }

  const endTyping = () => {
    clearTimeout(pendingPreviewRef.current?.timer)
    pendingPreviewRef.current?.run()
    typingBaseRef.current = null
    setTyped(null)
    settle()
  }

  const cancelTyping = () => {
    dropPreview()
    if (typingBaseRef.current && isEditingRef.current) {
      const { range: before, playerTime } = typingBaseRef.current
      isEditingRef.current = false
      onUpdate({ id: segmentId, ...before })
      if (playerTime !== undefined) onPreview?.(playerTime)
    }
    endTyping()
  }

  const nudge = (boundary: Boundary, event: React.KeyboardEvent) => {
    const { handled, newValue } = handleRangeKeyboard(
      event.key,
      event.shiftKey,
      {
        min: 0,
        max: boundary === 'start' ? rangeRef.current.end : maxEnd,
        value: rangeRef.current[boundary],
        stepFine: frameStep(frameStepSeconds),
      },
    )
    // The end has nowhere to go while the runtime is unknown.
    if (!handled || !Number.isFinite(newValue)) return
    event.preventDefault()
    dropPreview()
    typingBaseRef.current = null
    setTyped(null)
    move(boundary, newValue, true)
  }

  const startDrag = (boundary: Boundary, event: React.PointerEvent) => {
    event.preventDefault()
    if (dragRef.current) return
    const track = event.currentTarget
      .closest('[data-track]')
      ?.getBoundingClientRect()
    if (!track?.width) return
    event.currentTarget.setPointerCapture(event.pointerId)
    // preventDefault kept the press from focusing the handle for the arrow keys.
    if (event.currentTarget instanceof HTMLElement)
      event.currentTarget.focus({ preventScroll: true })
    dragRef.current = {
      pointerId: event.pointerId,
      boundary,
      left: track.left,
      right: track.right,
      x: event.clientX,
      startY: event.clientY,
      scrollSpeed: 0,
      seconds: rangeRef.current[boundary],
      range: rangeRef.current,
      scrolled: 0,
      hasMoved: false,
    }
  }

  // Follows the pointer unsnapped and snaps to a frame when released. The
  // runtime comes from a ref, as it can load while the track scrolls.
  const placeDragged = (
    { boundary, range: before }: { boundary: Boundary; range: SegmentRange },
    seconds: number,
  ) =>
    placeRange(
      { ...before, [boundary]: seconds },
      { runtimeSeconds: runtimeRef.current },
      boundary,
    )

  const showDrag = (drag: NonNullable<typeof dragRef.current>) => {
    const { boundary, seconds, scrolled } = drag
    drag.range = placeDragged(drag, seconds)
    drag.hasMoved = true
    setDragged({ ...drag.range, boundary, scrolled })
    onPreview?.(drag.range[boundary])
  }

  /** Moves the track and the boundary on while the pointer is past an end. */
  const scrollTrack = () => {
    if (scrollFrameRef.current !== null) return
    let last = performance.now()
    const scroll = (now: number) => {
      scrollFrameRef.current = null
      const drag = dragRef.current
      if (!drag?.scrollSpeed) return
      const time = drag.range[drag.boundary]
      const elapsed = Math.min(now - last, 100) / 1000
      last = now
      const asked = time + drag.scrollSpeed * elapsed
      const moved = placeDragged(drag, asked)[drag.boundary] - time
      // The track stops where the boundary has to.
      if (elapsed > 0 && moved === 0) return
      drag.scrolled += moved
      drag.seconds += moved
      showDrag(drag)
      scrollFrameRef.current = requestAnimationFrame(scroll)
    }
    scrollFrameRef.current = requestAnimationFrame(scroll)
  }

  const dragTo = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (drag?.pointerId !== event.pointerId) return
    const x = Math.min(Math.max(event.clientX, drag.left), drag.right)
    const fineness = dragFineness(Math.abs(event.clientY - drag.startY))
    const secondsPerPixel = TRACK_SECONDS / (drag.right - drag.left)
    drag.seconds += ((x - drag.x) * secondsPerPixel) / fineness
    drag.x = x
    drag.scrollSpeed = scrollSpeed(event.clientX - x) / fineness
    showDrag(drag)
    if (drag.scrollSpeed) scrollTrack()
  }

  const endDrag = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (drag?.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragged(null)
    if (drag.hasMoved) move(drag.boundary, drag.range[drag.boundary])
  }

  const seekOnTrack = (from: number, event: React.MouseEvent) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    if (!width) return
    const time = from + ((event.clientX - left) / width) * TRACK_SECONDS
    const onMedia = Math.min(Math.max(time, 0), maxEnd)
    onPlayerTimestamp(snapToFrame(onMedia, frameStepSeconds))
  }

  const setFromPlayer = (boundary: Boundary) => {
    const time = getPlayerTime?.()
    if (time === undefined) return
    onUpdate({
      id: segmentId,
      ...setBoundary(rangeRef.current, boundary, time),
    })
  }

  const seekTo = (boundary: Boundary) =>
    onPlayerTimestamp(rangeRef.current[boundary])

  const moveToLimit = (boundary: Boundary) =>
    move(boundary, boundary === 'start' ? 0 : runtimeSeconds)

  return {
    type,
    endTyping,
    cancelTyping,
    settle,
    nudge,
    startDrag,
    dragTo,
    endDrag,
    seekOnTrack,
    setFromPlayer,
    seekTo,
    moveToLimit,
  }
}

/** One segment row: a dual-handle range slider with start and end time fields. */
export function SegmentSlider({
  segment,
  index,
  isActive,
  overlapsType,
  runtimeSeconds,
  frameStepSeconds,
  onUpdate,
  onDelete,
  onPlayerTimestamp,
  onPreview,
  onSetActive,
  getPlayerTime,
  playhead,
  onCopyAllAsJson,
  onChangeType,
}: SegmentSliderProps) {
  const { t } = useTranslation()
  const [dragged, setDragged] = React.useState<DraggedRange | null>(null)
  const [typed, setTyped] = React.useState<{
    boundary: Boundary
    text: string
  } | null>(null)

  const stored = { start: segment.startSeconds, end: segment.endSeconds }
  const range = dragged ?? stored
  const maxEnd = maxEndSeconds({ runtimeSeconds })
  const edits = useRangeEdits({
    segmentId: segment.id,
    range,
    runtimeSeconds,
    frameStepSeconds,
    setDragged,
    setTyped,
    onUpdate,
    onPreview,
    onPlayerTimestamp,
    getPlayerTime,
  })
  const typedTime = typed ? readTimeText(typed.text, { runtimeSeconds }) : null
  const error = typedTime && 'error' in typedTime ? typedTime.error : null

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        segmentsToIntroSkipperClipboardText([segment]),
      )
      showNotification({
        type: 'positive',
        message: t('editor.segmentCopiedToClipboard'),
      })
    } catch {
      showNotification({
        type: 'negative',
        message: t('editor.copyFailed', 'Clipboard access denied'),
      })
    }
  }

  const type = segment.type ?? 'Unknown'
  const typeLabel = t(`segmentType.${type}`, type)
  const color = getSegmentCssVar(type)

  const handleProps = {
    typeLabel,
    color,
    step: frameStep(frameStepSeconds) ?? MIN_SEGMENT_GAP,
    onPointerDown: edits.startDrag,
    onKeyDown: edits.nudge,
    onBlur: edits.settle,
  }

  const fieldProps = {
    onType: edits.type,
    onTyped: edits.endTyping,
    onCancelTyping: edits.cancelTyping,
    onNudge: edits.nudge,
    hasPlayer: getPlayerTime !== undefined,
    onSetFromPlayer: edits.setFromPlayer,
    onSeek: edits.seekTo,
  }
  const fieldError = (boundary: Boundary) =>
    typed?.boundary === boundary ? error : null
  const fieldText = (boundary: Boundary) =>
    typed?.boundary === boundary ? typed.text : formatTime(range[boundary])

  /** The press that selects the row leaves the player where it is. */
  const wasActiveRef = React.useRef(false)
  const setActive = () => onSetActive(index)
  const seekOnTrack = (from: number, event: React.MouseEvent) => {
    const isHandle = event.target instanceof HTMLInputElement
    if (wasActiveRef.current && !isHandle) edits.seekOnTrack(from, event)
  }

  const boundaryTrack = (boundary: Boundary) => {
    // Around the stored time, so it rests during a drag until the drag scrolls it.
    const scrolled = dragged?.boundary === boundary ? dragged.scrolled : 0
    const from = stored[boundary] + scrolled - TRACK_SECONDS / 2
    const isStart = boundary === 'start'
    return (
      <BoundaryTrack
        boundary={boundary}
        from={from}
        startPercent={toTrackPercent(range.start, from)}
        endPercent={toTrackPercent(range.end, from)}
        maxEnd={maxEnd}
        color={color}
        onSeek={seekOnTrack}
      >
        <BoundaryHandle
          {...handleProps}
          boundary={boundary}
          seconds={range[boundary]}
          min={isStart ? 0 : stored.start + MIN_SEGMENT_GAP}
          max={isStart ? stored.end - MIN_SEGMENT_GAP : runtimeSeconds}
          position={toTrackPercent(range[boundary], from)}
        />
        {isActive && playhead && !dragged && (
          <TrackPlayhead playhead={playhead} from={from} />
        )}
      </BoundaryTrack>
    )
  }

  return (
    <div className="@container">
      <div
        className={cn(
          'visual-reading-order group relative flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border bg-card p-3 @4xl:gap-y-1.5 @4xl:py-2.5 sm:px-4',
          isActive
            ? 'border-primary/60 bg-primary/5 shadow-lg shadow-primary/10'
            : 'border-border/50 hover:border-primary/30',
        )}
        onPointerDownCapture={(event) => {
          wasActiveRef.current = isActive
          // A touch may turn out to scroll the page; no click follows then.
          if (event.pointerType !== 'touch') setActive()
        }}
        onClickCapture={setActive}
        onFocusCapture={setActive}
        role="group"
        aria-label={typeLabel}
        aria-describedby={`segment-${segment.id}-description`}
      >
        <div
          className={cn(
            'order-1 flex min-w-0 flex-1 items-center gap-3',
            overlapsType && !dragged && '@4xl:flex-none',
          )}
        >
          <SegmentTypeChip
            type={type}
            onSelect={
              onChangeType && ((nextType) => onChangeType(index, nextType))
            }
          />
          <span
            className="shrink-0 text-sm font-medium tabular-nums"
            title={t('segment.duration', 'Duration')}
          >
            {formatReadableTime(range.end - range.start)}
          </span>
          <span
            className={cn(
              'drag-hint',
              !dragged && 'hidden',
              'absolute inset-e-3 inset-bs-3 z-15 max-w-44 rounded-lg bg-popover px-2.5 py-1.5 text-xs text-muted-foreground shadow-2xl @4xl:static @4xl:max-w-none @4xl:truncate @4xl:p-0 @4xl:bg-transparent @4xl:shadow-none',
            )}
          >
            {t('segment.dragHint')}
          </span>
        </div>
        {overlapsType && (
          // Below the fields where rows are stacked, so they stay in place.
          <span
            className={cn(
              'order-5 flex basis-full items-center gap-1.5 text-xs text-muted-foreground @4xl:order-1 @4xl:min-w-0 @4xl:flex-1',
              dragged && '@4xl:hidden',
            )}
          >
            <AlertTriangle
              className="size-3.5 shrink-0 text-warning"
              aria-hidden="true"
            />
            <span className="truncate">
              {t('segment.overlaps', {
                type: t(`segmentType.${overlapsType}`, overlapsType),
              })}
            </span>
          </span>
        )}

        <BoundaryField
          {...fieldProps}
          id={`segment-${segment.id}-start`}
          boundary="start"
          text={fieldText('start')}
          error={fieldError('start')}
        />
        <BoundaryField
          {...fieldProps}
          id={`segment-${segment.id}-end`}
          boundary="end"
          text={fieldText('end')}
          error={fieldError('end')}
        />

        <SegmentActions
          onCopy={() => void handleCopy()}
          onCopyAllAsJson={onCopyAllAsJson}
          isRuntimeKnown={Number.isFinite(maxEnd)}
          onMoveToLimit={edits.moveToLimit}
          onDelete={() => onDelete(index)}
        />

        <fieldset
          className={cn(
            'order-3 flex h-10 min-w-0 basis-full touch-pan-y gap-2.5 border-0 p-0 forced-color-adjust-none @4xl:order-5 @4xl:h-8',
            isActive && 'cursor-pointer',
          )}
          aria-label={t('segment.sliderGroup', { type: typeLabel })}
          onPointerMove={edits.dragTo}
          onPointerUp={edits.endDrag}
          onPointerCancel={edits.endDrag}
        >
          <span id={`segment-${segment.id}-description`} className="sr-only">
            {t('segment.sliderDescription', {
              type: typeLabel,
              start: formatTime(stored.start),
              end: formatTime(stored.end),
              duration: formatTime(stored.end - stored.start),
            })}
          </span>
          {boundaryTrack('start')}
          {boundaryTrack('end')}
        </fieldset>
      </div>
    </div>
  )
}
