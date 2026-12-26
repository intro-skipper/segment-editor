import { useEffect, useEffectEvent, useRef } from 'react'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useIsPageShown } from '@/hooks/use-is-page-shown'
import type { TimestampUpdate } from '@/types/segment'
import { PLAYER_HOTKEYS } from '@/lib/player-shortcuts'
import { usePlaybackEngine } from '@/components/player/playback-context'

interface PlayerKeyboardOptions {
  /** The skip size A, D and the arrows move by. */
  skipTimeIndex: number
  onCycleSkipTime: (direction: 1 | -1) => void
  onUpdateSegmentTimestamp: (data: TimestampUpdate) => void
  onToggleFullscreen: () => void
}

export function usePlayerKeyboard({
  skipTimeIndex,
  onCycleSkipTime,
  onUpdateSegmentTimestamp,
  onToggleFullscreen,
}: PlayerKeyboardOptions): void {
  const engine = usePlaybackEngine()
  const { playhead } = engine

  const pushTimestamp = (start: boolean) => {
    onUpdateSegmentTimestamp({ currentTime: playhead.getSnappedTime(), start })
  }

  // Single keys ignore inputs and prevent the default by default.
  useHotkey(PLAYER_HOTKEYS.togglePlay, engine.togglePlay)
  useSpaceUnlessTabbed(engine.togglePlay)
  useHotkey(PLAYER_HOTKEYS.cycleSkipTimeUp, () => onCycleSkipTime(1))
  useHotkey(PLAYER_HOTKEYS.cycleSkipTimeDown, () => onCycleSkipTime(-1))
  useHotkey(PLAYER_HOTKEYS.skipBackward, () => playhead.skip(-1, skipTimeIndex))
  useHotkey(PLAYER_HOTKEYS.skipForward, () => playhead.skip(1, skipTimeIndex))
  useHotkey(PLAYER_HOTKEYS.skipBackwardArrow, () =>
    playhead.skip(-1, skipTimeIndex),
  )
  useHotkey(PLAYER_HOTKEYS.skipForwardArrow, () =>
    playhead.skip(1, skipTimeIndex),
  )
  useHotkey(PLAYER_HOTKEYS.stepFrameBackward, () => playhead.stepFrame(-1))
  useHotkey(PLAYER_HOTKEYS.stepFrameForward, () => playhead.stepFrame(1))
  useHotkey(PLAYER_HOTKEYS.pushStartTimestamp, () => pushTimestamp(true))
  useHotkey(PLAYER_HOTKEYS.pushEndTimestamp, () => pushTimestamp(false))
  useHotkey(PLAYER_HOTKEYS.toggleMute, engine.toggleMute)
  useHotkey(PLAYER_HOTKEYS.toggleFullscreen, onToggleFullscreen)
  useHotkey(PLAYER_HOTKEYS.toggleSubtitles, engine.tracks.toggleSubtitles)
  useHotkey(PLAYER_HOTKEYS.increaseSpeed, () => engine.cycleSpeed(1))
  useHotkey(PLAYER_HOTKEYS.decreaseSpeed, () => engine.cycleSpeed(-1))
}

/**
 * Lets Space play while a button has the focus, unless Tab moved it there. A
 * click or a closed dialog leaves the focus on a button, where Space would
 * press it again.
 */
function useSpaceUnlessTabbed(togglePlay: () => void): void {
  // :focus-visible cannot tell: the Space key itself already turns it on.
  const isTabbedRef = useRef(false)
  /** Whether the last key was a shortcut or typed text, which may move the focus. */
  const isCharacterRef = useRef(false)
  const isPageShown = useIsPageShown()

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const { key, target } = event
    if (key === 'Tab') isTabbedRef.current = true
    isCharacterRef.current = key.length === 1 && key !== ' '
    if (
      key === ' ' &&
      isPageShown &&
      !isTabbedRef.current &&
      target instanceof HTMLButtonElement &&
      !target.closest('[role=dialog], [role=alertdialog], [role=menu]')
    ) {
      event.preventDefault()
      // Firefox presses the focused button on keyup all the same.
      target.blur()
      togglePlay()
    }
  })

  useEffect(() => {
    const onPointerDown = () => {
      isTabbedRef.current = false
    }
    const onFocusIn = () => {
      if (isCharacterRef.current) isTabbedRef.current = false
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}
