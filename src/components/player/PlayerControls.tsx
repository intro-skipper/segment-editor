import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useHotkey } from '@tanstack/react-hotkeys'
import {
  Crosshair,
  Expand,
  Maximize,
  Minimize,
  Pause,
  Play,
  Plus,
  Shrink,
  Volume2,
  VolumeX,
} from 'lucide-react'

import { TrackSelector } from './TrackSelector'
import { MediaSourceSelector } from './MediaSourceSelector'
import { PlayerSettingsMenu } from './PlayerSettingsMenu'
import type { PlayerSettingsMenuProps } from './PlayerSettingsMenu'
import type { VideoFitMode } from './use-fullscreen-player-ui'
import { usePlayback, usePlaybackEngine } from './playback-context'
import type { CreateSegmentData, TimestampUpdate } from '@/types/segment'
import type { SelectableMediaSource } from '@/lib/media-source-utils'
import { PLAYER_CONFIG } from '@/lib/constants'
import { PLAYER_HOTKEYS } from '@/lib/player-shortcuts'
import { formatSkipDurationLabel } from '@/lib/player-timing-utils'
import { SegmentTypeMenu } from '@/components/segment/SegmentTypeMenu'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export interface PlayerControlsProps {
  display: {
    /** Missing when there is nothing to show in fullscreen. */
    onToggleFullscreen?: () => void
  } & (
    | { mode: 'inline' }
    | {
        mode: 'fullscreen'
        videoFitMode: VideoFitMode
        onToggleVideoFitMode: () => void
      }
  )
  /** Called with the frame-snapped live position as the start. */
  onCreateSegment: (data: CreateSegmentData) => void
  /** Sets a boundary of the active segment to the live position. */
  onUpdateSegmentTimestamp: (data: TimestampUpdate) => void
  /** Alternate Jellyfin media versions available for this item. */
  mediaSourceControls?: {
    sources: SelectableMediaSource[]
    value: string
    onSelect: (mediaSourceId: string) => void
  }
  settings: PlayerSettingsMenuProps
}

const BOUNDARIES = [
  { boundary: 'start', labelKey: 'editor.setStartTime', hotkey: 'E' },
  { boundary: 'end', labelKey: 'editor.setEndTime', hotkey: 'F' },
] as const

/** Mute toggle button that opens a vertical volume slider popover. */
function VolumeControl() {
  const { t } = useTranslation()
  const engine = usePlaybackEngine()
  const volume = usePlayback((s) => s.volume)
  const isMuted = usePlayback((s) => s.muted)
  const isSilent = isMuted || volume === 0
  const sliderVolume = isMuted ? 0 : volume

  const handleVolumeSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    engine.setVolume(parseFloat(e.target.value))
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="player"
            size="icon-xl"
            // A phone sets the volume with its own keys.
            className="pointer-coarse:max-sm:hidden pointer-coarse:short:hidden"
            aria-label={
              isSilent
                ? t('accessibility.player.muted', 'Volume muted')
                : t('player.volume', 'Volume')
            }
          />
        }
      >
        {isSilent ? (
          <VolumeX strokeWidth={2.5} aria-hidden="true" />
        ) : (
          <Volume2 strokeWidth={2.5} aria-hidden="true" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <div className="p-3 flex flex-col gap-2 items-center">
          <input
            type="range"
            min="0"
            max="1"
            step="0.1"
            value={sliderVolume}
            onChange={handleVolumeSliderChange}
            aria-label={t('player.volumeSlider')}
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={sliderVolume}
            aria-valuetext={`${Math.round(sliderVolume * 100)}%`}
            className="h-24 w-2 appearance-none rounded-full bg-primary/20 cursor-pointer slider-vertical range-thumb"
          />
          <Button variant="ghost" size="xs" onClick={engine.toggleMute}>
            {isMuted ? t('player.unmute') : t('player.mute')}
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Moves by the chosen skip size and shows it, as A, D, W and S do unseen. */
function SkipButton({
  direction,
  skipTimeIndex,
}: {
  direction: -1 | 1
  skipTimeIndex: number
}) {
  const { t } = useTranslation()
  const { playhead } = usePlaybackEngine()
  const size = formatSkipDurationLabel(PLAYER_CONFIG.SKIP_TIMES[skipTimeIndex])
  const isBack = direction === -1
  const label = isBack
    ? t('player.skipBack', { size })
    : t('player.skipForward', { size })

  return (
    <Button
      variant="player"
      size="icon-xl"
      onClick={() => playhead.skip(direction, skipTimeIndex)}
      aria-label={label}
      title={`${label} (${isBack ? PLAYER_HOTKEYS.skipBackward : PLAYER_HOTKEYS.skipForward})`}
    >
      <span className="text-xs tabular-nums">
        {isBack ? '−' : '+'}
        {size}
      </span>
    </Button>
  )
}

/** The transport, track, segment and display controls below the video. */
export function PlayerControls({
  display,
  onCreateSegment,
  onUpdateSegmentTimestamp,
  mediaSourceControls,
  settings,
}: PlayerControlsProps) {
  const { t } = useTranslation()
  const engine = usePlaybackEngine()
  const isPlaying = usePlayback((s) => !s.paused)
  const isFullscreen = display.mode === 'fullscreen'

  const createButtonRef = useRef<HTMLButtonElement>(null)
  const openedByShortcutRef = useRef(false)
  useHotkey(PLAYER_HOTKEYS.createSegment, () => {
    openedByShortcutRef.current = true
    createButtonRef.current?.click()
  })
  // The shortcut was not pressed on the button. Left there, the focus would
  // make Space open the menu again instead of playing.
  const focusCreateButton = () => {
    const openedByShortcut = openedByShortcutRef.current
    openedByShortcutRef.current = false
    return !openedByShortcut
  }
  const handleCreateMenuOpenChange = (isOpen: boolean) => {
    // The closing menu would keep the next keys until it has faded.
    if (
      !isOpen &&
      openedByShortcutRef.current &&
      document.activeElement instanceof HTMLElement
    )
      document.activeElement.blur()
  }

  return (
    <div
      className="@container flex items-center justify-between gap-1"
      // A toolbar would have to move the focus with the arrow keys.
      role="group"
      aria-label={t('player.controls', 'Video player controls')}
    >
      <div className="flex min-w-0 items-center gap-1 @md:gap-3 short:gap-1">
        {/* Play/Pause */}
        <Button
          variant="player"
          size="icon-xl"
          onClick={engine.togglePlay}
          aria-label={t('accessibility.playPause', 'Play or pause video')}
          aria-pressed={isPlaying}
        >
          {isPlaying ? (
            <Pause fill="currentColor" strokeWidth={0} aria-hidden="true" />
          ) : (
            <Play fill="currentColor" strokeWidth={0} aria-hidden="true" />
          )}
        </Button>

        <SkipButton direction={-1} skipTimeIndex={settings.skipTimeIndex} />
        <SkipButton direction={1} skipTimeIndex={settings.skipTimeIndex} />

        <VolumeControl />

        {/* Alternate video versions */}
        {mediaSourceControls && (
          <MediaSourceSelector
            sources={mediaSourceControls.sources}
            value={mediaSourceControls.value}
            onValueChange={mediaSourceControls.onSelect}
          />
        )}

        {/* Track selector for audio and subtitles */}
        <TrackSelector />

        {/* Create segment */}
        <SegmentTypeMenu
          onSelect={(type) =>
            onCreateSegment({ type, start: engine.playhead.getSnappedTime() })
          }
          align="start"
          finalFocus={focusCreateButton}
          onOpenChange={handleCreateMenuOpenChange}
          render={
            <Button
              variant="player"
              size="icon-xl-label"
              ref={createButtonRef}
              aria-label={t('editor.newSegment')}
              title={`${t('editor.newSegment')} (${PLAYER_HOTKEYS.createSegment})`}
            />
          }
        >
          <Plus strokeWidth={2.5} aria-hidden="true" />
          <span className="@max-xl:hidden short:hidden">
            {t('editor.newSegment')}
          </span>
        </SegmentTypeMenu>

        {/* The segments with their own buttons are out of sight. */}
        {isFullscreen &&
          BOUNDARIES.map(({ boundary, labelKey, hotkey }) => (
            <Button
              key={boundary}
              variant="player"
              size="icon-xl-label"
              className="@max-xl:hidden"
              onClick={() =>
                onUpdateSegmentTimestamp({
                  currentTime: engine.playhead.getSnappedTime(),
                  start: boundary === 'start',
                })
              }
              aria-label={t(labelKey)}
              title={`${t(labelKey)} (${hotkey})`}
            >
              <Crosshair
                className="size-5 short:hidden"
                strokeWidth={2.5}
                aria-hidden="true"
              />
              <span className="short:text-xs">{t(`segment.${boundary}`)}</span>
            </Button>
          ))}
      </div>

      <div className="flex min-w-0 items-center gap-1 @md:gap-3 short:gap-1">
        {isFullscreen && (
          <Button
            variant="player"
            size="icon-xl"
            onClick={display.onToggleVideoFitMode}
            aria-label={
              display.videoFitMode === 'contain'
                ? t('player.fillScreen', 'Fill screen')
                : t('player.fitScreen', 'Fit to screen')
            }
          >
            {display.videoFitMode === 'contain' ? (
              <Expand strokeWidth={2.5} aria-hidden="true" />
            ) : (
              <Shrink strokeWidth={2.5} aria-hidden="true" />
            )}
          </Button>
        )}

        {/* Fullscreen button */}
        {display.onToggleFullscreen && (
          <Button
            variant="player"
            size="icon-xl"
            onClick={display.onToggleFullscreen}
            aria-label={
              isFullscreen
                ? t('player.exitFullscreen', 'Exit fullscreen')
                : t('player.fullscreen', 'Fullscreen')
            }
          >
            {isFullscreen ? (
              <Minimize strokeWidth={2.5} aria-hidden="true" />
            ) : (
              <Maximize strokeWidth={2.5} aria-hidden="true" />
            )}
          </Button>
        )}

        {/* Settings menu */}
        <PlayerSettingsMenu {...settings} isFullscreen={isFullscreen} />
      </div>
    </div>
  )
}
