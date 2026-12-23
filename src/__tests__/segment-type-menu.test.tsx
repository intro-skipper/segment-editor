/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { SegmentTypeMenu } from '@/components/segment/SegmentTypeMenu'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

afterEach(cleanup)

it('offers only the types Intro Skipper can save', async () => {
  render(
    <SegmentTypeMenu onSelect={vi.fn()} render={<button type="button" />}>
      Add
    </SegmentTypeMenu>,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Add' }))

  const items = await screen.findAllByRole('menuitem')
  expect(items.map((item) => item.textContent)).toEqual([
    'segmentType.Intro',
    'segmentType.Outro',
    'segmentType.Preview',
    'segmentType.Recap',
    'segmentType.Commercial',
  ])
})
