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
import { useHotkey } from '@tanstack/react-hotkeys'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { RootComponent } from '@/routes/-root-components'

vi.mock('@/components/Header', () => ({ default: () => null }))

it('ignores shortcuts while Jellyfin shows another page or a menu has the focus', async () => {
  document.body.innerHTML = `
    <div id="editorPage"><div id="segment-editor-root"></div></div>
    <div id="indexPage"></div>`
  const show = (id: string) =>
    act(() => {
      document
        .getElementById(id)
        ?.dispatchEvent(new CustomEvent('viewshow', { bubbles: true }))
    })
  const onSpace = vi.fn()
  const rootRoute = createRootRoute({ component: RootComponent })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: function Player() {
      useHotkey('Space', onSpace)
      return 'player'
    },
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider
        router={createRouter({
          routeTree: rootRoute.addChildren([indexRoute]),
          history: createMemoryHistory({ initialEntries: ['/'] }),
        })}
      />
    </QueryClientProvider>,
    { container: document.getElementById('segment-editor-root') ?? undefined },
  )
  await screen.findByText('player')
  // False when a listener has taken the key from the page.
  const pressSpace = () =>
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' })

  expect(pressSpace()).toBe(false)
  expect(onSpace).toHaveBeenCalledTimes(1)

  show('indexPage')
  expect(pressSpace()).toBe(true)
  expect(onSpace).toHaveBeenCalledTimes(1)

  show('editorPage')
  expect(pressSpace()).toBe(false)
  expect(onSpace).toHaveBeenCalledTimes(2)

  // Nor while a menu has the focus.
  const menu = document.createElement('div')
  menu.role = 'menu'
  menu.tabIndex = -1
  document.body.append(menu)
  menu.focus()
  fireEvent.keyDown(menu, { key: ' ', code: 'Space' })
  expect(onSpace).toHaveBeenCalledTimes(2)
})
