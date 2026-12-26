/**
 * @vitest-environment jsdom
 */

import { expect, it } from 'vitest'

it('starts in the language chosen in the settings', async () => {
  localStorage.setItem(
    'segment-editor-app',
    JSON.stringify({ state: { locale: 'de' }, version: 4 }),
  )
  const { default: i18n } = await import('@/i18n/config')
  expect(i18n.language).toBe('de')
  // The import takes seconds on a busy machine.
}, 20_000)
