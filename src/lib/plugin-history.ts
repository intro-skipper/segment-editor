import { createMemoryHistory } from '@tanstack/react-router'
import type { RouterHistory } from '@tanstack/react-router'

/**
 * In-memory history whose `back` asks the navigation blockers first. The
 * router's own memory history asks them only before a push or a replace, so
 * going back would drop unsaved edits without a question.
 */
export function createPluginHistory(entry: string): RouterHistory {
  const history = createMemoryHistory({ initialEntries: [entry] })
  const hrefs = [entry]
  history.subscribe(({ location }) => {
    hrefs[location.state.__TSR_index] = location.href
  })

  const goBack = history.back
  const askThenGoBack = async (): Promise<void> => {
    const previous = hrefs[history.location.state.__TSR_index - 1]
    for (const { blockerFn } of history._getBlockers()) {
      const isBlocked: unknown = await blockerFn({
        currentLocation: history.location,
        nextLocation: createMemoryHistory({ initialEntries: [previous] })
          .location,
        action: 'BACK',
      })
      if (isBlocked) return
    }
    goBack()
  }
  history.back = () => {
    if (history.canGoBack()) void askThenGoBack()
  }
  return history
}
