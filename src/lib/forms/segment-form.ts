import type { Segment } from '@/types/segment'
import type { MediaSegmentType } from '@/types/jellyfin'
import type { RangeErrorKey } from '@/lib/segment-range'
import { maxEndSeconds, rangeError } from '@/lib/segment-range'

const SEGMENT_TIME_TEXT_REGEX = /^-?[\d:.,eE+\- ]+$/
const MAX_DECIMALS = 3
const TIME_MULTIPLIERS = [1, 60, 3600] as const

export interface SegmentFormValues {
  type: MediaSegmentType
  startText: string
  endText: string
}

interface SegmentDraftRange {
  startSeconds: number
  endSeconds: number
}

/** The typed range, or the translation key saying why it is unusable. */
type SegmentValidation =
  | { valid: true; range: SegmentDraftRange }
  | {
      valid: false
      error:
        | RangeErrorKey
        | 'validation.startNotNumber'
        | 'validation.endNotNumber'
    }

interface SegmentDraftState {
  draftRange: SegmentDraftRange
  validation: SegmentValidation
}

export function formatSegmentInputSeconds(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  return value.toFixed(MAX_DECIMALS).replace(/\.?0+$/, '')
}

/** The valid range for a segment's time fields; max is Infinity when the media duration is unknown. */
export interface SegmentTimeBounds {
  min: 0
  max: number
}

export function getSegmentTimeBounds(
  maxDuration?: number | null,
): SegmentTimeBounds {
  return { min: 0, max: maxEndSeconds({ runtimeSeconds: maxDuration ?? 0 }) }
}

/**
 * Attempts to parse a time text value and clamp it to [min, max].
 * Returns the formatted clamped value if clamping was needed, or null if the
 * value is already in bounds or unparseable (no change required).
 */
export function clampTimeText(
  value: string,
  min: number,
  max: number,
): string | null {
  const trimmed = value.trim()
  if (!SEGMENT_TIME_TEXT_REGEX.test(trimmed)) return null
  const parsed = parseUncheckedTimeText(trimmed)
  if (!Number.isFinite(parsed)) return null
  if (parsed < min) return formatSegmentInputSeconds(min)
  if (parsed > max) return formatSegmentInputSeconds(max)
  return null
}

export function getSegmentFormDefaults(
  segment: Pick<Segment, 'type' | 'startSeconds' | 'endSeconds'>,
): SegmentFormValues {
  return {
    type: segment.type ?? 'Unknown',
    startText: formatSegmentInputSeconds(segment.startSeconds),
    endText: formatSegmentInputSeconds(segment.endSeconds),
  }
}

function parseUncheckedTimeText(value: string): number {
  const delimiter = value.includes(':') ? ':' : ' '
  const parts = value.split(delimiter).filter(Boolean)
  if (parts.length > TIME_MULTIPLIERS.length) return Number.NaN
  return parts.reverse().reduce((sum, part, index) => {
    const parsed = Number(part.replace(',', '.'))
    if (!Number.isFinite(parsed)) return Number.NaN
    const multiplier = TIME_MULTIPLIERS[index]
    return sum + parsed * multiplier
  }, 0)
}

function parseSegmentTimeText(value: string): number | null {
  const trimmed = value.trim()
  if (!SEGMENT_TIME_TEXT_REGEX.test(trimmed)) return null
  const parsed = parseUncheckedTimeText(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

export function validateSegmentFormValues(
  values: SegmentFormValues,
  maxDuration?: number | null,
): SegmentValidation {
  const startSeconds = parseSegmentTimeText(values.startText)
  if (startSeconds === null) {
    return { valid: false, error: 'validation.startNotNumber' }
  }
  const endSeconds = parseSegmentTimeText(values.endText)
  if (endSeconds === null) {
    return { valid: false, error: 'validation.endNotNumber' }
  }
  const error = rangeError(
    { start: startSeconds, end: endSeconds },
    { runtimeSeconds: maxDuration ?? 0 },
  )
  return error === null
    ? { valid: true, range: { startSeconds, endSeconds } }
    : { valid: false, error }
}

export function getSegmentDraftState(
  values: SegmentFormValues,
  fallback: SegmentDraftRange,
  maxDuration?: number | null,
): SegmentDraftState {
  return {
    draftRange: {
      startSeconds:
        parseSegmentTimeText(values.startText) ?? fallback.startSeconds,
      endSeconds: parseSegmentTimeText(values.endText) ?? fallback.endSeconds,
    },
    validation: validateSegmentFormValues(values, maxDuration),
  }
}

/** The segment with the typed values, or null when they are unusable. */
export function buildSegmentFromFormValues(
  segment: Segment,
  values: SegmentFormValues,
  maxDuration?: number | null,
): Segment | null {
  const validation = validateSegmentFormValues(values, maxDuration)
  return validation.valid
    ? { ...segment, type: values.type, ...validation.range }
    : null
}
