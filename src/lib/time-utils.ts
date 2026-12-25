/**
 * Time conversion and formatting utilities.
 * Jellyfin uses .NET ticks (100-nanosecond intervals) for time values.
 * 1 tick = 100 nanoseconds = 0.0000001 seconds
 * 1 second = 10,000,000 ticks
 */

import { JELLYFIN_CONFIG } from './constants'

/** Maximum safe tick value to prevent overflow */
const MAX_SAFE_TICKS = Number.MAX_SAFE_INTEGER

/** Maximum safe seconds value (roughly 285 years) */
const MAX_SAFE_SECONDS = MAX_SAFE_TICKS / JELLYFIN_CONFIG.TICKS_PER_SECOND

/** Minimum valid time value (0) */
const MIN_TIME_VALUE = 0

/**
 * Safely reduces a value to a finite number.
 * Returns 0 for null, undefined, NaN, Infinity, and non-numeric strings.
 * Strings are coerced rather than discarded because some server
 * configurations serialize Int64 tick fields as JSON strings even though the
 * DTOs type them as numbers.
 * @param value - The value to make safe
 * @returns A finite number, or 0 for invalid inputs
 */
function toSafeNumber(value: number | string | null | undefined): number {
  if (value === null || value === undefined) return 0
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) ? num : 0
}

/**
 * Clamps a number to a valid time range [0, max].
 * @param value - The value to clamp
 * @param max - Maximum allowed value (defaults to MAX_SAFE_SECONDS)
 * @returns Clamped value within valid range
 */
function clampToTimeRange(
  value: number,
  max: number = MAX_SAFE_SECONDS,
): number {
  const safeValue = toSafeNumber(value)
  const safeMax = toSafeNumber(max)
  return Math.max(MIN_TIME_VALUE, Math.min(safeValue, safeMax))
}

/**
 * Converts .NET ticks to seconds.
 * Returns 0 for invalid inputs (null, undefined, NaN, Infinity, negative).
 * Accepts a string because this is the boundary where server-supplied ticks
 * enter, and Int64 fields can arrive JSON-encoded as strings.
 * @param ticks - Tick value to convert
 * @returns Seconds value, clamped to valid range [0, MAX_SAFE_SECONDS]
 */
export function ticksToSeconds(
  ticks: number | string | null | undefined,
): number {
  const safeTicks = toSafeNumber(ticks)
  if (safeTicks < MIN_TIME_VALUE) return 0
  if (safeTicks > MAX_SAFE_TICKS) return MAX_SAFE_SECONDS
  return safeTicks / JELLYFIN_CONFIG.TICKS_PER_SECOND
}

/**
 * Converts seconds to .NET ticks.
 * Returns 0 for invalid inputs (null, undefined, NaN, Infinity, negative).
 * Clamps to MAX_SAFE_INTEGER to prevent overflow.
 * @param seconds - Seconds value to convert
 * @returns Tick value, clamped to valid range [0, MAX_SAFE_TICKS]
 */
export function secondsToTicks(seconds: number | null | undefined): number {
  const safeSeconds = toSafeNumber(seconds)
  if (safeSeconds < MIN_TIME_VALUE) return 0
  if (safeSeconds > MAX_SAFE_SECONDS) return MAX_SAFE_TICKS
  return Math.round(safeSeconds * JELLYFIN_CONFIG.TICKS_PER_SECOND)
}

/**
 * Formats seconds into a time string like '01:20:15.123' or '20:15.123'.
 * Returns '00:00.000' for invalid inputs (NaN, Infinity, negative).
 * @param timeInSeconds - Time value in seconds
 * @returns Formatted time string
 */
export function formatTime(timeInSeconds: number): string {
  const totalMs = Math.round(clampToTimeRange(timeInSeconds) * 1000)
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')

  const hours = Math.floor(totalMs / 3_600_000)
  const minutes = Math.floor(totalMs / 60_000) % 60
  const seconds = Math.floor(totalMs / 1000) % 60
  const clock = `${pad(minutes)}:${pad(seconds)}.${pad(totalMs % 1000, 3)}`

  return hours > 0 ? `${pad(hours)}:${clock}` : clock
}

/**
 * Formats seconds into a human-readable time string like '1h 10m 20s'.
 * Returns '0s' for invalid inputs (NaN, Infinity, negative).
 * @param timeInSeconds - Time value in seconds
 * @returns Human-readable time string
 */
export function formatReadableTime(timeInSeconds: number): string {
  const time = Math.round(clampToTimeRange(timeInSeconds) * 10) / 10

  const hours = Math.floor(time / 3600)
  const minutes = Math.floor((time % 3600) / 60)
  const seconds = Number((time % 60).toFixed(1))

  const parts = [
    hours > 0 ? `${hours}h` : null,
    minutes > 0 ? `${minutes}m` : null,
    seconds > 0 || (!hours && !minutes) ? `${seconds}s` : null,
  ].filter((part) => part !== null)

  return parts.join(' ')
}

/**
 * Formats seconds as a compact clock time like '1:54' or '1:01:05'
 * (no milliseconds). Returns '0:00' for invalid inputs.
 * @param timeInSeconds - Time value in seconds
 * @returns Compact clock time string
 */
export function formatCompactTime(timeInSeconds: number): string {
  const time = Math.floor(clampToTimeRange(timeInSeconds))

  const hours = Math.floor(time / 3600)
  const minutes = Math.floor((time % 3600) / 60)
  const seconds = time % 60
  const ss = String(seconds).padStart(2, '0')

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`
  }
  return `${minutes}:${ss}`
}

/**
 * Parses a frame rate value into frames per second.
 * Supports numeric values and rational strings like "24000/1001".
 * Returns null for invalid, zero, or negative values.
 */
export function parseFrameRate(
  value: string | number | null | undefined,
): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null
  }

  if (typeof value !== 'string') return null

  const trimmed = value.trim()
  if (!trimmed) return null

  if (trimmed.includes('/')) {
    const [numeratorText, denominatorText] = trimmed.split('/', 2)
    const numerator = Number(numeratorText)
    const denominator = Number(denominatorText)
    if (
      Number.isFinite(numerator) &&
      Number.isFinite(denominator) &&
      numerator > 0 &&
      denominator > 0
    ) {
      return numerator / denominator
    }
    return null
  }

  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

/**
 * Snaps a timestamp to the nearest frame boundary.
 * Returns the original value when frameStep is invalid.
 */
export function snapToFrame(
  seconds: number,
  frameStep: number | null | undefined,
): number {
  const safeSeconds = toSafeNumber(seconds)
  const safeFrameStep = toSafeNumber(frameStep)

  if (safeFrameStep <= 0) return safeSeconds

  const frameIndex = Math.round(safeSeconds / safeFrameStep)
  const snapped = frameIndex * safeFrameStep

  return Number(snapped.toFixed(9))
}

/** Containers store frame times rounded, MKV to the millisecond. */
const FRAME_START_TOLERANCE_SECONDS = 0.001

/** The start of the frame a video shows at `seconds`. */
export function shownFrameStart(seconds: number, frameStep: number): number {
  if (frameStep <= 0) return seconds
  return snapToFrame(
    Math.floor((seconds + FRAME_START_TOLERANCE_SECONDS) / frameStep) *
      frameStep,
    frameStep,
  )
}
