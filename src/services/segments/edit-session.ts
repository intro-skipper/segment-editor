/**
 * The editor's draft of one item's segments. Edits stay local, sorted by
 * start, until save() replaces the item's whole set on the server; a failed
 * save keeps the draft and refetches what the server holds.
 */

import * as React from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { CreateSegmentData, Segment } from '@/types/segment'
import type { SegmentSnapshot } from './store'
import { UNREAD_SNAPSHOT, replaceSegments } from './store'
import { NO_SEGMENTS, segmentsQueryOptions, useSegments } from './queries'
import { segmentsKeys } from './query-keys'
import type { QueryIdentity } from '@/hooks/queries/query-identity'
import { useQueryIdentity } from '@/hooks/queries/query-identity'
import {
  generateUUID,
  getSegmentsSortedByStart,
  isSameSegment,
  sortSegmentsByStart,
} from '@/lib/segment-utils'
import { elementAt, lookup } from '@/lib/utils'
import type { RangeRules, SegmentRange } from '@/lib/segment-range'
import { placeRange } from '@/lib/segment-range'
import { showError, showNotification } from '@/lib/notifications'
import { useApiStore } from '@/stores/api-store'
import { AppError, ErrorCodes, REQUEST_FAILED } from '@/lib/unified-error'
import { handleQueryError } from '@/hooks/queries/query-error-handling'

const SAVE_ERROR_KEYS = {
  [ErrorCodes.CONFLICT]: 'editor.saveConflict',
  [ErrorCodes.PARTIAL_SAVE]: 'editor.savePartial',
  [ErrorCodes.UNAUTHORIZED]: 'error.unauthorized',
  [ErrorCodes.FORBIDDEN]: 'error.forbidden',
  [ErrorCodes.NOT_FOUND]: 'error.notFound',
} as const

/**
 * The segment a command acts on. Prefer `id`: the list re-sorts after every
 * edit, so an index captured earlier can point at another segment. 'active'
 * resolves when the command applies.
 */
export type SegmentTarget = { id: string } | { index: number } | 'active'

/**
 * Fields an edit changes. Moved boundaries are placed under the range rules,
 * and the edited segment re-sorts and becomes active.
 */
export type SegmentPatch = Partial<
  Pick<Segment, 'type' | 'startSeconds' | 'endSeconds'>
>

interface Draft {
  itemId: string
  segments: Array<Segment> | null
  /** Null until a segment is chosen; until then the first of `preferredType` is active. */
  activeIndex: number | null
  /** The type worked on last, which the next item starts with. */
  preferredType: Segment['type']
  /**
   * The snapshot the draft started from; saving writes from it, so a change
   * made elsewhere meanwhile is a conflict, not silently overwritten.
   * 'reread' after a failed save: the server may hold part of that save.
   */
  base: SegmentSnapshot | 'reread'
  /** The segment being typed in or nudged; its edits undo as one step. */
  inProgressId: string | null
  /** The draft before the last step; null at the first. */
  undoTo: Draft | null
  /** The draft the last undo left; null once another edit follows it. */
  redoTo: Draft | null
}

interface Edit {
  segments: Array<Segment>
  activeIndex: number
  inProgressId?: string | null
}

interface SaveInput {
  /** Who saves: the read, the write and the refetch stay on this identity's key. */
  identity: QueryIdentity
  itemId: string
  base: Draft['base']
  segments: Array<Segment>
}

const emptyDraft = (
  itemId: string,
  preferredType: Segment['type'] = undefined,
): Draft => ({
  itemId,
  segments: null,
  activeIndex: null,
  preferredType,
  base: UNREAD_SNAPSHOT,
  inProgressId: null,
  undoTo: null,
  redoTo: null,
})

/** Without edits, and none undone or discarded either. */
const isUntouched = ({ segments, undoTo, redoTo }: Draft): boolean =>
  !segments && !undoTo && !redoTo

const activeIndexOf = (
  { activeIndex, preferredType }: Draft,
  segments: ReadonlyArray<Segment>,
): number =>
  activeIndex ??
  Math.max(
    0,
    segments.findIndex(({ type }) => type === preferredType),
  )

/** Insertion point after every segment that starts earlier, or ends no later at the same start. */
function findInsertionIndex(
  segments: ReadonlyArray<Segment>,
  segment: Segment,
): number {
  let low = 0
  let high = segments.length
  while (low < high) {
    const mid = (low + high) >> 1
    const candidate = segments[mid]
    if (
      candidate.startSeconds < segment.startSeconds ||
      (candidate.startSeconds === segment.startSeconds &&
        candidate.endSeconds <= segment.endSeconds)
    ) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return low
}

function insertSorted(
  segments: ReadonlyArray<Segment>,
  segment: Segment,
): Edit {
  const activeIndex = findInsertionIndex(segments, segment)
  return { segments: segments.toSpliced(activeIndex, 0, segment), activeIndex }
}

function resolveIndex(
  segments: ReadonlyArray<Segment>,
  activeIndex: number,
  target: SegmentTarget,
): number {
  if (target !== 'active' && 'id' in target) {
    return segments.findIndex((segment) => segment.id === target.id)
  }
  const index = target === 'active' ? activeIndex : target.index
  return index >= 0 && index < segments.length ? index : -1
}

const rangeOf = (segment: Segment): SegmentRange => ({
  start: segment.startSeconds,
  end: segment.endSeconds,
})

/**
 * Time inputs show three decimals, so a boundary that comes back within this
 * of its old value was retyped or rounded, not moved.
 */
const INPUT_PRECISION_SECONDS = 0.0005

/**
 * `next` with the boundaries that moved away from `from` placed under the
 * rules. A boundary the edit left alone keeps its exact old value, so changing
 * only the type or the other boundary keeps what the server holds.
 */
function placeMoved(
  from: SegmentRange,
  next: SegmentRange,
  rules: RangeRules,
): SegmentRange {
  const startMoved = Math.abs(next.start - from.start) > INPUT_PRECISION_SECONDS
  const endMoved = Math.abs(next.end - from.end) > INPUT_PRECISION_SECONDS
  if (!startMoved && !endMoved) return from
  return placeRange(
    {
      start: startMoved ? next.start : from.start,
      end: endMoved ? next.end : from.end,
    },
    rules,
    startMoved && endMoved ? 'both' : startMoved ? 'start' : 'end',
  )
}

const withRange = (
  segment: Omit<Segment, 'startSeconds' | 'endSeconds'>,
  { start, end }: SegmentRange,
): Segment => ({ ...segment, startSeconds: start, endSeconds: end })

const compareStrings = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0

const compareCanonical = (a: Segment, b: Segment): number =>
  a.startSeconds - b.startSeconds ||
  a.endSeconds - b.endSeconds ||
  compareStrings(a.id, b.id) ||
  compareStrings(a.type ?? '', b.type ?? '')

/** Same segments in any order: list order is presentation, not an edit. */
function isSameSegmentSet(
  a: ReadonlyArray<Segment>,
  b: ReadonlyArray<Segment>,
): boolean {
  if (a.length !== b.length) return false
  const sortedB = b.toSorted(compareCanonical)
  return a
    .toSorted(compareCanonical)
    .every((segment, index) => isSameSegment(segment, sortedB[index]))
}

/**
 * Edits one item's segments under `rules`. `enabled: false` edits without
 * reading the server's set, and saving then only adds segments.
 */
export function useSegmentEditSession(
  itemId: string,
  { enabled, rules }: { enabled: boolean; rules: RangeRules },
) {
  const queryClient = useQueryClient()
  const identity = useQueryIdentity()
  const query = useSegments(itemId, { enabled })
  const snapshot = query.data
  // Identity-stable per snapshot, so commands keep their identity between
  // edits and list rows stay cached (see getSegmentsSortedByStart).
  const serverSegments = getSegmentsSortedByStart(
    snapshot?.segments ?? NO_SEGMENTS,
  )

  const [draft, setDraft] = React.useState(() => emptyDraft(itemId))
  if (draft.itemId !== itemId) setDraft(emptyDraft(itemId, draft.preferredType))

  const { t } = useTranslation()
  // Set at once, while `isSaving` follows with the next render.
  const isSaveRunning = React.useRef(false)
  const saveMutation = useMutation({
    mutationFn: async ({
      identity: savedAs,
      itemId: id,
      base,
      segments: next,
    }: SaveInput) =>
      replaceSegments(
        id,
        base === 'reread'
          ? await queryClient.fetchQuery({
              ...segmentsQueryOptions.list(savedAs, id),
              staleTime: 0,
            })
          : base,
        next,
      ),
    // A replace is not safe to replay from the same snapshot; the store
    // already retries each request.
    retry: false,
    onSuccess: (saved, { identity: savedAs, itemId: id }) => {
      queryClient.setQueryData<SegmentSnapshot>(
        segmentsKeys.list(savedAs, id),
        saved,
      )
      showNotification({
        type: 'positive',
        message: t('editor.saved'),
        // Gone before the next episode's rows are worked on, which it covers on phones.
        duration: 2000,
      })
    },
    onError: (cause) => {
      const error = AppError.from(cause)
      if (error.code === ErrorCodes.CANCELLED) return
      handleQueryError(error, { operation: 'Save segments' })
      if (error.recoverable) {
        const { status } = error
        showError(
          t('editor.saveFailed'),
          status === undefined
            ? t('connection.unreachableDescription', {
                address: useApiStore.getState().serverAddress,
              })
            : t('editor.saveServerError', { status }),
        )
        return
      }
      const key = lookup(SAVE_ERROR_KEYS, error.code)
      // Without a key, the message is the server's own explanation, if it gave one.
      const explanation =
        error.message === REQUEST_FAILED ? undefined : error.message
      showError(t('editor.saveFailed'), key ? t(key) : explanation)
    },
    onSettled: (_saved, _error, { identity: savedAs, itemId: id }) => {
      isSaveRunning.current = false
      void queryClient.invalidateQueries({
        queryKey: segmentsKeys.list(savedAs, id),
      })
    },
  })
  const isSaving = saveMutation.isPending

  const segments = draft.segments ?? serverSegments
  const currentActiveIndex = activeIndexOf(draft, segments)
  const canSave = snapshot?.version.kind !== 'unsupported'
  // A draft stays unsaved until its save settles, even if it meanwhile
  // matches the server set: the save in flight may still write older edits.
  const isDirty = isSaving
    ? !isUntouched(draft)
    : draft.segments !== null &&
      !isSameSegmentSet(draft.segments, serverSegments)

  /** `from` as a step to come back to, which a save in between must not change. */
  const toStep = (from: Draft): Draft =>
    from.segments === null && snapshot
      ? { ...from, segments: serverSegments }
      : from

  /** `to`, saving from what `from` started from, or following the server again. */
  const stepTo = (from: Draft, to: Draft): Draft => {
    if (to.segments === null) return to
    const base =
      from.segments === null ? (snapshot ?? UNREAD_SNAPSHOT) : from.base
    const isAtStart =
      base !== 'reread' && isSameSegmentSet(to.segments, base.segments)
    return { ...to, base, segments: isAtStart ? null : to.segments }
  }

  /** `apply` also gets the segments from before the step in progress. */
  const edit = (
    apply: (current: Edit, beforeStep: ReadonlyArray<Segment>) => Edit | null,
  ): void => {
    setDraft((previous) => {
      const beforeStep = previous.undoTo?.segments ?? serverSegments
      const current = previous.segments ?? serverSegments
      const next = apply(
        {
          segments: current,
          activeIndex: activeIndexOf(previous, current),
          inProgressId: previous.inProgressId,
        },
        beforeStep,
      )
      if (next === null) return previous
      const base =
        previous.segments === null
          ? (snapshot ?? UNREAD_SNAPSHOT)
          : previous.base
      const { segments: edited, activeIndex, inProgressId = null } = next
      // A step runs from the first edit in progress to the one that ends it.
      const continuesStep =
        previous.inProgressId !== null &&
        edited[activeIndex]?.id === previous.inProgressId
      const isStepEmpty =
        continuesStep &&
        inProgressId === null &&
        isSameSegmentSet(edited, beforeStep)
      if (isStepEmpty && previous.undoTo) {
        return stepTo(previous, previous.undoTo)
      }
      return {
        itemId: previous.itemId,
        segments: edited,
        activeIndex,
        preferredType: edited[activeIndex]?.type ?? previous.preferredType,
        base,
        inProgressId,
        undoTo: continuesStep ? previous.undoTo : toStep(previous),
        redoTo: null,
      }
    })
  }

  const create = ({ type, start, end }: CreateSegmentData): void => {
    const segment = withRange(
      { id: generateUUID(), itemId, type },
      placeRange({ start, end: end ?? start + 1 }, rules),
    )
    edit(({ segments: current }) => insertSorted(current, segment))
  }

  /**
   * `patch` is the changed fields, or derives them from the segment. An edit
   * `inProgress`, one that typing or a held arrow key will follow up, keeps the
   * segment's place in the list, so its focused control does not move.
   */
  const update = (
    target: SegmentTarget,
    patch: SegmentPatch | ((segment: Segment) => SegmentPatch),
    { inProgress = false }: { inProgress?: boolean } = {},
  ): void => {
    edit(({ segments: current, activeIndex, inProgressId }, beforeStep) => {
      const index = resolveIndex(current, activeIndex, target)
      const segment = elementAt(current, index)
      if (segment === undefined) return null
      // Typing passes through times that move the other boundary for a moment.
      const from =
        (inProgressId === segment.id &&
          beforeStep.find(({ id }) => id === segment.id)) ||
        segment
      const patched = {
        ...segment,
        ...(typeof patch === 'function' ? patch(segment) : patch),
      }
      const updated = withRange(
        patched,
        placeMoved(rangeOf(from), rangeOf(patched), rules),
      )
      const isUnchanged = isSameSegment(segment, updated)
      if (inProgress) {
        return isUnchanged
          ? null
          : {
              segments: current.with(index, updated),
              activeIndex: index,
              inProgressId: segment.id,
            }
      }
      const placed = insertSorted(current.toSpliced(index, 1), updated)
      const changesNothing =
        isUnchanged && placed.activeIndex === index && !inProgressId
      return changesNothing ? null : placed
    })
  }

  const remove = (target: SegmentTarget): void => {
    edit(({ segments: current, activeIndex }) => {
      const index = resolveIndex(current, activeIndex, target)
      if (index === -1) return null
      const remaining = current.toSpliced(index, 1)
      return {
        segments: remaining,
        activeIndex:
          activeIndex > index
            ? activeIndex - 1
            : Math.max(0, Math.min(activeIndex, remaining.length - 1)),
      }
    })
  }

  /** 'replace' swaps the whole draft for `imported`; 'merge' adds them. */
  const importSegments = (
    imported: Array<Segment>,
    mode: 'replace' | 'merge',
  ): void => {
    const placed = imported.map((segment) =>
      withRange(segment, placeRange(rangeOf(segment), rules)),
    )
    edit(({ segments: current, activeIndex }) =>
      mode === 'replace'
        ? { segments: placed.toSorted(sortSegmentsByStart), activeIndex: 0 }
        : {
            segments: [...current, ...placed].sort(sortSegmentsByStart),
            activeIndex,
          },
    )
  }

  const activate = (previous: Draft, activeIndex: number): Draft => ({
    ...previous,
    activeIndex,
    preferredType: (previous.segments ?? serverSegments)[activeIndex]?.type,
  })

  // Rows call this on every pointerdown and focus inside them; returning the
  // same state for an unchanged index lets React skip the re-render.
  const select = (index: number): void => {
    setDraft((previous) =>
      previous.activeIndex === index ? previous : activate(previous, index),
    )
  }

  /** Moves the active segment by `delta`, wrapping at either end. */
  const step = (delta: 1 | -1): void => {
    setDraft((previous) => {
      const current = previous.segments ?? serverSegments
      const count = current.length
      if (count === 0) return previous
      return activate(
        previous,
        (activeIndexOf(previous, current) + delta + count) % count,
      )
    })
  }

  const save = async (): Promise<void> => {
    if (!canSave || !isDirty || isSaving || isSaveRunning.current) return
    if (draft.segments === null) return
    isSaveRunning.current = true
    const saving = draft.segments
    let saved: SegmentSnapshot
    try {
      saved = await saveMutation.mutateAsync({
        identity,
        itemId,
        base: draft.base,
        segments: saving,
      })
    } catch (error) {
      // onError reported it; the draft stays for another try. A draft that
      // started before the server set loaded keeps only adding segments.
      if (draft.base === UNREAD_SNAPSHOT) return
      // Unless the server refused the write, it may hold edits undone since.
      const { status = 0 } = AppError.from(error)
      const isRefused = status >= 400 && status < 500
      const before = isRefused ? null : serverSegments
      setDraft((previous) =>
        previous.itemId !== itemId || isUntouched(previous)
          ? previous
          : {
              ...previous,
              segments: previous.segments ?? before,
              base: 'reread',
            },
      )
      return
    }
    // Clear only the draft this save wrote. Edits made while it was in
    // flight stay unsaved, now on top of what it wrote.
    setDraft((previous) => {
      if (previous.itemId !== itemId) return previous
      // The item was left and opened again since, so nothing was undone in it.
      if (isUntouched(previous)) return previous
      return previous.segments && isSameSegmentSet(previous.segments, saving)
        ? { ...previous, segments: null }
        : {
            ...previous,
            // Without edits, they were all undone since, and the save was not.
            segments: previous.segments ?? serverSegments,
            base: saved,
          }
    })
  }

  const discard = (): void => {
    setDraft((previous) => ({
      ...emptyDraft(itemId, previous.preferredType),
      undoTo: previous,
    }))
  }

  /** Takes back the last edit, removal, import or discard, also after a save. */
  const undo = (): void => {
    setDraft((previous) =>
      previous.undoTo === null
        ? previous
        : { ...stepTo(previous, previous.undoTo), redoTo: toStep(previous) },
    )
  }

  const redo = (): void => {
    setDraft((previous) =>
      previous.redoTo === null ? previous : stepTo(previous, previous.redoTo),
    )
  }

  return {
    segments,
    activeIndex: currentActiveIndex,
    isLoading: query.isLoading,
    canSave,
    isDirty,
    isSaving,
    canUndo: draft.undoTo !== null,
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
  }
}
