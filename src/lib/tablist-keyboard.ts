import type { KeyboardEvent } from 'react'

/** For a `role=tablist`: arrow keys, Home and End focus and select its tabs. */
export function handleTablistKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const tabs = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role=tab]'),
  ]
  const index = tabs.findIndex((tab) => tab === event.target)
  let next: number
  switch (event.key) {
    case 'ArrowLeft':
      next = Math.max(0, index - 1)
      break
    case 'ArrowRight':
      next = Math.min(tabs.length - 1, index + 1)
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = tabs.length - 1
      break
    default:
      return
  }
  event.preventDefault()
  event.stopPropagation()
  tabs[next].focus()
  tabs[next].click()
}
