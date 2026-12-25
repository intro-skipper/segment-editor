import type { RangeErrorKey, RangeRules, SegmentRange } from './segment-range'
import { rangeError } from './segment-range'

const TIME_TEXT_REGEX = /^-?[\d:.,eE+\- ]+$/
const TIME_MULTIPLIERS = [1, 60, 3600] as const

/** Seconds from `83.5`, `1:23.5`, `1:01:23,5` or `1 01 23`; null for anything else. */
function parseTimeText(text: string): number | null {
  const trimmed = text.trim()
  if (!TIME_TEXT_REGEX.test(trimmed)) return null
  const parts = trimmed.split(trimmed.includes(':') ? ':' : ' ').filter(Boolean)
  if (parts.length > TIME_MULTIPLIERS.length) return null
  const seconds = parts
    .reverse()
    .reduce(
      (sum, part, index) =>
        sum + Number(part.replace(',', '.')) * TIME_MULTIPLIERS[index],
      0,
    )
  return Number.isFinite(seconds) ? seconds : null
}

/** The time typed for one boundary of `range`, or the translation key saying why it is unusable. */
export function readTimeText(
  text: string,
  boundary: keyof SegmentRange,
  range: SegmentRange,
  rules: RangeRules,
):
  | { seconds: number }
  | {
      error:
        | RangeErrorKey
        | 'validation.startNotNumber'
        | 'validation.endNotNumber'
    } {
  const seconds = parseTimeText(text)
  if (seconds === null) {
    return {
      error:
        boundary === 'start'
          ? 'validation.startNotNumber'
          : 'validation.endNotNumber',
    }
  }
  // An end the server stores past the media must not block typing a start.
  const error = rangeError(
    { ...range, [boundary]: seconds },
    boundary === 'start' ? { runtimeSeconds: 0 } : rules,
  )
  return error === null ? { seconds } : { error }
}
