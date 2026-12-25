import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { formatForDisplay, useHotkey } from '@tanstack/react-hotkeys'
import { useBlocker } from '@tanstack/react-router'
import { ClipboardPaste, Eye, Plus } from 'lucide-react'

import { Player } from './Player'
import { PlaybackProvider } from './playback-context'
import { EditorActionBar } from './EditorActionBar'
import { PLAYER_COLUMNS } from './player-columns'
import {
  ImportSegmentsDialog,
  UnsavedChangesDialog,
} from './PlayerEditorDialogs'
import type { BaseItemDto, MediaSegmentType } from '@/types/jellyfin'
import type {
  CreateSegmentData,
  Segment,
  SegmentUpdate,
  TimestampUpdate,
} from '@/types/segment'
import { useSegmentEditSession } from '@/services/segments/edit-session'
import { useAppStore } from '@/stores/app-store'
import { setBoundary } from '@/lib/segment-range'
import { formatTime, ticksToSeconds } from '@/lib/time-utils'
import { resolveFrameStepSeconds } from '@/lib/frame-rate-utils'
import {
  introSkipperClipboardTextToSegments,
  segmentsToIntroSkipperClipboardText,
} from '@/services/plugins/intro-skipper'
import { dismissNotification, showNotification } from '@/lib/notifications'
import { afterPaint } from '@/lib/after-paint'
import { useIsPageShown } from '@/hooks/use-is-page-shown'
import { usePlaybackSession } from '@/hooks/use-playback-session'
import { getOverlaps, isSameTypeAndRange } from '@/lib/segment-utils'
import { isPopupFocused } from '@/lib/popup-focus'
import { cn, elementAt } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'
import { SegmentSlider } from '@/components/segment/SegmentSlider'
import { SegmentTypeMenu } from '@/components/segment/SegmentTypeMenu'
import { SegmentLoadingState } from '@/components/ui/segment-loading-state'
import {
  findMediaSource,
  getSelectableMediaSources,
  itemForMediaSource,
} from '@/lib/media-source-utils'

/** The toasts that the next edit makes stale; one at a time. */
const EDIT_TOAST = 'edit'

const SLOW_SAVE_MS = 1500

/**
 * One row of the segment list.
 *
 * The row lives inside a `.map()`, which React Compiler cannot cache per item,
 * so its own component boundary is what gives each row a cache keyed on its
 * own props. Without it, any list-level change (a new active index, an edit to
 * one segment) re-renders every SegmentSlider in the list. Props are
 * destructured rather than spread so the compiler tracks them field by field.
 */
function SegmentListRow({
  segment,
  index,
  isActive,
  overlapsType,
  runtimeSeconds,
  frameStepSeconds,
  onUpdate,
  onDelete,
  onChangeType,
  onPlayerTimestamp,
  onPreview,
  onSetActive,
  getPlayerTime,
  playhead,
  onCopyAllAsJson,
}: React.ComponentProps<typeof SegmentSlider>) {
  return (
    <div className="segment-row" data-active={isActive || undefined}>
      <SegmentSlider
        segment={segment}
        index={index}
        isActive={isActive}
        overlapsType={overlapsType}
        runtimeSeconds={runtimeSeconds}
        frameStepSeconds={frameStepSeconds}
        onUpdate={onUpdate}
        onDelete={onDelete}
        onChangeType={onChangeType}
        onPlayerTimestamp={onPlayerTimestamp}
        onPreview={onPreview}
        onSetActive={onSetActive}
        getPlayerTime={getPlayerTime}
        playhead={playhead}
        onCopyAllAsJson={onCopyAllAsJson}
      />
    </div>
  )
}

interface PlayerEditorProps {
  item: BaseItemDto
  fetchSegments?: boolean
  className?: string
}

interface ParsedImportResult {
  segments: Array<Segment>
  skipped: number
  unknownTypes: Array<string>
}

export function PlayerEditor({
  item,
  fetchSegments = true,
  className,
}: PlayerEditorProps) {
  return useRenderPlayerEditor({
    item,
    fetchSegments,
    className,
  })
}

function useRenderPlayerEditor({
  item,
  fetchSegments = true,
  className,
}: PlayerEditorProps) {
  // The rows after the active one render once the player shows.
  const showsAllRows = React.useDeferredValue(true, false)
  const { t } = useTranslation()

  const showImported = (
    message: string,
    { skipped, unknownTypes }: ParsedImportResult,
    alreadyThere = 0,
  ) => {
    const notes = [
      alreadyThere > 0 &&
        t('editor.importAlreadyThere', { count: alreadyThere }),
      skipped > 0 && t('editor.importSkipped', { count: skipped }),
      unknownTypes.length > 0 &&
        t('editor.importUnknownTypes', { types: unknownTypes.join(', ') }),
    ].filter((note) => note !== false)
    showNotification({
      type: 'positive',
      message:
        notes.length === 0 ? message : `${message} (${notes.join('; ')})`,
    })
  }

  const showVideoPlayer = useAppStore((state) => state.showVideoPlayer)
  const setShowVideoPlayer = useAppStore((state) => state.setShowVideoPlayer)

  const selectableMediaSources = React.useMemo(
    () => getSelectableMediaSources(item),
    [item],
  )
  const defaultMediaSourceId = selectableMediaSources[0]?.Id ?? ''
  const [selectedMediaSourceId, setSelectedMediaSourceId] =
    React.useState(defaultMediaSourceId)

  const [pendingImport, setPendingImport] =
    React.useState<ParsedImportResult | null>(null)

  // Reset editor-local state when the edited item changes while this
  // component stays mounted (e.g. switching episodes from the header),
  // so an open dialog never leaks across items. The session resets the draft.
  const [renderedItemId, setRenderedItemId] = React.useState(item.Id)
  if (renderedItemId !== item.Id) {
    setRenderedItemId(item.Id)
    setSelectedMediaSourceId(defaultMediaSourceId)
    setPendingImport(null)
  }

  const selectedMediaSource = findMediaSource(item, selectedMediaSourceId)
  const effectiveMediaSourceId = selectedMediaSource?.Id ?? ''
  const playbackItem = React.useMemo(
    () => itemForMediaSource(item, effectiveMediaSourceId),
    [item, effectiveMediaSourceId],
  )

  const { engine, videoRef } = usePlaybackSession({ item: playbackItem })

  /** Without a video there is no time to set. */
  const playbackError = React.useSyncExternalStore(engine.subscribe, () => {
    const { status } = engine.getSnapshot()
    return status.kind === 'failed' ? status.error : null
  })
  const mediaDuration = React.useSyncExternalStore(
    engine.playhead.subscribe,
    () => engine.playhead.getTimeline().duration,
  )
  const itemRuntime = ticksToSeconds(playbackItem.RunTimeTicks) || 0
  // Jellyfin's runtime can be stale, as after a file was replaced.
  const runtimeSeconds =
    Number.isFinite(mediaDuration) &&
    mediaDuration > 0 &&
    Math.abs(mediaDuration - itemRuntime) > 1
      ? mediaDuration
      : itemRuntime
  const frameStepSeconds = resolveFrameStepSeconds(playbackItem)

  // Destructured so handlers close over the commands, which keep their
  // identity between edits, not over the session object, which does not.
  const {
    segments: editingSegments,
    activeIndex,
    isLoading,
    canSave,
    isDirty,
    isSaving,
    canUndo,
    create,
    update,
    remove,
    importSegments,
    select,
    step,
    save,
    discard,
    undo,
    redo,
  } = useSegmentEditSession(item.Id ?? '', {
    enabled: fetchSegments && !!item.Id,
    rules: { runtimeSeconds, frameStepSeconds },
  })

  const blocker = useBlocker({
    shouldBlockFn: () => isDirty,
    enableBeforeUnload: () => isDirty,
    disabled: !isDirty,
    withResolver: true,
  })

  const isBlocked = blocker.status === 'blocked' && isDirty
  // Next right after Save waits for a quick save without a question.
  const [isSaveSlow, setIsSaveSlow] = React.useState(false)
  const isWaitingForSave = isBlocked && isSaving
  React.useEffect(() => {
    if (!isWaitingForSave) return
    const timer = setTimeout(() => setIsSaveSlow(true), SLOW_SAVE_MS)
    return () => {
      clearTimeout(timer)
      setIsSaveSlow(false)
    }
  }, [isWaitingForSave])

  const proceedBlockedNavigation = React.useEffectEvent(() => {
    blocker.proceed?.()
  })

  // If the user tried to leave during an in-flight save and the save then
  // completed (local edits cleared, nothing dirty anymore), let the pending
  // navigation continue instead of leaving a stale prompt open.
  React.useLayoutEffect(() => {
    if (blocker.status === 'blocked' && !isDirty) {
      proceedBlockedNavigation()
    }
  }, [blocker.status, isDirty])

  const listRef = React.useRef<HTMLDivElement>(null)
  /** Scrolls the row that is active after the running update into view. */
  const revealActiveRow = () => {
    // The layout for scrolling would hold back the paint.
    afterPaint(() =>
      listRef.current
        ?.querySelector('[data-active]')
        ?.scrollIntoView({ block: 'nearest' }),
    )
  }

  // Fullscreen takes the page's scroll position.
  const handleFullscreenChange = React.useEffectEvent(revealActiveRow)
  React.useEffect(() => {
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () =>
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
  }, [])

  // The type carried over from the last episode can be further down.
  const revealCarriedRow = React.useEffectEvent(() => {
    if (activeIndex > 0) revealActiveRow()
  })
  React.useEffect(() => {
    if (!isLoading) revealCarriedRow()
  }, [item.Id, isLoading])

  const editingSegmentsRef = React.useRef(editingSegments)
  React.useEffect(() => {
    editingSegmentsRef.current = editingSegments
  }, [editingSegments])

  /** `new` came with the edit about to render, which must not take it away. */
  const editToastRef = React.useRef<'new' | 'shown' | null>(null)

  const handleUpdateSegmentTimestamp = (data: TimestampUpdate) => {
    const segment = elementAt(editingSegmentsRef.current, activeIndex)
    if (playbackError) {
      showNotification({ type: 'negative', message: playbackError.message })
      return
    }
    if (segment === undefined) {
      showNotification({
        type: 'info',
        message: t('editor.noSegmentToSet'),
        id: EDIT_TOAST,
      })
      editToastRef.current = 'shown'
      return
    }
    update('active', ({ startSeconds, endSeconds }) => {
      const { start, end } = setBoundary(
        { start: startSeconds, end: endSeconds },
        data.start ? 'start' : 'end',
        data.currentTime,
      )
      return { startSeconds: start, endSeconds: end }
    })
    revealActiveRow()
    if (document.fullscreenElement) {
      const type = segment.type ?? 'Unknown'
      const boundary = t(data.start ? 'segment.start' : 'segment.end')
      showNotification({
        type: 'info',
        message: `${t(`segmentType.${type}`, type)}: ${boundary} ${formatTime(data.currentTime)}`,
        id: 'boundary-set',
      })
    }
  }

  const getPlayerTime = () => engine.playhead.getSnappedTime()

  const handleUpdateSegment = (data: SegmentUpdate) => {
    update(
      { id: data.id },
      { startSeconds: data.start, endSeconds: data.end },
      { inProgress: data.inProgress },
    )
  }

  const handleChangeSegmentType = (index: number, type: MediaSegmentType) => {
    update({ index }, { type })
  }

  const showUndoable = (message: string) => {
    showNotification({
      type: 'info',
      message,
      action: { label: t('editor.undo'), onClick: undo },
      id: EDIT_TOAST,
    })
    editToastRef.current = 'new'
  }
  React.useEffect(() => {
    if (editToastRef.current === 'new') {
      editToastRef.current = 'shown'
    } else if (editToastRef.current === 'shown') {
      editToastRef.current = null
      dismissNotification(EDIT_TOAST)
    }
  }, [editingSegments])
  // Its Undo would act on the next item.
  React.useEffect(() => () => dismissNotification(EDIT_TOAST), [item.Id])

  const handleDeleteSegment = (index: number) => {
    // Read via the ref: reading `editingSegments` here would give the handler a
    // new identity on every edit, cache-missing every SegmentListRow below.
    const segment = elementAt(editingSegmentsRef.current, index)
    if (segment === undefined) return
    remove({ id: segment.id })
    const type = segment.type ?? 'Unknown'
    showUndoable(
      t('editor.segmentDeleted', { type: t(`segmentType.${type}`, type) }),
    )
  }

  const handleDiscard = () => {
    discard()
    showUndoable(t('editor.discarded'))
  }

  // A no-op while the player is hidden.
  const handlePlayerTimestamp = (timestamp: number) => {
    engine.playhead.seek(timestamp)
  }

  const handlePreview = (timestamp: number, isLast?: boolean) => {
    engine.playhead.preview(timestamp, isLast)
  }

  const importText = (text: string) => {
    if (!item.Id) return
    const result = introSkipperClipboardTextToSegments(text, {
      itemId: item.Id,
      maxDurationSeconds: runtimeSeconds,
    })

    if (result.segments.length === 0) {
      showNotification({
        type: 'negative',
        message: t(result.error ?? 'editor.noSegmentInClipboard'),
      })
      return
    }

    if (editingSegmentsRef.current.length > 0) {
      setPendingImport(result)
      return
    }

    importSegments(result.segments, 'replace')
    showImported(
      t('editor.imported', { count: result.segments.length }),
      result,
    )
  }

  const handlePasteFromClipboard = async () => {
    let text
    try {
      text = await navigator.clipboard.readText()
    } catch {
      // Refused, or a page without HTTPS, which has no clipboard to read.
      showNotification({
        type: 'negative',
        message: t('editor.pasteFailed', { keys: formatForDisplay('Mod+V') }),
      })
      return
    }
    importText(text)
  }

  const handleCopyAllAsJson = async () => {
    const segmentsToCopy = editingSegmentsRef.current
    if (segmentsToCopy.length === 0) {
      showNotification({
        type: 'negative',
        message: t('editor.noSegments'),
      })
      return
    }

    try {
      await navigator.clipboard.writeText(
        segmentsToIntroSkipperClipboardText(segmentsToCopy),
      )
      showNotification({
        type: 'positive',
        message: t('editor.copiedAllAsJson'),
      })
    } catch {
      showNotification({
        type: 'negative',
        message: t('editor.copyFailed'),
      })
    }
  }

  const dismissImportDialog = () => {
    setPendingImport(null)
  }

  const handleImportReplace = () => {
    const pending = pendingImport
    if (!pending) return

    importSegments(pending.segments, 'replace')
    showImported(
      t('editor.importReplaced', { count: pending.segments.length }),
      pending,
    )
    dismissImportDialog()
  }

  const handleImportMerge = () => {
    const pending = pendingImport
    if (!pending) return

    const added = pending.segments.filter(
      (segment) =>
        !editingSegments.some((other) => isSameTypeAndRange(segment, other)),
    )
    if (added.length > 0) importSegments(added, 'merge')
    showImported(
      t('editor.importAdded', { count: added.length }),
      pending,
      pending.segments.length - added.length,
    )
    dismissImportDialog()
  }

  const handleCreateSegment = (data: CreateSegmentData) => {
    create(data)
    revealActiveRow()
  }

  const handleCreateSegmentOfType = (type: MediaSegmentType) =>
    handleCreateSegment({ type, start: getPlayerTime() })

  /** Saves, unless a time field holds text that is not a usable time. */
  const handleSave = () => {
    const unusable = listRef.current?.querySelector<HTMLInputElement>(
      'input[aria-invalid="true"]',
    )
    if (unusable) {
      unusable.select()
      showNotification({
        type: 'negative',
        message: t('editor.correctTime'),
        id: EDIT_TOAST,
      })
      editToastRef.current = 'shown'
      return
    }
    // Ends the typing, so Escape cannot bring back the time from before it.
    const focused = document.activeElement
    if (
      focused instanceof HTMLInputElement &&
      listRef.current?.contains(focused)
    ) {
      focused.blur()
    }
    void save()
  }

  // Everywhere, or the browser would save the page.
  useHotkey('Mod+S', handleSave, { enabled: true })

  const isPageShown = useIsPageShown()
  /** Whether Ctrl+C and Ctrl+V are for the segments, not for a text or a dialog. */
  const isForSegments = ({ target }: ClipboardEvent) =>
    isPageShown &&
    window.getSelection()?.isCollapsed !== false &&
    !(target instanceof Element && target.closest('input, textarea')) &&
    !isPopupFocused()
  // These events need no permission, and work on a page without HTTPS.
  const onCopy = React.useEffectEvent((event: ClipboardEvent) => {
    if (!isForSegments(event) || editingSegments.length === 0) return
    event.preventDefault()
    event.clipboardData?.setData(
      'text/plain',
      segmentsToIntroSkipperClipboardText(editingSegments),
    )
    showNotification({
      type: 'positive',
      message: t('editor.copiedAllAsJson'),
    })
  })
  const onPaste = React.useEffectEvent((event: ClipboardEvent) => {
    if (!isForSegments(event)) return
    event.preventDefault()
    importText(event.clipboardData?.getData('text/plain') ?? '')
  })
  React.useEffect(() => {
    document.addEventListener('copy', onCopy)
    document.addEventListener('paste', onPaste)
    return () => {
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('paste', onPaste)
    }
  }, [])

  // In a text field, the browser's own undo runs.
  useHotkey('Mod+Z', undo, { ignoreInputs: true })
  useHotkey('Mod+Shift+Z', redo, { ignoreInputs: true })
  useHotkey('Mod+Y', redo, { ignoreInputs: true })

  const seekToActive = (boundary: 'startSeconds' | 'endSeconds') => {
    const segment = elementAt(editingSegments, activeIndex)
    if (segment) handlePlayerTimestamp(segment[boundary])
  }
  useHotkey('Shift+E', () => seekToActive('startSeconds'))
  useHotkey('Shift+F', () => seekToActive('endSeconds'))

  useHotkey('Delete', () => {
    handleDeleteSegment(activeIndex)
    revealActiveRow()
  })

  const stepRow = (direction: -1 | 1) => {
    // The arrow keys would go on moving a handle of the row left behind.
    const focused = document.activeElement
    if (focused instanceof HTMLElement && listRef.current?.contains(focused))
      focused.blur()
    step(direction)
    revealActiveRow()
  }
  useHotkey('[', () => stepRow(-1))
  useHotkey(']', () => stepRow(1))

  const overlaps = getOverlaps(editingSegments)

  return (
    <div
      className={cn(
        'mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4',
        showVideoPlayer && PLAYER_COLUMNS,
        className,
      )}
    >
      {showVideoPlayer ? (
        <PlaybackProvider engine={engine}>
          <Player
            item={playbackItem}
            videoRef={videoRef}
            mediaSourceControls={{
              sources: selectableMediaSources,
              value: effectiveMediaSourceId,
              onSelect: setSelectedMediaSourceId,
            }}
            segments={editingSegments}
            onCreateSegment={handleCreateSegment}
            onUpdateSegmentTimestamp={handleUpdateSegmentTimestamp}
          />
        </PlaybackProvider>
      ) : (
        <div className="flex justify-center gap-3">
          <Button
            variant="outline"
            onClick={() => setShowVideoPlayer(true)}
            aria-label={t('player.restore', 'Show player')}
          >
            <Eye className="size-4" aria-hidden="true" />
            {t('player.restore', 'Show player')}
          </Button>
          <SegmentTypeMenu
            onSelect={handleCreateSegmentOfType}
            render={<Button variant="outline" />}
          >
            <Plus className="size-4" aria-hidden="true" />
            {t('editor.newSegment')}
          </SegmentTypeMenu>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-4 side:self-stretch">
        {isLoading ? (
          <SegmentLoadingState count={2} />
        ) : editingSegments.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                {t('editor.noSegmentsTitle', 'No segments yet')}
              </EmptyTitle>
              <EmptyDescription>
                {t(
                  'editor.noSegmentsHint',
                  'Create a segment or paste one from your clipboard.',
                )}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <div className="flex flex-wrap justify-center gap-3">
                <SegmentTypeMenu
                  onSelect={handleCreateSegmentOfType}
                  render={<Button variant="outline" />}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  {t('editor.newSegment')}
                </SegmentTypeMenu>
                <Button variant="outline" onClick={handlePasteFromClipboard}>
                  <ClipboardPaste className="size-4" aria-hidden="true" />
                  {t('editor.paste', 'Paste')}
                </Button>
              </div>
            </EmptyContent>
          </Empty>
        ) : (
          <div ref={listRef} className="flex flex-col gap-3 pbe-2">
            {(showsAllRows
              ? editingSegments
              : editingSegments.slice(0, activeIndex + 1)
            ).map((segment, index) => (
              <SegmentListRow
                key={segment.id}
                segment={segment}
                index={index}
                isActive={index === activeIndex}
                overlapsType={overlaps.get(segment.id)}
                runtimeSeconds={runtimeSeconds}
                frameStepSeconds={frameStepSeconds}
                onUpdate={handleUpdateSegment}
                onDelete={handleDeleteSegment}
                onChangeType={handleChangeSegmentType}
                onPlayerTimestamp={handlePlayerTimestamp}
                onPreview={handlePreview}
                onSetActive={select}
                getPlayerTime={
                  showVideoPlayer && !playbackError ? getPlayerTime : undefined
                }
                playhead={showVideoPlayer ? engine.playhead : undefined}
                onCopyAllAsJson={handleCopyAllAsJson}
              />
            ))}
          </div>
        )}

        {(editingSegments.length > 0 ||
          isDirty ||
          !canSave ||
          canUndo ||
          item.SeriesId) && (
          <EditorActionBar
            item={item}
            canSave={canSave}
            isDirty={isDirty}
            isSaving={isSaving}
            canUndo={canUndo}
            segmentCount={editingSegments.length}
            onUndo={undo}
            onDiscard={handleDiscard}
            onPaste={handlePasteFromClipboard}
            onSave={handleSave}
          />
        )}
      </div>

      <ImportSegmentsDialog
        open={pendingImport !== null}
        existingCount={editingSegments.length}
        onDismiss={dismissImportDialog}
        onMerge={handleImportMerge}
        onReplace={handleImportReplace}
      />

      <UnsavedChangesDialog
        open={isBlocked && (!isSaving || isSaveSlow)}
        canSave={canSave}
        isSaving={isSaving}
        onStay={() => blocker.reset?.()}
        onLeave={() => blocker.proceed?.()}
        onDiscardAndLeave={() => {
          // Match the dialog copy: discard local edits before leaving
          // so they cannot leak back in if this editor stays mounted.
          discard()
          blocker.proceed?.()
        }}
        // The effect above leaves once nothing is unsaved.
        onSaveAndLeave={() => void save()}
      />
    </div>
  )
}
