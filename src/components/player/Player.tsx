import { useEffect, useLayoutEffect } from 'react'

import { PlayerScrubber } from './PlayerScrubber'
import { PlayerSurface } from './PlayerSurface'
import { PlayerControls } from './PlayerControls'
import type { PlayerControlsProps } from './PlayerControls'
import { usePlaybackEngine, usePlayheadTimeline } from './playback-context'
import { buildNativeCaptionTracks } from './caption-tracks'
import { useFullscreenPlayerUi } from './use-fullscreen-player-ui'
import { ticksToSeconds } from '@/lib/time-utils'
import type { BaseItemDto } from '@/types/jellyfin'
import type {
  CreateSegmentData,
  Segment,
  TimestampUpdate,
} from '@/types/segment'
import { getPosterUrl } from '@/services/items/images'
import { useBlobUrl } from '@/hooks/useBlobUrl'
import { usePlayerKeyboard } from '@/hooks/use-player-keyboard'
import { useSessionStore } from '@/stores/session-store'

interface TimelineScrubberProps {
  item: BaseItemDto
  segments: Array<Segment> | undefined
}

function TimelineScrubber({ item, segments }: TimelineScrubberProps) {
  const { playhead } = usePlaybackEngine()
  const { currentTime, duration, buffered } = usePlayheadTimeline((t) => t)

  return (
    <PlayerScrubber
      currentTime={currentTime}
      // Jellyfin's until the video reports its own.
      duration={duration || ticksToSeconds(item.RunTimeTicks) || 0}
      buffered={buffered}
      chapters={item.Chapters}
      segments={segments}
      onSeek={playhead.seek}
      onPreview={playhead.preview}
      itemId={item.Id}
      trickplay={item.Trickplay}
    />
  )
}

interface PlayerProps {
  item: BaseItemDto
  videoRef: React.RefObject<HTMLVideoElement | null>
  mediaSourceControls?: PlayerControlsProps['mediaSourceControls']
  segments?: Array<Segment>
  onCreateSegment: (data: CreateSegmentData) => void
  onUpdateSegmentTimestamp: (data: TimestampUpdate) => void
}

/**
 * The editor's player: connects the provider's engine to its `<video>` while
 * mounted, and adds layout, fullscreen, shortcuts and caption tracks.
 */
const APP_ROOT_ID = 'segment-editor-root'

export function Player({
  item,
  segments,
  videoRef,
  mediaSourceControls,
  onCreateSegment,
  onUpdateSegmentTimestamp,
}: PlayerProps) {
  const engine = usePlaybackEngine()
  const skipTimeIndex = useSessionStore((state) => state.skipTimeIndex)
  const setSkipTimeIndex = useSessionStore((state) => state.setSkipTimeIndex)

  useEffect(() => engine.connect(), [engine])

  useLayoutEffect(() => {
    engine.playhead.setSegments(segments)
  }, [engine, segments])

  const posterUrl = useBlobUrl(getPosterUrl(item) ?? null)

  // From the item, not the engine: the <track>s must exist before the engine
  // loads it and shows the selected one.
  const nativeCaptionTracks = buildNativeCaptionTracks(item)

  const isAudio = item.Type === 'Audio'

  const toggleFullscreen = () => {
    if (isAudio) return
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {
        // Can fail if the document is not in fullscreen or element was removed.
        // The fullscreenchange listener will reconcile UI state regardless.
      })
      return
    }

    // The app, not the player, so toasts, menus and dialogs show there too, and
    // not the page, which is Jellyfin's for the plugin.
    const app = document.getElementById(APP_ROOT_ID)
    if (typeof app?.requestFullscreen === 'function') {
      app.requestFullscreen().catch(() => {
        // Can fail due to permissions policy, missing user gesture, or
        // element removal. UI state stays in sync via the fullscreenchange listener.
      })
      return
    }

    // iPhone Safari: no element fullscreen API, so calling
    // requestFullscreen() would throw synchronously. Fall back to
    // the native video fullscreen player instead.
    const video = videoRef.current
    if (video?.webkitEnterFullscreen) {
      try {
        video.webkitEnterFullscreen()
      } catch {
        // Throws InvalidStateError when playback has not started yet;
        // there is no fullscreen to enter in that case.
      }
    }
  }

  // The app stays when the player goes, and cannot scroll in fullscreen.
  useEffect(
    () => () => {
      if (document.fullscreenElement?.id !== APP_ROOT_ID) return
      document.exitFullscreen().catch(() => {
        // It may have ended meanwhile.
      })
    },
    [],
  )

  const {
    isFullscreen,
    showFullscreenControls,
    videoFitMode,
    toggleVideoFitMode,
    handleVideoClick,
    handleFullscreenMouseMove,
    handleContainerMouseLeave,
  } = useFullscreenPlayerUi({ onTogglePlay: engine.togglePlay })

  usePlayerKeyboard({
    skipTimeIndex,
    onCycleSkipTime: (direction) => setSkipTimeIndex(skipTimeIndex + direction),
    onUpdateSegmentTimestamp,
    onToggleFullscreen: toggleFullscreen,
  })

  return (
    <PlayerSurface
      videoRef={videoRef}
      fullscreen={{
        isFullscreen,
        showControls: showFullscreenControls,
        videoFitMode,
        onMouseMove: handleFullscreenMouseMove,
        onMouseLeave: handleContainerMouseLeave,
      }}
      video={{
        posterUrl,
        captionTracks: nativeCaptionTracks,
        isAudio,
        onClick: handleVideoClick,
      }}
      timelineScrubber={<TimelineScrubber item={item} segments={segments} />}
      controls={
        <PlayerControls
          display={{
            onToggleFullscreen: isAudio ? undefined : toggleFullscreen,
            ...(isFullscreen
              ? {
                  mode: 'fullscreen',
                  videoFitMode,
                  onToggleVideoFitMode: toggleVideoFitMode,
                }
              : { mode: 'inline' }),
          }}
          onCreateSegment={onCreateSegment}
          onUpdateSegmentTimestamp={onUpdateSegmentTimestamp}
          mediaSourceControls={mediaSourceControls}
          settings={{
            skipTimeIndex,
            onSkipTimeChange: setSkipTimeIndex,
          }}
        />
      }
    />
  )
}
