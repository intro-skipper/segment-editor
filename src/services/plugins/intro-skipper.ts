/**
 * Intro Skipper (external JSON) import helpers.
 *
 * Supports clipboard JSON payloads shaped like:
 * {
 *   "events": [
 *     { "startTimeMs": 7000, "endTimeMs": 120000, "eventType": "SKIP_RECAP" }
 *   ]
 * }
 */

import { z } from 'zod'

import { lookup } from '@/lib/utils'

import type { MediaSegmentType } from '@/types/jellyfin'
import type { Segment } from '@/types/segment'
import { rangeError } from '@/lib/segment-range'
import { generateUUID, sortSegmentsByStart } from '@/lib/segment-utils'

/** An undecoded node of the clipboard JSON tree. */
type JsonValue =
  | string
  | number
  | boolean
  | null
  | Array<JsonValue>
  | JsonRecord

interface JsonRecord {
  [key: string]: JsonValue
}

/** True when a JSON node is an object, the only shape worth descending into. */
const isJsonRecord = (value: JsonValue): value is JsonRecord =>
  value !== null && !Array.isArray(value) && value instanceof Object

/**
 * A single plugin event. Every field falls back to undefined instead of
 * failing the event, so one malformed timing skips just that entry — matching
 * how exporters emit partial records.
 */
const IntroSkipperEventSchema = z.object({
  startTimeMs: z.number().finite().optional().catch(undefined),
  endTimeMs: z.number().finite().optional().catch(undefined),
  eventType: z.string().optional().catch(undefined),
})

type IntroSkipperEvent = z.infer<typeof IntroSkipperEventSchema>

const SecondsBasedMarkerSchema = z.object({
  start: z.number().finite().optional().catch(undefined),
  end: z.number().finite().optional().catch(undefined),
})

/** The alternative payload keyed by marker name rather than an event list. */
const SecondsBasedMarkersSchema = z
  .object({
    intro: SecondsBasedMarkerSchema.optional().catch(undefined),
    recap: SecondsBasedMarkerSchema.optional().catch(undefined),
    credits: SecondsBasedMarkerSchema.optional().catch(undefined),
    preview: SecondsBasedMarkerSchema.optional().catch(undefined),
  })
  .catch({})

type SecondsBasedMarker = z.infer<typeof SecondsBasedMarkerSchema>

/** Marker names that mark a payload as seconds-based rather than event-based. */
const MARKER_KEYS = ['intro', 'credits', 'preview', 'recap'] as const

/**
 * Exporters wrap the event list at varying depths; cap the descent. Arrays
 * spend a level of their own during the search, so the cap is set at twice the
 * deepest object nesting worth supporting.
 */
const MAX_SEARCH_DEPTH = 24

interface IntroSkipperImportOptions {
  itemId: string
  /** Runtime of the item, used to close out open-ended credits markers. */
  maxDurationSeconds?: number
}

/** Outcome of decoding one clipboard payload into importable segments. */
interface IntroSkipperImportResult {
  segments: Array<Segment>
  skipped: number
  /** Event types the payload used that this importer does not recognise. */
  unknownTypes: Array<string>
  /** The translation key saying why there are no segments. */
  error?:
    | 'editor.clipboardEmpty'
    | 'editor.clipboardNotJson'
    | 'editor.clipboardNoSegments'
}

/** Intro Skipper's event names and the segment types a copy writes. */
const EVENT_TYPE_TO_SEGMENT_TYPE = {
  SKIP_INTRO: 'Intro',
  SKIP_RECAP: 'Recap',
  END_CREDITS: 'Outro',
  INTRO: 'Intro',
  OUTRO: 'Outro',
  RECAP: 'Recap',
  PREVIEW: 'Preview',
  COMMERCIAL: 'Commercial',
  UNKNOWN: 'Unknown',
} satisfies Record<string, MediaSegmentType>

/** True for a duration the caller actually knows. */
const isUsableDuration = (seconds: number | undefined): seconds is number =>
  seconds !== undefined && Number.isFinite(seconds) && seconds > 0

const msToSeconds = (ms: number): number => ms / 1000
const secondsToMs = (seconds: number): number => Math.round(seconds * 1000)

const getEventTimingMs = (
  event: IntroSkipperEvent,
  type: MediaSegmentType,
  maxDurationSeconds: number | undefined,
): { startMs: number; endMs: number } | null => {
  // Intentionally ignore `intervals` for import.
  const startMs = event.startTimeMs
  if (startMs === undefined) return null
  if (event.endTimeMs !== undefined) return { startMs, endMs: event.endTimeMs }

  // An open-ended Outro runs until media end; if duration is known, use it.
  return type === 'Outro' && isUsableDuration(maxDurationSeconds)
    ? { startMs, endMs: maxDurationSeconds * 1000 }
    : { startMs, endMs: startMs + 1000 }
}

const getEventSegmentType = (
  eventType: string | undefined,
): MediaSegmentType | undefined =>
  eventType === undefined
    ? undefined
    : lookup(EVENT_TYPE_TO_SEGMENT_TYPE, eventType.trim().toUpperCase())

const looksLikeSingleEventObject = (value: JsonRecord): boolean =>
  'startTimeMs' in value || 'endTimeMs' in value || 'eventType' in value

/** Finds the first `events` array anywhere in the payload, depth-first. */
const findNestedEventsArray = (
  value: JsonValue,
  depth = 0,
): Array<JsonValue> | null => {
  if (depth > MAX_SEARCH_DEPTH) return null

  // An array holds no `events` key of its own, but its elements may.
  if (Array.isArray(value)) {
    for (const element of value) {
      const found = findNestedEventsArray(element, depth + 1)
      if (found) return found
    }
    return null
  }

  if (!isJsonRecord(value)) return null

  const direct = value.events
  if (Array.isArray(direct)) return direct

  for (const child of Object.values(value)) {
    const found = findNestedEventsArray(child, depth + 1)
    if (found) return found
  }

  return null
}

/** Converts clipboard JSON text (Intro Skipper style) into segments. */
export function introSkipperClipboardTextToSegments(
  text: string,
  options: IntroSkipperImportOptions,
): IntroSkipperImportResult {
  if (!text.trim())
    return {
      segments: [],
      skipped: 0,
      unknownTypes: [],
      error: 'editor.clipboardEmpty',
    }

  let parsed: JsonValue
  try {
    parsed = JSON.parse(text)
  } catch {
    return {
      segments: [],
      skipped: 0,
      unknownTypes: [],
      error: 'editor.clipboardNotJson',
    }
  }

  // Alternative format: seconds-based markers object
  // Example:
  // { "intro": {"start": 392, "end": 483}, "credits": {"start": 1331, "end": 1422}, "preview": {...} }
  if (isJsonRecord(parsed)) {
    if (MARKER_KEYS.some((key) => key in parsed)) {
      // Decoding a record cannot reject: `.catch` on the schema itself, and on
      // every field, guarantees a value. Gating the branch on the decode
      // instead would silently reroute a marker payload to the event path.
      const markers = SecondsBasedMarkersSchema.parse(parsed)
      const markerToSegment = (
        marker: SecondsBasedMarker | undefined,
        type: MediaSegmentType,
      ): Segment | null => {
        if (!marker) return null

        const startSeconds = marker.start
        if (startSeconds === undefined) return null

        const endSeconds =
          marker.end ??
          (type === 'Outro' && isUsableDuration(options.maxDurationSeconds)
            ? options.maxDurationSeconds
            : startSeconds + 1)

        const segment: Segment = {
          id: generateUUID(),
          itemId: options.itemId,
          type,
          startSeconds,
          endSeconds,
        }

        if (!isValidImportedSegment(segment, options.maxDurationSeconds)) {
          return null
        }
        return segment
      }

      const candidates: Array<Segment | null> = [
        markerToSegment(markers.recap, 'Recap'),
        markerToSegment(markers.intro, 'Intro'),
        markerToSegment(markers.credits, 'Outro'),
        markerToSegment(markers.preview, 'Preview'),
      ]

      const segments = candidates.filter((entry) => entry !== null)
      const skipped = candidates.length - segments.length

      return {
        segments: segments.sort(sortSegmentsByStart),
        skipped,
        unknownTypes: [],
        error: segments.length === 0 ? 'editor.clipboardNoSegments' : undefined,
      }
    }
  }

  // `events` is optional: accept wrapper object, raw array, or a single event object
  const eventNodes: Array<JsonValue> | null = Array.isArray(parsed)
    ? parsed
    : isJsonRecord(parsed)
      ? (findNestedEventsArray(parsed) ??
        (looksLikeSingleEventObject(parsed) ? [parsed] : null))
      : null

  if (!eventNodes) {
    return {
      segments: [],
      skipped: 0,
      unknownTypes: [],
      error: 'editor.clipboardNoSegments',
    }
  }

  const segments: Array<Segment> = []
  const unknownTypesSet = new Set<string>()
  let skipped = 0

  for (const node of eventNodes) {
    const decoded = IntroSkipperEventSchema.safeParse(node)
    if (!decoded.success) {
      skipped += 1
      continue
    }

    const event = decoded.data
    const type = getEventSegmentType(event.eventType)
    if (!type) {
      skipped += 1
      // Track unknown event types for user feedback
      const rawType = event.eventType?.trim()
      if (rawType) unknownTypesSet.add(rawType)
      continue
    }

    const timing = getEventTimingMs(event, type, options.maxDurationSeconds)
    if (!timing) {
      skipped += 1
      continue
    }

    const segment: Segment = {
      id: generateUUID(),
      itemId: options.itemId,
      type,
      startSeconds: msToSeconds(timing.startMs),
      endSeconds: msToSeconds(timing.endMs),
    }

    if (!isValidImportedSegment(segment, options.maxDurationSeconds)) {
      skipped += 1
      continue
    }

    segments.push(segment)
  }

  return {
    segments: segments.sort(sortSegmentsByStart),
    skipped,
    unknownTypes: [...unknownTypesSet],
    error: segments.length === 0 ? 'editor.clipboardNoSegments' : undefined,
  }
}

function isValidImportedSegment(
  segment: Segment,
  maxDurationSeconds?: number,
): boolean {
  // A copy rounds to milliseconds, so the media's own end can land just past
  // it. The import places every range inside the media.
  const runtimeSeconds = isUsableDuration(maxDurationSeconds)
    ? maxDurationSeconds + msToSeconds(1)
    : 0
  return (
    rangeError(
      { start: segment.startSeconds, end: segment.endSeconds },
      { runtimeSeconds },
    ) === null
  )
}

/** The segments as JSON that introSkipperClipboardTextToSegments reads back. */
export const segmentsToIntroSkipperClipboardText = (
  segments: Array<Segment>,
): string =>
  JSON.stringify(
    segments.toSorted(sortSegmentsByStart).map((segment) => ({
      startTimeMs: secondsToMs(segment.startSeconds),
      endTimeMs: secondsToMs(segment.endSeconds),
      eventType: segment.type ?? 'Unknown',
    })),
    null,
    '\t',
  )
