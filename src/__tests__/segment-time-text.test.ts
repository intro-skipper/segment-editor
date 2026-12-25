import { describe, expect, it } from 'vitest'
import { readTimeText } from '@/lib/segment-time-text'

const RANGE = { start: 10, end: 20 }
const RULES = { runtimeSeconds: 7200 }

describe('readTimeText', () => {
  it.each([
    ['1331.5', 1331.5],
    ['22:11.5', 1331.5],
    ['22:11,5', 1331.5],
    ['1:01:01', 3661],
    ['1 01 01', 3661],
  ])('reads %s', (text, seconds) => {
    expect(readTimeText(text, 'end', RANGE, RULES)).toEqual({ seconds })
  })

  it.each([
    ['start', '', 'validation.startNotNumber'],
    ['start', '12x', 'validation.startNotNumber'],
    ['end', '1:2:3:4', 'validation.endNotNumber'],
    ['start', '-1', 'validation.startNegative'],
    ['end', '-1', 'validation.endNegative'],
    ['start', '20', 'validation.startNotBeforeEnd'],
    ['end', '2:00:01', 'validation.endAfterMedia'],
  ] as const)('rejects the %s "%s"', (boundary, text, error) => {
    expect(readTimeText(text, boundary, RANGE, RULES)).toEqual({ error })
  })

  it('takes a start while the stored end runs past the media', () => {
    expect(
      readTimeText('12', 'start', { start: 10, end: 7201 }, RULES),
    ).toEqual({ seconds: 12 })
  })
})
