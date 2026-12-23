import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import type { Segment } from '@/types/segment'
import {
  introSkipperClipboardTextToSegments,
  segmentsToIntroSkipperClipboardText,
} from '@/services/plugins/intro-skipper'

describe('Intro Skipper clipboard import', () => {
  it('converts events JSON into segments', () => {
    const text = JSON.stringify({
      events: [
        {
          startTimeMs: 3673000,
          eventType: 'END_CREDITS',
          intervals: [{ startTimeMs: 3673000 }],
        },
        {
          startTimeMs: 3673000,
          eventType: 'NEXT_UP',
          intervals: [{ startTimeMs: 3673000 }],
        },
        {
          startTimeMs: 7000,
          endTimeMs: 120000,
          eventType: 'SKIP_RECAP',
          intervals: [{ startTimeMs: 7000, endTimeMs: 120000 }],
        },
        {
          startTimeMs: 121000,
          endTimeMs: 174000,
          eventType: 'SKIP_INTRO',
          intervals: [{ startTimeMs: 121000, endTimeMs: 174000 }],
        },
      ],
    })

    const result = introSkipperClipboardTextToSegments(text, {
      itemId: 'item-1',
      maxDurationSeconds: 10_000,
    })

    expect(result.error).toBeUndefined()
    expect(result.segments).toHaveLength(3)
    expect(result.skipped).toBe(1)

    // Sorted by start time
    expect(result.segments[0]?.type).toBe('Recap')
    expect(result.segments[0]?.startSeconds).toBeCloseTo(7, 5)
    expect(result.segments[0]?.endSeconds).toBeCloseTo(120, 5)

    expect(result.segments[1]?.type).toBe('Intro')
    expect(result.segments[1]?.startSeconds).toBeCloseTo(121, 5)
    expect(result.segments[1]?.endSeconds).toBeCloseTo(174, 5)

    // END_CREDITS without endTimeMs runs until media end (maxDurationSeconds)
    expect(result.segments[2]?.type).toBe('Outro')
    expect(result.segments[2]?.startSeconds).toBeCloseTo(3673, 5)
    expect(result.segments[2]?.endSeconds).toBeCloseTo(10_000, 5)
  })

  it('skips events that end past the media or before they start', () => {
    const text = JSON.stringify({
      events: [
        { startTimeMs: 7000, endTimeMs: 12000, eventType: 'SKIP_RECAP' },
        { startTimeMs: 9000, endTimeMs: 11000_000, eventType: 'SKIP_INTRO' },
        { startTimeMs: 50000, endTimeMs: 40000, eventType: 'SKIP_INTRO' },
      ],
    })

    const result = introSkipperClipboardTextToSegments(text, {
      itemId: 'item-1',
      maxDurationSeconds: 10_000,
    })

    expect(result.segments.map((s) => s.type)).toEqual(['Recap'])
    expect(result.skipped).toBe(2)
  })

  it('imports when JSON is a raw events array (no wrapper)', () => {
    const text = JSON.stringify([
      {
        startTimeMs: 7000,
        endTimeMs: 120000,
        eventType: 'SKIP_RECAP',
        intervals: [{ startTimeMs: 7000, endTimeMs: 120000 }],
      },
    ])

    const result = introSkipperClipboardTextToSegments(text, {
      itemId: 'item-1',
      maxDurationSeconds: 10_000,
    })

    expect(result.error).toBeUndefined()
    expect(result.segments).toHaveLength(1)
    expect(result.segments[0]?.type).toBe('Recap')
  })

  it('imports when JSON is a single event object (no wrapper)', () => {
    const text = JSON.stringify({
      startTimeMs: 121000,
      endTimeMs: 174000,
      eventType: 'SKIP_INTRO',
      intervals: [{ startTimeMs: 121000, endTimeMs: 174000 }],
    })

    const result = introSkipperClipboardTextToSegments(text, {
      itemId: 'item-1',
      maxDurationSeconds: 10_000,
    })

    expect(result.error).toBeUndefined()
    expect(result.segments).toHaveLength(1)
    expect(result.segments[0]?.type).toBe('Intro')
  })

  it('imports seconds-based markers object (intro/credits/preview)', () => {
    const text = JSON.stringify({
      credits: {
        end: 1422,
        start: 1331,
        type: 'credits',
      },
      intro: {
        end: 483,
        start: 392,
        type: 'intro',
      },
      preview: {
        end: 1437,
        start: 1422,
        type: 'preview',
      },
    })

    const result = introSkipperClipboardTextToSegments(text, {
      itemId: 'item-1',
      maxDurationSeconds: 10_000,
    })

    expect(result.error).toBeUndefined()
    expect(result.segments).toHaveLength(3)

    // Sorted by start time
    expect(result.segments[0]?.type).toBe('Intro')
    expect(result.segments[0]?.startSeconds).toBeCloseTo(392, 5)
    expect(result.segments[0]?.endSeconds).toBeCloseTo(483, 5)

    expect(result.segments[1]?.type).toBe('Outro')
    expect(result.segments[1]?.startSeconds).toBeCloseTo(1331, 5)
    expect(result.segments[1]?.endSeconds).toBeCloseTo(1422, 5)

    expect(result.segments[2]?.type).toBe('Preview')
    expect(result.segments[2]?.startSeconds).toBeCloseTo(1422, 5)
    expect(result.segments[2]?.endSeconds).toBeCloseTo(1437, 5)
  })

  it('imports when events array is deeply nested', () => {
    const text = JSON.stringify({
      transitionTimecodes: {
        result: {
          events: [
            {
              startTimeMs: 3673000,
              eventType: 'END_CREDITS',
              intervals: [{ startTimeMs: 3673000 }],
            },
            {
              startTimeMs: 3673000,
              eventType: 'NEXT_UP',
              intervals: [{ startTimeMs: 3673000 }],
            },
            {
              startTimeMs: 7000,
              endTimeMs: 120000,
              eventType: 'SKIP_RECAP',
              intervals: [{ startTimeMs: 7000, endTimeMs: 120000 }],
            },
            {
              startTimeMs: 121000,
              endTimeMs: 174000,
              eventType: 'SKIP_INTRO',
              intervals: [{ startTimeMs: 121000, endTimeMs: 174000 }],
            },
          ],
        },
      },
    })

    const result = introSkipperClipboardTextToSegments(text, {
      itemId: 'item-1',
      maxDurationSeconds: 10_000,
    })

    expect(result.error).toBeUndefined()
    expect(result.segments).toHaveLength(3)
    expect(result.skipped).toBe(1)

    expect(result.segments[0]?.type).toBe('Recap')
    expect(result.segments[1]?.type).toBe('Intro')
    expect(result.segments[2]?.type).toBe('Outro')
  })

  it('gives back every copied segment, to the millisecond', async () => {
    const TICKS_PER_SECOND = 10_000_000
    const runtimeArb = fc.integer({ min: 100, max: 100_000_000_000 })
    await fc.assert(
      fc.property(
        runtimeArb.chain((runtimeTicks) =>
          fc.record({
            runtimeTicks: fc.constant(runtimeTicks),
            // Most Outros end where the media does.
            ranges: fc.array(
              fc.tuple(
                fc.constantFrom(
                  'Intro',
                  'Outro',
                  'Preview',
                  'Recap',
                  'Commercial',
                  'Unknown',
                  undefined,
                ),
                fc.integer({ min: 0, max: runtimeTicks }),
                fc.constantFrom(runtimeTicks, Math.ceil(runtimeTicks / 2)),
              ),
              { minLength: 1, maxLength: 6 },
            ),
          }),
        ),
        ({ runtimeTicks, ranges }) => {
          const segments = ranges
            .map(([type, start, end], index) => ({
              id: String(index),
              type,
              startSeconds: start / TICKS_PER_SECOND,
              endSeconds: end / TICKS_PER_SECOND,
            }))
            .filter((s) => s.endSeconds - s.startSeconds > 0.002)
          fc.pre(segments.length > 0)

          const pasted = introSkipperClipboardTextToSegments(
            segmentsToIntroSkipperClipboardText(segments),
            {
              itemId: 'item-1',
              maxDurationSeconds: runtimeTicks / TICKS_PER_SECOND,
            },
          )

          const describeAll = (list: Array<Segment>) =>
            list
              .map(
                (s) =>
                  `${s.type ?? 'Unknown'} ${Math.round(s.startSeconds * 1000)}-${Math.round(s.endSeconds * 1000)}`,
              )
              .toSorted()
          expect(describeAll(pasted.segments)).toEqual(describeAll(segments))
        },
      ),
    )
  })

  it('runs an Outro without an end to the end of the media', () => {
    const { segments } = introSkipperClipboardTextToSegments(
      '[{"startTimeMs":1200000,"eventType":"Outro"}]',
      { itemId: 'item-1', maxDurationSeconds: 1440 },
    )

    expect(segments).toMatchObject([{ startSeconds: 1200, endSeconds: 1440 }])
  })

  it('tracks unknown event types during import', () => {
    const text = JSON.stringify({
      events: [
        {
          startTimeMs: 7000,
          endTimeMs: 120000,
          eventType: 'SKIP_INTRO',
        },
        {
          startTimeMs: 3673000,
          eventType: 'NEXT_UP',
        },
        {
          startTimeMs: 5000000,
          eventType: 'CUSTOM_EVENT',
        },
      ],
    })

    const result = introSkipperClipboardTextToSegments(text, {
      itemId: 'item-1',
      maxDurationSeconds: 10_000,
    })

    expect(result.segments).toHaveLength(1)
    expect(result.skipped).toBe(2)
    expect(result.unknownTypes).toContain('NEXT_UP')
    expect(result.unknownTypes).toContain('CUSTOM_EVENT')
    expect(result.unknownTypes).toHaveLength(2)
  })
})
