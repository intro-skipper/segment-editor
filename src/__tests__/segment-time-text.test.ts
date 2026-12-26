import { describe, expect, it } from 'vitest'
import { readTimeText } from '@/lib/segment-time-text'

const RULES = { runtimeSeconds: 7200 }

describe('readTimeText', () => {
  it.each([
    ['1331.5', 1331.5],
    ['22:11.5', 1331.5],
    ['22:11,5', 1331.5],
    ['1:01:01', 3661],
    ['1 01 01', 3661],
    // On the way to 1:23, which must not flash an error.
    ['1:', 1],
  ])('reads %s', (text, seconds) => {
    expect(readTimeText(text, RULES)).toEqual({ seconds })
  })

  it.each([
    ['', 'validation.notATime'],
    ['12x', 'validation.notATime'],
    [':', 'validation.notATime'],
    ['1::2', 'validation.notATime'],
    ['-0:30', 'validation.negative'],
    ['1e2', 'validation.notATime'],
    ['1:2:3:4', 'validation.notATime'],
    ['-1', 'validation.negative'],
    ['2:00:01', 'validation.afterMedia'],
  ] as const)('rejects "%s"', (text, error) => {
    expect(readTimeText(text, RULES)).toEqual({ error })
  })
})
