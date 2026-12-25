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
import { formatReadableTime, formatTime, snapToFrame } from '@/lib/time-utils'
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

/** The segment's type, which opens a menu to change it when that is allowed. */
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

/** The menu of rarer actions and the delete button. */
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
  /** Moves the player to the boundary. */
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
  /** Takes back what was typed, on Escape. */
  onCancelTyping: () => void
  /** Moves the boundary by the pressed arrow key. */
  onNudge: (boundary: Boundary, event: React.KeyboardEvent) => void
}

/** One boundary's time field with its buttons. */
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
  /** Where the handle stands and how far the middle of the segment is, in percent of the track. */
  position: number
  toMiddle: number
  typeLabel: string
  color: string
  onPointerDown: (boundary: Boundary, event: React.PointerEvent) => void
  onKeyDown: (boundary: Boundary, event: React.KeyboardEvent) => void
  onBlur: () => void
}

/** One boundary's handle on the track. */
function BoundaryHandle({
  boundary,
  seconds,
  min,
  max,
  step,
  position,
  toMiddle,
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
        // SAFETY: CSSProperties declares no index signature for custom properties.
        style={{ '--to-middle': `${toMiddle}cqi` } as React.CSSProperties}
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
  runtimeSeconds,
}: {
  playhead: Pick<Playhead, 'subscribe' | 'getTimeline'>
  runtimeSeconds: number
}) {
  const seconds = React.useSyncExternalStore(
    playhead.subscribe,
    () => playhead.getTimeline().currentTime,
  )
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
      style={{ left: `${(seconds / runtimeSeconds) * 100}%` }}
    />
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

/** The step between frames, when it is known. */
const frameStep = (frameStepSeconds: number | undefined) =>
  frameStepSeconds !== undefined && frameStepSeconds > 0
    ? frameStepSeconds
    : undefined

/** The most a boundary moves per pixel, where one of a long episode is several seconds. */
const MAX_DRAG_SECONDS_PER_PIXEL = 1

/**
 * How much slower a boundary moves away from the track, up or down: half as
 * fast every 25 pixels.
 */
const dragFineness = (distanceFromTrack: number) =>
  2 ** (Math.max(0, distanceFromTrack - 40) / 25)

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
  trackRef: React.RefObject<HTMLDivElement | null>
  setDraggedRange: (range: SegmentRange | null) => void
  setTyped: (typed: { boundary: Boundary; text: string } | null) => void
}

/**
 * Every way to edit a row's range. The handlers read the range from a ref, so
 * they stay the same while it moves and a drag re-renders only what shows it.
 */
function useRangeEdits({
  segmentId,
  range,
  trackRef,
  runtimeSeconds,
  frameStepSeconds,
  setDraggedRange,
  setTyped,
  onUpdate,
  onPreview,
  onPlayerTimestamp,
  getPlayerTime,
}: RangeEditsOptions) {
  /** Where the running drag stands. */
  const dragRef = React.useRef<{
    boundary: Boundary
    /** The pointer: where it was last, and the height it started at. */
    x: number
    startY: number
    /** The time the pointer asks for, which can lie outside the allowed range. */
    seconds: number
    secondsPerPixel: number
    range: SegmentRange
    hasMoved: boolean
  } | null>(null)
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
  React.useLayoutEffect(() => {
    rangeRef.current = range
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

  /** Seeks once the typing pauses, not to every position on the way. */
  const previewSoon = (seconds: number) => {
    clearTimeout(pendingPreviewRef.current?.timer)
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
    clearTimeout(pendingPreviewRef.current?.timer)
    pendingPreviewRef.current = null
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
        max: maxEnd,
        value: rangeRef.current[boundary],
        stepFine: frameStep(frameStepSeconds),
      },
    )
    // The end has nowhere to go while the runtime is unknown.
    if (!handled || !Number.isFinite(newValue)) return
    event.preventDefault()
    typingBaseRef.current = null
    setTyped(null)
    move(boundary, newValue, true)
  }

  const secondsPerPixel = () => {
    const width = trackRef.current?.getBoundingClientRect().width
    return width && Number.isFinite(maxEnd) ? runtimeSeconds / width : null
  }

  const startDrag = (boundary: Boundary, event: React.PointerEvent) => {
    event.preventDefault()
    const scale = secondsPerPixel()
    if (scale === null) return
    event.currentTarget.setPointerCapture(event.pointerId)
    // preventDefault kept the press from focusing the handle for the arrow keys.
    if (event.currentTarget instanceof HTMLElement)
      event.currentTarget.focus({ preventScroll: true })
    dragRef.current = {
      boundary,
      x: event.clientX,
      startY: event.clientY,
      seconds: rangeRef.current[boundary],
      secondsPerPixel: Math.min(scale, MAX_DRAG_SECONDS_PER_PIXEL),
      range: rangeRef.current,
      hasMoved: false,
    }
  }

  const dragTo = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    const distance = Math.abs(event.clientY - drag.startY)
    drag.seconds +=
      ((event.clientX - drag.x) * drag.secondsPerPixel) / dragFineness(distance)
    drag.x = event.clientX
    // Follows the pointer unsnapped and snaps to a frame when released.
    drag.range = placeRange(
      { ...drag.range, [drag.boundary]: drag.seconds },
      { runtimeSeconds },
      drag.boundary,
    )
    drag.hasMoved = true
    setDraggedRange(drag.range)
    onPreview?.(drag.range[drag.boundary])
  }

  const endDrag = () => {
    const drag = dragRef.current
    dragRef.current = null
    setDraggedRange(null)
    if (drag?.hasMoved) move(drag.boundary, drag.range[drag.boundary])
  }

  const seekOnTrack = (event: React.MouseEvent) => {
    const track = trackRef.current
    const scale = secondsPerPixel()
    if (!track || scale === null) return
    const time = (event.clientX - track.getBoundingClientRect().left) * scale
    // The track has room for the handles outside its ends.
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
  const trackRef = React.useRef<HTMLDivElement>(null)
  const [draggedRange, setDraggedRange] = React.useState<SegmentRange | null>(
    null,
  )
  const [typed, setTyped] = React.useState<{
    boundary: Boundary
    text: string
  } | null>(null)

  const stored = { start: segment.startSeconds, end: segment.endSeconds }
  const range = draggedRange ?? stored
  const isRuntimeKnown = Number.isFinite(maxEndSeconds({ runtimeSeconds }))
  const edits = useRangeEdits({
    segmentId: segment.id,
    range,
    trackRef,
    runtimeSeconds,
    frameStepSeconds,
    setDraggedRange,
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

  const percent = (seconds: number) =>
    isRuntimeKnown ? (seconds / runtimeSeconds) * 100 : 0
  const startPercent = percent(range.start)
  const endPercent = isRuntimeKnown ? percent(range.end) : 100
  // From the stored range, which rests during a drag, like the other handle's
  // limits and the description: a moving boundary then updates only its own parts.
  const toMiddle = isRuntimeKnown ? percent(stored.end - stored.start) / 2 : 50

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
            overlapsType && !draggedRange && '@4xl:flex-none',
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
              !draggedRange && 'hidden',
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
              draggedRange && '@4xl:hidden',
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
          isRuntimeKnown={isRuntimeKnown}
          onMoveToLimit={edits.moveToLimit}
          onDelete={() => onDelete(index)}
        />

        <fieldset
          className={cn(
            'order-3 h-10 min-w-0 basis-full touch-pan-y rounded-lg border-0 bg-muted/50 px-3.5 forced-color-adjust-none @4xl:order-5 @4xl:h-8',
            isActive && 'cursor-pointer',
          )}
          aria-label={t('segment.sliderGroup', { type: typeLabel })}
          onClick={(event) => {
            const isHandle = event.target instanceof HTMLInputElement
            if (wasActiveRef.current && !isHandle) edits.seekOnTrack(event)
          }}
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
          <div ref={trackRef} className="@container relative h-full">
            <div
              className="absolute inset-y-1"
              style={{
                left: `${startPercent}%`,
                width: `${endPercent - startPercent}%`,
                backgroundColor: color,
              }}
            />
            <BoundaryHandle
              {...handleProps}
              boundary="start"
              seconds={range.start}
              min={0}
              max={stored.end - MIN_SEGMENT_GAP}
              position={startPercent}
              toMiddle={toMiddle}
            />
            <BoundaryHandle
              {...handleProps}
              boundary="end"
              seconds={range.end}
              min={stored.start + MIN_SEGMENT_GAP}
              max={runtimeSeconds}
              position={endPercent}
              toMiddle={toMiddle}
            />
            {isActive && playhead && isRuntimeKnown && !draggedRange && (
              <TrackPlayhead
                playhead={playhead}
                runtimeSeconds={runtimeSeconds}
              />
            )}
          </div>
        </fieldset>
      </div>
    </div>
  )
}
