import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronDown,
  Copy,
  Crosshair,
  Play,
  SkipBack,
  SkipForward,
  Trash2,
} from 'lucide-react'

import type { MediaSegmentType } from '@/types/jellyfin'
import type { Segment, SegmentUpdate } from '@/types/segment'
import type { RangeRules, SegmentRange } from '@/lib/segment-range'
import { maxEndSeconds, placeRange, setBoundary } from '@/lib/segment-range'
import { formatReadableTime, formatTime } from '@/lib/time-utils'
import { readTimeText } from '@/lib/segment-time-text'
import { getSegmentChipClass, getSegmentCssVar } from '@/lib/segment-utils'
import { segmentsToIntroSkipperClipboardText } from '@/services/plugins/intro-skipper'
import { showNotification } from '@/lib/notifications'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SegmentTypeMenu } from '@/components/segment/SegmentTypeMenu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
          aria-label={t('segment.type', 'Segment type')}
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
  onDelete: () => void
}

/** The copy menu and the delete button. */
function SegmentActions({
  onCopy,
  onCopyAllAsJson,
  onDelete,
}: SegmentActionsProps) {
  const { t } = useTranslation()

  return (
    <div className="order-2 flex items-center gap-1 transition-opacity focus-within:opacity-100 sm:opacity-60 sm:group-hover:opacity-100 @5xl:order-4">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('accessibility.copySegment')}
            />
          }
        >
          <Copy className="size-4" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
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
  hasPlayer: boolean
  isLimitKnown: boolean
  /** Sets the boundary to the player's position. */
  onSetFromPlayer: (boundary: Boundary) => void
  /** Moves the player to the boundary. */
  onSeek: (boundary: Boundary) => void
  /** Moves the boundary to the beginning or end of the media. */
  onMoveToLimit: (boundary: Boundary) => void
}

/** The buttons of one boundary; takes no times, so a drag leaves it alone. */
function BoundaryButtons({
  boundary,
  hasPlayer,
  isLimitKnown,
  onSetFromPlayer,
  onSeek,
  onMoveToLimit,
}: BoundaryButtonsProps) {
  const { t } = useTranslation()
  const isStart = boundary === 'start'
  const fromPlayerLabel = isStart
    ? t('editor.setStartTime', 'Set start from player')
    : t('editor.setEndTime', 'Set end from player')
  const LimitIcon = isStart ? SkipBack : SkipForward

  return (
    <>
      {hasPlayer && (
        <>
          <Button
            variant="ghost-muted"
            size="icon-sm"
            onClick={() => onSetFromPlayer(boundary)}
            aria-label={fromPlayerLabel}
            title={`${fromPlayerLabel} (${isStart ? 'E' : 'F'})`}
          >
            <Crosshair className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost-muted"
            size="icon-sm"
            onClick={() => onSeek(boundary)}
            aria-label={t(
              isStart ? 'accessibility.seekToStart' : 'accessibility.seekToEnd',
            )}
          >
            <Play className="size-4" aria-hidden="true" />
          </Button>
        </>
      )}
      <Button
        variant="ghost-muted"
        size="icon-sm"
        onClick={() => onMoveToLimit(boundary)}
        disabled={!isLimitKnown}
        aria-label={
          isStart
            ? t('editor.setStartToBeginning', 'Set start to beginning')
            : t('editor.setEndToDuration', 'Set end to duration')
        }
      >
        <LimitIcon className="size-4" aria-hidden="true" />
      </Button>
    </>
  )
}

interface BoundaryFieldProps extends BoundaryButtonsProps {
  id: string
  /** The text to show: what is being typed, else the boundary's time. */
  text: string
  isInvalid: boolean
  onType: (boundary: Boundary, text: string) => void
  /** Ends typing, on blur and Enter. */
  onTyped: () => void
}

/** One boundary's time field with its buttons. */
function BoundaryField({
  id,
  boundary,
  text,
  isInvalid,
  onType,
  onTyped,
  hasPlayer,
  isLimitKnown,
  onSetFromPlayer,
  onSeek,
  onMoveToLimit,
}: BoundaryFieldProps) {
  const { t } = useTranslation()

  return (
    <div className="order-4 flex min-w-0 shrink grow basis-68 items-center gap-1 @max-xs:touch-shrink @5xl:order-2 @5xl:grow-0 @5xl:basis-auto">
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
        onChange={(event) => onType(boundary, event.target.value)}
        onBlur={onTyped}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className="h-8 w-auto min-w-26 flex-1 font-mono @max-xs:px-2.5 @5xl:w-32 @5xl:flex-none"
      />
      <BoundaryButtons
        boundary={boundary}
        hasPlayer={hasPlayer}
        isLimitKnown={isLimitKnown}
        onSetFromPlayer={onSetFromPlayer}
        onSeek={onSeek}
        onMoveToLimit={onMoveToLimit}
      />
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
          'segment-handle absolute z-10 cursor-ew-resize appearance-none border-0 bg-transparent p-0',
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
          'segment-handle-visual pointer-events-none absolute inset-y-0 w-3.5',
          isStart ? 'inset-e-0 rounded-s-md' : 'inset-s-0 rounded-e-md',
        )}
        style={{ backgroundColor: color }}
      />
    </span>
  )
}

interface SegmentSliderProps {
  /** The segment to display and edit */
  segment: Segment
  /** Index of this segment in the list */
  index: number
  /** Whether this segment is currently active */
  isActive: boolean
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
  /** Follows a boundary while it is dragged, nudged or typed */
  onPreview?: (timestamp: number) => void
  /** Callback to set this segment as active */
  onSetActive: (index: number) => void
  /** Returns the current player position in seconds when available */
  getPlayerTime?: () => number | undefined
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
  /** Where the running drag stands; `offset` is from the pointer to the boundary. */
  const dragRef = React.useRef<{
    boundary: Boundary
    offset: number
    /** The track as it was at the start; it stays put while dragging. */
    track: DOMRect
    range: SegmentRange
    hasMoved: boolean
  } | null>(null)
  /** An edit is in progress until its field or handle loses focus. */
  const isEditingRef = React.useRef(false)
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
    onPreview?.(next[boundary])
  }

  /** Ends an edit in progress, which puts the row in its place in the list. */
  const settle = () => {
    if (!isEditingRef.current) return
    isEditingRef.current = false
    onUpdate({ id: segmentId, ...rangeRef.current })
  }

  const type = (boundary: Boundary, text: string) => {
    setTyped({ boundary, text })
    const time = readTimeText(text, boundary, rangeRef.current, rules)
    if ('seconds' in time) move(boundary, time.seconds, true)
  }

  const endTyping = () => {
    setTyped(null)
    settle()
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
    move(boundary, newValue, true)
  }

  /** The time under the pointer, or null without a runtime to map it onto. */
  const timeAt = (
    event: React.PointerEvent,
    track: DOMRect | undefined,
  ): number | null => {
    if (!track || track.width === 0 || !Number.isFinite(maxEnd)) return null
    return ((event.clientX - track.left) / track.width) * runtimeSeconds
  }

  const startDrag = (boundary: Boundary, event: React.PointerEvent) => {
    event.preventDefault()
    event.stopPropagation()
    const track = trackRef.current?.getBoundingClientRect()
    const time = timeAt(event, track)
    if (!track || time === null) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      boundary,
      offset: rangeRef.current[boundary] - time,
      track,
      range: rangeRef.current,
      hasMoved: false,
    }
  }

  const dragTo = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    const time = timeAt(event, drag.track)
    if (time === null) return
    // Follows the pointer unsnapped and snaps to a frame when released.
    drag.range = placeRange(
      { ...drag.range, [drag.boundary]: time + drag.offset },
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

  const seekOnTrack = (event: React.PointerEvent) => {
    const time = timeAt(event, trackRef.current?.getBoundingClientRect())
    if (time !== null) onPlayerTimestamp(time)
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
  runtimeSeconds,
  frameStepSeconds,
  onUpdate,
  onDelete,
  onPlayerTimestamp,
  onPreview,
  onSetActive,
  getPlayerTime,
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

  const range = draggedRange ?? {
    start: segment.startSeconds,
    end: segment.endSeconds,
  }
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
  const typedTime = typed
    ? readTimeText(typed.text, typed.boundary, range, {
        runtimeSeconds,
        frameStepSeconds,
      })
    : null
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
  const toMiddle = (endPercent - startPercent) / 2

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
    hasPlayer: getPlayerTime !== undefined,
    onSetFromPlayer: edits.setFromPlayer,
    onSeek: edits.seekTo,
    onMoveToLimit: edits.moveToLimit,
  }
  const fieldText = (boundary: Boundary) =>
    typed?.boundary === boundary ? typed.text : formatTime(range[boundary])

  const setActive = () => onSetActive(index)

  return (
    <div className="@container">
      <div
        className={cn(
          'group flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border bg-card p-3 @5xl:gap-y-2 transition-[box-shadow,background-color,border-color] duration-200 sm:px-4',
          isActive
            ? 'border-primary/60 bg-primary/5 shadow-lg shadow-primary/10'
            : 'border-border/50 hover:border-primary/30',
        )}
        onPointerDownCapture={setActive}
        onFocusCapture={setActive}
      >
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3">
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
        </div>

        <BoundaryField
          {...fieldProps}
          id={`segment-${segment.id}-start`}
          boundary="start"
          text={fieldText('start')}
          isInvalid={typed?.boundary === 'start' && error !== null}
          isLimitKnown
        />
        <BoundaryField
          {...fieldProps}
          id={`segment-${segment.id}-end`}
          boundary="end"
          text={fieldText('end')}
          isInvalid={typed?.boundary === 'end' && error !== null}
          isLimitKnown={isRuntimeKnown}
        />

        <SegmentActions
          onCopy={() => void handleCopy()}
          onCopyAllAsJson={onCopyAllAsJson}
          onDelete={() => onDelete(index)}
        />

        <fieldset
          className="order-3 h-10 min-w-0 basis-full touch-none rounded-lg border-0 bg-muted/50 px-3.5 @5xl:h-9 @5xl:order-5"
          aria-label={t('segment.sliderGroup', { type: typeLabel })}
          aria-describedby={`segment-${segment.id}-description`}
          onPointerDown={edits.seekOnTrack}
          onPointerMove={edits.dragTo}
          onPointerUp={edits.endDrag}
          onPointerCancel={edits.endDrag}
        >
          <span id={`segment-${segment.id}-description`} className="sr-only">
            {t('segment.sliderDescription', {
              type: typeLabel,
              start: formatTime(range.start),
              end: formatTime(range.end),
              duration: formatTime(range.end - range.start),
            })}
          </span>
          <div ref={trackRef} className="@container relative h-full">
            <div
              className="absolute inset-y-1 opacity-70"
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
              max={range.end - MIN_SEGMENT_GAP}
              position={startPercent}
              toMiddle={toMiddle}
            />
            <BoundaryHandle
              {...handleProps}
              boundary="end"
              seconds={range.end}
              min={range.start + MIN_SEGMENT_GAP}
              max={runtimeSeconds}
              position={endPercent}
              toMiddle={toMiddle}
            />
          </div>
        </fieldset>

        {error !== null && (
          <p
            className="order-last basis-full text-sm text-destructive"
            role="alert"
          >
            {t(error)}
          </p>
        )}
      </div>
    </div>
  )
}
