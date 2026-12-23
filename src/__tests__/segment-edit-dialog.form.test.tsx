/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { asElement } from './helpers/dom'
import { lookup } from '@/lib/utils'
import { resolveTranslation } from './helpers/i18n-mock'
import type { TranslationArg } from './helpers/i18n-mock'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Segment } from '@/types/segment'
import { SegmentEditDialog } from '@/components/segment/SegmentEditDialog'

const clipboardWriteTextMock = vi.fn<(text: string) => Promise<void>>()

const translations = {
  close: 'Close',
  'editor.copy': 'Copy',
  'editor.delete': 'Delete',
  'editor.saveSegment': 'Save segment',
  'editor.slider.title': 'Segment details',
  'segment.duration': 'Duration',
  'segment.edit': 'Edit segment',
  'segment.end': 'End',
  'segment.start': 'Start',
  'segment.type': 'Type',
  no: 'No',
  yes: 'Yes',
}

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { changeLanguage: vi.fn(), language: 'en-US' },
    t: (key: string, fallback?: TranslationArg) =>
      lookup(translations, key) ?? resolveTranslation(key, fallback),
  }),
}))

vi.mock('@/services/plugins/intro-skipper', () => ({
  segmentsToIntroSkipperClipboardText: (segments: Array<Segment>) =>
    JSON.stringify(segments),
}))

vi.mock('@/lib/notifications', () => ({
  showNotification: vi.fn(),
}))

function createSegment(overrides: Partial<Segment> = {}): Segment {
  return {
    endSeconds: 25,
    id: 'segment-1',
    startSeconds: 10,
    type: 'Intro',
    ...overrides,
  }
}

function getInput(label: string): HTMLInputElement {
  const element = screen.getByLabelText(label)
  if (!(element instanceof HTMLInputElement)) {
    throw new TypeError(`Expected input for label: ${label}`)
  }
  return element
}

function SegmentEditDialogHarness() {
  const [open, setOpen] = React.useState(true)
  const [segment, setSegment] = React.useState(() =>
    createSegment({ endSeconds: 25, startSeconds: 10 }),
  )
  const onSave = vi.fn()
  const onDelete = vi.fn()

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Reopen dialog
      </button>
      <button
        type="button"
        onClick={() =>
          setSegment(
            createSegment({
              endSeconds: 40,
              id: 'segment-2',
              startSeconds: 20,
            }),
          )
        }
      >
        Load second segment
      </button>
      <SegmentEditDialog
        open={open}
        segment={segment}
        onClose={() => setOpen(false)}
        onDelete={onDelete}
        onSave={onSave}
      />
    </>
  )
}

describe('SegmentEditDialog TanStack Form migration', () => {
  beforeEach(() => {
    clipboardWriteTextMock.mockReset()
    clipboardWriteTextMock.mockResolvedValue(undefined)
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWriteTextMock },
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('rejects invalid ranges and prevents save', async () => {
    const onSave = vi.fn()

    render(
      <SegmentEditDialog
        open
        segment={createSegment()}
        onClose={vi.fn()}
        onDelete={vi.fn()}
        onSave={onSave}
      />,
    )

    fireEvent.change(screen.getByLabelText('Start'), {
      target: { value: '20' },
    })
    fireEvent.change(screen.getByLabelText('End'), {
      target: { value: '5' },
    })

    await screen.findByText('validation.startNotBeforeEnd')

    const saveButton = asElement(
      screen.getByRole('button', { name: 'Save segment' }),
      HTMLButtonElement,
    )
    expect(saveButton.disabled).toBe(true)
    fireEvent.click(saveButton)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('saves valid time-string drafts as parsed segment values', async () => {
    const onSave = vi.fn()

    render(
      <SegmentEditDialog
        open
        segment={createSegment()}
        onClose={vi.fn()}
        onDelete={vi.fn()}
        onSave={onSave}
      />,
    )

    fireEvent.change(screen.getByLabelText('Start'), {
      target: { value: '1:02.5' },
    })
    fireEvent.change(screen.getByLabelText('End'), {
      target: { value: '2:03.75' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save segment' }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          endSeconds: 123.75,
          startSeconds: 62.5,
          type: 'Intro',
        }),
      )
    })
  })

  it("keeps another provider's Unknown type when only its times change", async () => {
    const onSave = vi.fn()

    render(
      <SegmentEditDialog
        open
        segment={createSegment({ type: 'Unknown' })}
        onClose={vi.fn()}
        onDelete={vi.fn()}
        onSave={onSave}
      />,
    )

    fireEvent.change(screen.getByLabelText('Start'), {
      target: { value: '12' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save segment' }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ startSeconds: 12, type: 'Unknown' }),
      )
    })
  })

  it('resets to the new segment values when reopening after prop changes', async () => {
    render(<SegmentEditDialogHarness />)

    const startInput = asElement(
      screen.getByLabelText('Start'),
      HTMLInputElement,
    )
    fireEvent.change(startInput, { target: { value: '12' } })
    expect(startInput.value).toBe('12')

    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    fireEvent.click(screen.getByRole('button', { name: 'Load second segment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reopen dialog' }))

    await waitFor(() => {
      expect(getInput('Start').value).toBe('20')
      expect(getInput('End').value).toBe('40')
    })
  })

  it('keeps copy and delete scoped to the persisted segment until save', async () => {
    const onDelete = vi.fn()
    const segment = createSegment()

    render(
      <SegmentEditDialog
        open
        segment={segment}
        onClose={vi.fn()}
        onDelete={onDelete}
        onSave={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByLabelText('Start'), {
      target: { value: '12' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))

    await waitFor(() => {
      expect(clipboardWriteTextMock).toHaveBeenCalledTimes(1)
    })

    // The waitFor above already proved the clipboard was written once.
    const copiedSegments: Array<Segment> = JSON.parse(
      clipboardWriteTextMock.mock.calls[0][0],
    )
    expect(copiedSegments[0]?.startSeconds).toBe(segment.startSeconds)

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))

    expect(onDelete).toHaveBeenCalledWith(
      expect.objectContaining({
        id: segment.id,
        startSeconds: segment.startSeconds,
      }),
    )
  })
})
