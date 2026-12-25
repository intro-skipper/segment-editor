import { useEffect, useEffectEvent, useReducer, useRef } from 'react'
import type { MouseEvent } from 'react'

import { PLAYER_CONFIG } from '@/lib/constants'

const {
  CONTROLS_HIDE_DELAY_MS,
  MOUSE_MOVE_THROTTLE_MS,
  DOUBLE_TAP_THRESHOLD_MS,
} = PLAYER_CONFIG

export type VideoFitMode = 'contain' | 'cover'

interface FullscreenPlayerUiState {
  isFullscreen: boolean
  showFullscreenControls: boolean
  videoFitMode: VideoFitMode
}

type FullscreenUiAction =
  | { type: 'ENTER_FULLSCREEN' }
  | { type: 'EXIT_FULLSCREEN' }
  | { type: 'SHOW_CONTROLS' }
  | { type: 'HIDE_CONTROLS' }
  | { type: 'TOGGLE_FIT_MODE' }

const initialFullscreenUiState: FullscreenPlayerUiState = {
  isFullscreen: false,
  showFullscreenControls: true,
  videoFitMode: 'contain',
}

function fullscreenUiReducer(
  state: FullscreenPlayerUiState,
  action: FullscreenUiAction,
): FullscreenPlayerUiState {
  switch (action.type) {
    case 'ENTER_FULLSCREEN':
      return {
        ...state,
        isFullscreen: true,
        showFullscreenControls: true,
      }
    case 'EXIT_FULLSCREEN':
      return {
        ...state,
        isFullscreen: false,
        showFullscreenControls: true,
        videoFitMode: 'contain',
      }
    case 'SHOW_CONTROLS':
      // Mouse movement dispatches this repeatedly; keeping the same state
      // lets Player's children bail out when the controls are already shown.
      return state.showFullscreenControls
        ? state
        : { ...state, showFullscreenControls: true }
    case 'HIDE_CONTROLS':
      return {
        ...state,
        showFullscreenControls: false,
      }
    case 'TOGGLE_FIT_MODE':
      return {
        ...state,
        videoFitMode: state.videoFitMode === 'contain' ? 'cover' : 'contain',
      }
    default:
      return state
  }
}

interface FullscreenPlayerUiOptions {
  onTogglePlay: () => void
}

interface FullscreenPlayerUi extends FullscreenPlayerUiState {
  toggleVideoFitMode: () => void
  handleVideoClick: (event: MouseEvent) => void
  handleFullscreenMouseMove: () => void
  handleContainerMouseLeave: () => void
}

export function useFullscreenPlayerUi({
  onTogglePlay,
}: FullscreenPlayerUiOptions): FullscreenPlayerUi {
  const [fullscreenUiState, dispatchFullscreenUi] = useReducer(
    fullscreenUiReducer,
    initialFullscreenUiState,
  )
  const { isFullscreen, showFullscreenControls, videoFitMode } =
    fullscreenUiState

  const hideControlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  )
  const lastClickTimeRef = useRef(0)
  const lastMouseMoveRef = useRef(0)

  const clearHideControlsTimer = () => {
    if (hideControlsTimeoutRef.current) {
      clearTimeout(hideControlsTimeoutRef.current)
      hideControlsTimeoutRef.current = null
    }
  }

  const scheduleHideControls = () => {
    clearHideControlsTimer()
    hideControlsTimeoutRef.current = setTimeout(() => {
      dispatchFullscreenUi({ type: 'HIDE_CONTROLS' })
    }, CONTROLS_HIDE_DELAY_MS)
  }

  const handleFullscreenChange = useEffectEvent(() => {
    const isFs = !!document.fullscreenElement

    if (isFs) {
      dispatchFullscreenUi({ type: 'ENTER_FULLSCREEN' })
      scheduleHideControls()
    } else {
      dispatchFullscreenUi({ type: 'EXIT_FULLSCREEN' })
      clearHideControlsTimer()
    }
  })

  useEffect(() => {
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
    }
  }, [])

  const toggleVideoFitMode = () => {
    dispatchFullscreenUi({ type: 'TOGGLE_FIT_MODE' })
  }

  const resetHideControlsTimer = () => {
    dispatchFullscreenUi({ type: 'SHOW_CONTROLS' })
    if (isFullscreen) {
      scheduleHideControls()
    }
  }

  /**
   * Outside fullscreen a click or tap plays or pauses. In fullscreen it shows
   * the controls, and two in a row change how the video fits the screen.
   */
  const handleVideoClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('[data-player-controls-overlay="true"]')) return
    // A click made by a key; Space and Enter have handlers of their own.
    if (event.detail === 0) return

    if (!isFullscreen) {
      onTogglePlay()
      return
    }
    resetHideControlsTimer()
    const now = Date.now()
    if (now - lastClickTimeRef.current < DOUBLE_TAP_THRESHOLD_MS) {
      toggleVideoFitMode()
      lastClickTimeRef.current = 0
    } else {
      lastClickTimeRef.current = now
    }
  }

  const handleFullscreenMouseMove = () => {
    if (!isFullscreen) return

    const now = Date.now()
    if (
      !showFullscreenControls ||
      now - lastMouseMoveRef.current > MOUSE_MOVE_THROTTLE_MS
    ) {
      lastMouseMoveRef.current = now
      resetHideControlsTimer()
    }
  }

  const handleContainerMouseLeave = () => {
    if (isFullscreen && showFullscreenControls) {
      resetHideControlsTimer()
    }
  }

  // Shortcuts work there too, and the controls show what they did.
  const handleKeyDown = useEffectEvent(resetHideControlsTimer)
  useEffect(() => {
    if (!isFullscreen) return
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isFullscreen])

  useEffect(() => {
    return () => {
      clearHideControlsTimer()
    }
  }, [])

  return {
    isFullscreen,
    showFullscreenControls,
    videoFitMode,
    toggleVideoFitMode,
    handleVideoClick,
    handleFullscreenMouseMove,
    handleContainerMouseLeave,
  }
}
