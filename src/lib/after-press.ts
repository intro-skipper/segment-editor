let isPressed = false
const waiting = new Set<() => void>()

function release() {
  isPressed = false
  for (const run of waiting) {
    waiting.delete(run)
    run()
  }
}

// On touch screens too, these mouse events surround the moment a tap moves the focus.
window.addEventListener('mousedown', () => (isPressed = true), true)
window.addEventListener('mouseup', () => setTimeout(release), true)
// Ahead of the handlers of what was clicked.
window.addEventListener('click', release, true)

/**
 * Runs `run` now, or once the mouse button held down is up. A press moves the
 * focus before the click: what moves elements on blur would otherwise pull the
 * pressed one from under the pointer, and the click would be lost.
 */
export function afterPress(run: () => void): void {
  if (isPressed) waiting.add(run)
  else run()
}
