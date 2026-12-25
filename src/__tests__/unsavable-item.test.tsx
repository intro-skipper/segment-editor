/**
 * @vitest-environment jsdom
 */

import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import '@/i18n/config'
import { PlayerEditor } from '@/components/player/PlayerEditor'
import { segmentsToIntroSkipperClipboardText } from '@/services/plugins/intro-skipper'
import { useAppStore } from '@/stores/app-store'
import { fakeSegmentServer, segment } from './helpers/fake-segment-server'

const ITEM_ID = '6872cc2e-33a9-909b-7b2d-07ab03abcb03'
const NOTICE = 'This server cannot save segments for this item.'

/** The editor at '/', on the segment list alone, with another page at '/other'. */
function renderEditor() {
  useAppStore.getState().setShowVideoPlayer(false)
  const rootRoute = createRootRoute()
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: '/',
        component: () => (
          <PlayerEditor
            item={{ Id: ITEM_ID, Type: 'Audio', RunTimeTicks: 1_800_000_000 }}
          />
        ),
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: '/other',
        component: () => 'other page',
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { leave: () => act(() => router.history.push('/other')) }
}

afterEach(() => {
  vi.restoreAllMocks()
})

it('says that an item cannot be saved, and still lets its segments be edited', async () => {
  const server = fakeSegmentServer({ itemId: ITEM_ID, bulk: false })
  // The editor read comes first; the core read after it is let through.
  server.fail('GET', 404, { times: 1 })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      readText: async () =>
        segmentsToIntroSkipperClipboardText([segment('a', 'Intro', 10, 20)]),
    },
  })
  const { leave } = renderEditor()

  const actions = within(
    await screen.findByRole('toolbar', { name: 'Segment actions' }),
  )
  await actions.findByText(NOTICE)
  fireEvent.click(actions.getByRole('button', { name: /paste/i }))
  await actions.findByRole('button', { name: 'Discard' })

  expect(actions.getByText(NOTICE)).toBeTruthy()
  expect(actions.getByRole('button', { name: /save/i })).toHaveProperty(
    'disabled',
    true,
  )
  fireEvent.keyDown(document.body, { key: 's', code: 'KeyS', ctrlKey: true })

  leave()
  const dialog = within(await screen.findByRole('alertdialog'))
  expect(dialog.queryByRole('button', { name: /save/i })).toBeNull()
  fireEvent.click(dialog.getByRole('button', { name: 'Discard' }))
  await screen.findByText('other page')
  expect(server.writes()).toEqual([])
})
