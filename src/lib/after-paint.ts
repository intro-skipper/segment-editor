/** Runs `run` once the browser has painted what is pending, so work that takes long does not hold that back. */
export function afterPaint(run: () => void): void {
  requestAnimationFrame(() => setTimeout(run))
}
