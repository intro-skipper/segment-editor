import type { RangeRules } from './segment-range'
import { maxEndSeconds } from './segment-range'

const TIME_TEXT_REGEX = /^-?(?!.*::)[\d:., ]*\d[\d:., ]*$/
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
  if (!Number.isFinite(seconds)) return null
  // -0:30 has its sign on a part that is zero.
  return trimmed.startsWith('-') ? -Math.abs(seconds) : seconds
}

export type TimeTextError =
  | 'validation.notATime'
  | 'validation.negative'
  | 'validation.afterMedia'

/** The time typed for a boundary, or the translation key saying why it is unusable. */
export function readTimeText(
  text: string,
  rules: RangeRules,
): { seconds: number } | { error: TimeTextError } {
  const seconds = parseTimeText(text)
  if (seconds === null) return { error: 'validation.notATime' }
  if (seconds < 0) return { error: 'validation.negative' }
  if (seconds > maxEndSeconds(rules)) return { error: 'validation.afterMedia' }
  return { seconds }
}
