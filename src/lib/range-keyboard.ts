/**
 * Keyboard navigation utilities.
 * Consolidates duplicated keyboard handling patterns from SegmentSlider and PlayerScrubber.
 */

import { SEGMENT_CONFIG } from './constants'

const { KEYBOARD_STEP_FINE, KEYBOARD_STEP_COARSE } = SEGMENT_CONFIG

interface RangeKeyboardConfig {
  min: number
  max: number
  value: number
  /** Fine step size (default: KEYBOARD_STEP_FINE) */
  stepFine?: number
  /** Coarse step size when shift is held (default: KEYBOARD_STEP_COARSE) */
  stepCoarse?: number
}

interface RangeKeyboardResult {
  handled: boolean
  newValue: number
}

/**
 * Handles keyboard navigation for range inputs (sliders).
 * Supports Arrow keys, Home/End with consistent step sizes.
 *
 * @param key - The keyboard key pressed
 * @param shiftKey - Whether shift is held (for coarse steps)
 * @param config - Range configuration
 * @returns Result with handled flag and new value
 */
export function handleRangeKeyboard(
  key: string,
  shiftKey: boolean,
  config: RangeKeyboardConfig,
): RangeKeyboardResult {
  const {
    min,
    max,
    value,
    stepFine = KEYBOARD_STEP_FINE,
    stepCoarse = KEYBOARD_STEP_COARSE,
  } = config
  const step = shiftKey ? stepCoarse : stepFine

  let newValue = value
  let handled = true

  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      newValue = Math.max(min, value - step)
      break
    case 'ArrowRight':
    case 'ArrowUp':
      newValue = Math.min(max, value + step)
      break
    case 'Home':
      newValue = min
      break
    case 'End':
      newValue = max
      break
    default:
      handled = false
  }

  return { handled, newValue }
}
