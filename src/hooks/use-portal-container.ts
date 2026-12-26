import { useSyncExternalStore } from 'react'

function subscribe(listener: () => void) {
  document.addEventListener('fullscreenchange', listener)
  return () => document.removeEventListener('fullscreenchange', listener)
}

/** Where menus and dialogs go: the body, or the fullscreen element, as nothing outside it shows. */
export function usePortalContainer(): HTMLElement | undefined {
  return useSyncExternalStore(subscribe, () =>
    document.fullscreenElement instanceof HTMLElement
      ? document.fullscreenElement
      : undefined,
  )
}
