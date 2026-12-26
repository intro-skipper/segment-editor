/**
 * The segment edit session against a fake Jellyfin at `fetch`: what the
 * draft holds, when it counts as unsaved, and what a save leaves behind.
 *
 * @vitest-environment jsdom
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import type { ReactNode } from 'react'
import type * as Notifications from '@/lib/notifications'
import i18n from '@/i18n/config'
import type { RangeRules } from '@/lib/segment-range'
import { currentQueryIdentity } from '@/hooks/queries/query-identity'
import { useSegmentEditSession } from '@/services/segments/edit-session'
import { segmentsKeys } from '@/services/segments/query-keys'
import type { SegmentSnapshot } from '@/services/segments/store'
import { fakeSegmentServer, segment } from './helpers/fake-segment-server'
import { useApiStore } from '@/stores/api-store'

const showErrorMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/notifications', async (importOriginal) => ({
  ...(await importOriginal<typeof Notifications>()),
  showError: showErrorMock,
}))

const ITEM_ID = '6872cc2e-33a9-909b-7b2d-07ab03abcb03'
const OTHER_ITEM_ID = '7872cc2e-33a9-909b-7b2d-07ab03abcb03'
const RECAP = segment('38f9667b-0b42-4900-87d8-94b181223490', 'Recap', 0, 30)
const INTRO = segment('48f9667b-0b42-4900-87d8-94b181223490', 'Intro', 60, 90)
const OUTRO = segment(
  '58f9667b-0b42-4900-87d8-94b181223490',
  'Outro',
  1200,
  1260,
)

/** A 20-minute episode without frame snapping, unless a test says otherwise. */
const RULES: RangeRules = { runtimeSeconds: 1300 }

function renderSession(itemId = ITEM_ID, rules = RULES) {
  // Mutation retry matches the app's QueryClient (main.tsx).
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: 1 } },
  })
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)
  const view = renderHook(
    ({ id }) => useSegmentEditSession(id, { enabled: true, rules }),
    { wrapper, initialProps: { id: itemId } },
  )
  return { ...view, queryClient }
}

async function renderLoadedSession(rules = RULES) {
  const view = renderSession(ITEM_ID, rules)
  await waitFor(() => expect(view.result.current.isLoading).toBe(false))
  return view
}

/** Refetches the item's segments the way a focus or reconnect would. */
async function refetch(queryClient: QueryClient) {
  await act(() => queryClient.refetchQueries())
}

const types = (segments: Array<{ type?: unknown }>) =>
  segments.map((s) => s.type)

const count = (server: ReturnType<typeof fakeSegmentServer>, method: string) =>
  server.requests.filter((r) => r.method === method).length

afterEach(() => {
  vi.restoreAllMocks()
  showErrorMock.mockClear()
})

describe('segment edit session', () => {
  it('lists the server segments by start and starts clean', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [OUTRO, RECAP] })
    const { result } = await renderLoadedSession()

    expect(types(result.current.segments)).toEqual(['Recap', 'Outro'])
    expect(result.current.isDirty).toBe(false)
  })

  it('is dirty after an edit and clean again once the edit is undone', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [INTRO] })
    const { result } = await renderLoadedSession()

    act(() => result.current.update({ id: INTRO.id }, { endSeconds: 95 }))
    expect(result.current.isDirty).toBe(true)

    act(() => result.current.update({ id: INTRO.id }, { endSeconds: 90 }))
    expect(result.current.isDirty).toBe(false)
  })

  it('does not count a reordering of same-start segments as an edit', async () => {
    const long = segment(
      '68f9667b-0b42-4900-87d8-94b181223490',
      'Intro',
      0,
      100,
    )
    const short = segment(
      '78f9667b-0b42-4900-87d8-94b181223490',
      'Recap',
      0,
      50,
    )
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [long, short] })
    const { result } = await renderLoadedSession()

    act(() => result.current.update({ id: short.id }, { endSeconds: 60 }))
    act(() => result.current.update({ id: short.id }, { endSeconds: 50 }))

    expect(types(result.current.segments)).toEqual(['Recap', 'Intro'])
    expect(result.current.isDirty).toBe(false)
  })

  it('keeps the edited segment active as it re-sorts', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [RECAP, INTRO] })
    const { result } = await renderLoadedSession()

    act(() =>
      result.current.update(
        { id: RECAP.id },
        { startSeconds: 100, endSeconds: 120 },
      ),
    )

    expect(types(result.current.segments)).toEqual(['Intro', 'Recap'])
    expect(result.current.activeIndex).toBe(1)
  })

  it('starts the next item on the type worked on last, if it has one', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [RECAP, INTRO] })
    const { result, rerender } = await renderLoadedSession()
    expect(result.current.activeIndex).toBe(0)

    act(() => result.current.select(1))
    fakeSegmentServer({
      itemId: OTHER_ITEM_ID,
      bulk: true,
      segments: [RECAP, INTRO, OUTRO].map((s) => ({
        ...s,
        itemId: OTHER_ITEM_ID,
      })),
    })
    rerender({ id: OTHER_ITEM_ID })
    await waitFor(() => expect(result.current.segments).toHaveLength(3))
    expect(result.current.activeIndex).toBe(1)

    act(() => result.current.update('active', { endSeconds: 95 }))
    act(() => result.current.discard())
    expect(result.current.activeIndex).toBe(1)
  })

  it('keeps a segment in its place until its edit is no longer in progress', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [RECAP, INTRO] })
    const { result } = await renderLoadedSession()
    const move = (options?: { inProgress: boolean }) =>
      act(() =>
        result.current.update(
          { id: RECAP.id },
          { startSeconds: 100, endSeconds: 120 },
          options,
        ),
      )

    move({ inProgress: true })
    expect(types(result.current.segments)).toEqual(['Recap', 'Intro'])

    move()
    expect(types(result.current.segments)).toEqual(['Intro', 'Recap'])
  })

  it('undoes an edit typed in several strokes as one step', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [INTRO] })
    const { result } = await renderLoadedSession()
    const typeEnd = (endSeconds: number, inProgress: boolean) =>
      act(() =>
        result.current.update({ id: INTRO.id }, { endSeconds }, { inProgress }),
      )

    act(() => result.current.update({ id: INTRO.id }, { type: 'Recap' }))
    typeEnd(91, true)
    typeEnd(915, true)
    typeEnd(915, false)
    act(() => result.current.undo())

    expect(result.current.segments).toMatchObject([
      { type: 'Recap', endSeconds: INTRO.endSeconds },
    ])
    act(() => result.current.undo())
    expect(result.current.isDirty).toBe(false)
  })

  it('leaves no trace of typing that ends where it began', async () => {
    // The stored end lies between frames, where an edit would not leave it.
    const stored = { ...INTRO, endSeconds: 90.4 }
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [stored] })
    const { result } = await renderLoadedSession({
      ...RULES,
      frameStepSeconds: 1,
    })
    const type = (startSeconds: number, endSeconds: number, done?: true) =>
      act(() =>
        result.current.update(
          { id: INTRO.id },
          { startSeconds, endSeconds },
          { inProgress: !done },
        ),
      )

    type(100, 130.4)
    type(60, 90.4)
    type(60, 90.4, true)

    expect(result.current.segments).toEqual([
      expect.objectContaining({ startSeconds: 60, endSeconds: 90.4 }),
    ])
    expect(result.current.isDirty).toBe(false)
    expect(result.current.canUndo).toBe(false)
  })

  it('redoes what was undone until another edit follows', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [INTRO] })
    const { result } = await renderLoadedSession()
    const setEnd = (endSeconds: number) =>
      act(() => result.current.update({ id: INTRO.id }, { endSeconds }))
    const end = () => result.current.segments[0].endSeconds

    setEnd(91)
    setEnd(92)
    act(() => result.current.undo())
    act(() => result.current.undo())
    expect(end()).toBe(90)
    act(() => result.current.redo())
    expect(end()).toBe(91)
    act(() => result.current.redo())
    expect(end()).toBe(92)

    act(() => result.current.undo())
    setEnd(95)
    act(() => result.current.redo())
    expect(end()).toBe(95)
  })

  it('undoes a discard', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [INTRO] })
    const { result } = await renderLoadedSession()

    act(() => result.current.remove({ id: INTRO.id }))
    act(() => result.current.discard())
    expect(types(result.current.segments)).toEqual(['Intro'])

    act(() => result.current.undo())
    expect(result.current.segments).toEqual([])
  })

  it('undoes an edit after it was saved, and saves that', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO, OUTRO],
    })
    const { result } = await renderLoadedSession()

    act(() => result.current.remove({ id: INTRO.id }))
    await act(() => result.current.save())
    act(() => result.current.undo())
    expect(types(result.current.segments)).toEqual(['Intro', 'Outro'])
    expect(result.current.isDirty).toBe(true)

    act(() => result.current.redo())
    expect(result.current.isDirty).toBe(false)

    act(() => result.current.undo())
    await act(() => result.current.save())
    expect(types(server.stored())).toEqual(['Intro', 'Outro'])
    expect(showErrorMock).not.toHaveBeenCalled()
  })

  it('keeps an undo made while the save was running', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result } = await renderLoadedSession()
    const release = server.hold('PUT')

    act(() => result.current.remove({ id: INTRO.id }))
    let saving: Promise<void> = Promise.resolve()
    act(() => {
      saving = result.current.save()
    })
    act(() => result.current.undo())
    release()
    await act(() => saving)

    expect(server.stored()).toEqual([])
    expect(types(result.current.segments)).toEqual(['Intro'])
    expect(result.current.isDirty).toBe(true)
  })

  it.each(['undo', 'discard'] as const)(
    'stays unsaved after %s while the save that writes the edit runs',
    async (command) => {
      const server = fakeSegmentServer({
        itemId: ITEM_ID,
        bulk: true,
        segments: [INTRO],
      })
      const { result } = await renderLoadedSession()
      const release = server.hold('PUT')
      act(() => result.current.remove({ id: INTRO.id }))
      let saving: Promise<void> = Promise.resolve()
      act(() => {
        saving = result.current.save()
      })
      await waitFor(() => expect(result.current.isSaving).toBe(true))

      act(() => result.current[command]())
      expect(result.current.isDirty).toBe(true)

      release()
      await act(() => saving)
      expect(types(result.current.segments)).toEqual(['Intro'])
      expect(result.current.isDirty).toBe(true)
    },
  )

  it('shows what a save wrote when the item was left and opened again meanwhile', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, rerender } = await renderLoadedSession()
    const release = server.hold('PUT')
    act(() => result.current.update({ id: INTRO.id }, { endSeconds: 95 }))
    let saving: Promise<void> = Promise.resolve()
    act(() => {
      saving = result.current.save()
    })

    rerender({ id: OTHER_ITEM_ID })
    rerender({ id: ITEM_ID })
    release()
    await act(() => saving)

    await waitFor(() => {
      expect(result.current.segments.map((s) => s.endSeconds)).toEqual([95])
    })
    expect(result.current.isDirty).toBe(false)
  })

  it('follows the server again once every edit is undone', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, queryClient } = await renderLoadedSession()

    act(() => result.current.update({ id: INTRO.id }, { endSeconds: 95 }))
    server.changeElsewhere([RECAP])
    await refetch(queryClient)
    act(() => result.current.undo())

    expect(types(result.current.segments)).toEqual(['Recap'])
    expect(result.current.isDirty).toBe(false)
  })

  it('removes the targeted segment after edits re-sorted the list', async () => {
    fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [RECAP, INTRO, OUTRO],
    })
    const { result } = await renderLoadedSession()

    act(() =>
      result.current.update(
        { id: OUTRO.id },
        { startSeconds: 10, endSeconds: 20 },
      ),
    )
    act(() => result.current.remove({ id: INTRO.id }))

    expect(types(result.current.segments)).toEqual(['Recap', 'Outro'])
  })

  it('saves the draft, then follows the server again', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, queryClient } = await renderLoadedSession()

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    await act(() => result.current.save())

    expect(types(server.stored())).toEqual(['Intro', 'Outro'])
    expect(result.current.isDirty).toBe(false)

    server.changeElsewhere([RECAP])
    await refetch(queryClient)
    expect(types(result.current.segments)).toEqual(['Recap'])
  })

  it('follows the server again when typing ends in the same moment as the save starts', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, queryClient } = await renderLoadedSession()

    const target = { id: INTRO.id }
    const change = { endSeconds: 95 }
    act(() => result.current.update(target, change, { inProgress: true }))
    await act(() => {
      result.current.update(target, change)
      return result.current.save()
    })

    server.changeElsewhere([RECAP])
    await refetch(queryClient)
    expect(types(result.current.segments)).toEqual(['Recap'])
  })

  it("writes the saved set to the signed-in identity's key and refetches it", async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, queryClient } = await renderLoadedSession()
    const key = segmentsKeys.list(currentQueryIdentity(), ITEM_ID)
    const release = server.hold('GET')

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    await act(() => result.current.save())

    const cached = queryClient.getQueryData<SegmentSnapshot>(key)
    expect(types(cached?.segments ?? [])).toEqual(['Intro', 'Outro'])
    expect(queryClient.getQueryState(key)?.fetchStatus).toBe('fetching')
    release()
  })

  it('writes a save to the identity it started under, even after a switch', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, queryClient } = await renderLoadedSession()
    const savedAs = segmentsKeys.list(currentQueryIdentity(), ITEM_ID)
    const release = server.hold('PUT')

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    let saving: Promise<void> = Promise.resolve()
    act(() => {
      saving = result.current.save()
    })
    act(() => {
      useApiStore.setState({ userId: 'another-user' })
    })
    release()
    await act(() => saving)

    const cached = queryClient.getQueryData<SegmentSnapshot>(savedAs)
    expect(types(cached?.segments ?? [])).toEqual(['Intro', 'Outro'])
  })

  it('keeps the draft when the server rejects the save, without replaying it', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result } = await renderLoadedSession()
    server.fail('PUT', 400)

    act(() => result.current.remove({ id: INTRO.id }))
    await act(() => result.current.save())

    expect(result.current.segments).toEqual([])
    expect(result.current.isDirty).toBe(true)
    expect(count(server, 'PUT')).toBe(1)
    expect(types(server.stored())).toEqual(['Intro'])
    expect(showErrorMock).toHaveBeenCalledWith(
      'Save segments failed',
      undefined,
    )
  })

  it('names the error of a server that fails to save', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: false,
      segments: [],
    })
    const { result } = await renderLoadedSession()
    server.fail('POST', 500)

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    await act(() => result.current.save())

    expect(showErrorMock).toHaveBeenCalledWith(
      'Save segments failed',
      expect.stringContaining('(500)'),
    )
  })

  it('reports a conflict, keeps the draft, and overwrites on the next save', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result } = await renderLoadedSession()

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    server.changeElsewhere([RECAP])
    await act(() => result.current.save())

    expect(showErrorMock).toHaveBeenCalledWith(
      'Save segments failed',
      expect.stringContaining('changed on the server'),
    )
    expect(types(result.current.segments)).toEqual(['Intro', 'Outro'])
    expect(types(server.stored())).toEqual(['Recap'])

    await act(() => result.current.save())
    expect(types(server.stored())).toEqual(['Intro', 'Outro'])
    expect(result.current.isDirty).toBe(false)
  })

  it('reports a conflict for a change made elsewhere even after a refetch mid-edit', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, queryClient } = await renderLoadedSession()

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    server.changeElsewhere([RECAP])
    await refetch(queryClient)
    await act(() => result.current.save())

    expect(showErrorMock).toHaveBeenCalledWith(
      'Save segments failed',
      expect.stringContaining('changed on the server'),
    )
    expect(types(server.stored())).toEqual(['Recap'])
  })

  it('words a failed save in the chosen language', async () => {
    const server = fakeSegmentServer({ itemId: ITEM_ID, bulk: true })
    const { result } = await renderLoadedSession()
    await act(() => i18n.changeLanguage('fr'))
    act(() => result.current.importSegments([INTRO], 'replace'))
    server.changeElsewhere([RECAP])
    await act(() => result.current.save())
    await act(() => i18n.changeLanguage('en-US'))

    expect(showErrorMock).toHaveBeenCalledWith(
      "Échec de l'enregistrement des segments",
      expect.stringContaining('Les segments ont changé'),
    )
  })

  it('reports a partial delete-then-create and finishes it on the next save', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: false,
      segments: [RECAP],
    })
    const { result } = await renderLoadedSession()
    server.fail('POST', 400, { after: 1, times: 1 })

    act(() => result.current.importSegments([INTRO, OUTRO], 'replace'))
    await act(() => result.current.save())

    expect(showErrorMock).toHaveBeenCalledWith(
      'Save segments failed',
      expect.stringContaining('Only some of the changes'),
    )
    expect(result.current.isDirty).toBe(true)

    await act(() => result.current.save())
    expect(server.stored()).toMatchObject([
      { type: 'Intro', startSeconds: 60, endSeconds: 90 },
      { type: 'Outro', startSeconds: 1200, endSeconds: 1260 },
    ])
  })

  it.each(['undo', 'discard'] as const)(
    'can put back what a partial save removed when %s came first',
    async (command) => {
      const server = fakeSegmentServer({
        itemId: ITEM_ID,
        bulk: false,
        segments: [RECAP],
      })
      const { result } = await renderLoadedSession()
      server.fail('POST', 400, { times: 1 })
      const release = server.hold('POST')

      act(() => result.current.importSegments([INTRO], 'replace'))
      let saving: Promise<void> = Promise.resolve()
      act(() => {
        saving = result.current.save()
      })
      act(() => result.current[command]())
      release()
      await act(() => saving)
      expect(server.stored()).toEqual([])

      await waitFor(() => expect(result.current.isDirty).toBe(true))
      expect(types(result.current.segments)).toEqual(['Recap'])
      await act(() => result.current.save())
      expect(types(server.stored())).toEqual(['Recap'])
    },
  )

  it('can take back an undone edit that was saved without a reply', async () => {
    const server = fakeSegmentServer({ itemId: ITEM_ID, bulk: false })
    const { result } = await renderLoadedSession()
    server.loseReply('POST')
    const release = server.hold('POST')

    act(() => result.current.importSegments([INTRO], 'replace'))
    let saving: Promise<void> = Promise.resolve()
    act(() => {
      saving = result.current.save()
    })
    act(() => result.current.undo())
    release()
    await act(() => saving)
    expect(types(server.stored())).toEqual(['Intro'])

    await waitFor(() => expect(result.current.isDirty).toBe(true))
    expect(result.current.segments).toEqual([])
    await act(() => result.current.save())
    expect(server.stored()).toEqual([])
  })

  it('follows the server when all edits were undone during a save that wrote nothing', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, queryClient } = await renderLoadedSession()
    server.fail('PUT', 400, { times: 1 })
    const release = server.hold('PUT')

    act(() => result.current.remove({ id: INTRO.id }))
    let saving: Promise<void> = Promise.resolve()
    act(() => {
      saving = result.current.save()
    })
    act(() => result.current.undo())
    release()
    await act(() => saving)
    server.changeElsewhere([RECAP])
    await refetch(queryClient)

    await waitFor(() =>
      expect(types(result.current.segments)).toEqual(['Recap']),
    )
    expect(result.current.isDirty).toBe(false)
  })

  it('follows the server when all edits were undone during a save that conflicts', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result } = await renderLoadedSession()
    server.changeElsewhere([RECAP])
    const release = server.hold('PUT')

    act(() => result.current.remove({ id: INTRO.id }))
    let saving: Promise<void> = Promise.resolve()
    act(() => {
      saving = result.current.save()
    })
    act(() => result.current.undo())
    release()
    await act(() => saving)

    await waitFor(() =>
      expect(types(result.current.segments)).toEqual(['Recap']),
    )
    expect(result.current.isDirty).toBe(false)
  })

  it('keeps edits made while a save is in flight', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result } = await renderLoadedSession()
    const release = server.hold('PUT')

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    let saved: Promise<void> = Promise.resolve()
    act(() => {
      saved = result.current.save()
    })
    act(() => result.current.create({ type: 'Recap', start: 0, end: 30 }))
    release()
    await act(() => saved)

    expect(types(server.stored())).toEqual(['Intro', 'Outro'])
    expect(types(result.current.segments)).toEqual(['Recap', 'Intro', 'Outro'])
    expect(result.current.isDirty).toBe(true)
  })

  it('saves edits made during a save on top of what it wrote', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result } = await renderLoadedSession()
    const release = server.hold('PUT')

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    let saved: Promise<void> = Promise.resolve()
    act(() => {
      saved = result.current.save()
    })
    act(() => result.current.create({ type: 'Recap', start: 0, end: 30 }))
    release()
    await act(() => saved)
    await act(() => result.current.save())

    expect(showErrorMock).not.toHaveBeenCalled()
    expect(types(server.stored())).toEqual(['Recap', 'Intro', 'Outro'])
  })

  it('stays unsaved during a save even when edits return to the server set', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result } = await renderLoadedSession()
    const release = server.hold('PUT')

    act(() => result.current.remove({ id: INTRO.id }))
    let saved: Promise<void> = Promise.resolve()
    act(() => {
      saved = result.current.save()
    })
    await waitFor(() => expect(result.current.isSaving).toBe(true))
    act(() => result.current.importSegments([INTRO], 'replace'))

    expect(result.current.isDirty).toBe(true)
    release()
    await act(() => saved)
  })

  it("keeps the next item's conflict guard when a save fails after switching items", async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result, rerender } = await renderLoadedSession()
    const release = server.hold('PUT')
    server.fail('PUT', 400, { times: 1 })

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    let saved: Promise<void> = Promise.resolve()
    act(() => {
      saved = result.current.save()
    })
    rerender({ id: OTHER_ITEM_ID })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    act(() => result.current.create({ type: 'Recap', start: 0, end: 30 }))
    release()
    await act(() => saved)
    showErrorMock.mockClear()

    server.changeElsewhere([OUTRO])
    await act(() => result.current.save())

    expect(showErrorMock).toHaveBeenCalledWith(
      'Save segments failed',
      expect.stringContaining('changed on the server'),
    )
    expect(types(server.stored())).toEqual(['Outro'])
  })

  it('ignores a second save while one is in flight', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const { result } = await renderLoadedSession()
    const release = server.hold('PUT')

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    let saved: Promise<void> = Promise.resolve()
    act(() => {
      saved = result.current.save()
      // Before React has rendered that the first one is running.
      void result.current.save()
    })
    await waitFor(() => expect(result.current.isSaving).toBe(true))
    await act(() => result.current.save())
    release()
    await act(() => saved)

    expect(count(server, 'PUT')).toBe(1)
    expect(showErrorMock).not.toHaveBeenCalled()
  })

  it('only adds segments from a draft started before the server set loaded', async () => {
    const server = fakeSegmentServer({
      itemId: ITEM_ID,
      bulk: true,
      segments: [INTRO],
    })
    const release = server.hold('GET')
    const { result } = renderSession()

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    release()
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(() => result.current.save())

    expect(server.writes()).toEqual([`POST MediaSegmentsApi/${ITEM_ID}`])
    expect(types(server.stored())).toEqual(['Intro', 'Outro'])
  })

  it('keeps the minimum length when the end moves before the start', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [INTRO] })
    const { result } = await renderLoadedSession()

    act(() => result.current.update({ id: INTRO.id }, { endSeconds: 30 }))

    expect(result.current.segments).toMatchObject([
      { startSeconds: 60, endSeconds: 60.1 },
    ])
  })

  it('snaps a moved boundary to frames and leaves the other one as it was', async () => {
    const unsnapped = segment(
      '88f9667b-0b42-4900-87d8-94b181223490',
      'Intro',
      60.2,
      90.3,
    )
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [unsnapped] })
    const { result } = await renderLoadedSession({
      runtimeSeconds: 1300,
      frameStepSeconds: 0.5,
    })

    act(() =>
      result.current.update({ id: unsnapped.id }, { startSeconds: 61.1 }),
    )

    expect(result.current.segments).toMatchObject([
      { startSeconds: 61, endSeconds: 90.3 },
    ])
  })

  it('creates a segment inside the media even at its very end', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true })
    const { result } = await renderLoadedSession({ runtimeSeconds: 100 })

    act(() => result.current.create({ type: 'Outro', start: 99.98 }))

    expect(result.current.segments).toMatchObject([
      { startSeconds: 99.9, endSeconds: 100 },
    ])
  })

  it('stretches an imported segment to the minimum length', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true })
    const { result } = await renderLoadedSession()

    act(() =>
      result.current.importSegments(
        [segment('98f9667b-0b42-4900-87d8-94b181223490', 'Recap', 10, 10.05)],
        'replace',
      ),
    )

    expect(result.current.segments).toMatchObject([
      { startSeconds: 10, endSeconds: 10.1 },
    ])
  })

  it('keeps the server boundaries when an edit hands them back rounded', async () => {
    const precise = segment(
      'a8f9667b-0b42-4900-87d8-94b181223490',
      'Intro',
      60.2345678,
      90.1234567,
    )
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [precise] })
    const { result } = await renderLoadedSession({
      runtimeSeconds: 1300,
      frameStepSeconds: 0.5,
    })

    act(() =>
      result.current.update(
        { id: precise.id },
        { type: 'Recap', startSeconds: 60.235, endSeconds: 90.123 },
      ),
    )

    expect(result.current.segments).toMatchObject([
      { type: 'Recap', startSeconds: 60.2345678, endSeconds: 90.1234567 },
    ])
  })

  it('pulls a start past the media back before the end when only the end moves', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [OUTRO] })
    const { result } = await renderLoadedSession({ runtimeSeconds: 1150 })

    act(() => result.current.update({ id: OUTRO.id }, { endSeconds: 1149 }))

    expect(result.current.segments).toMatchObject([
      { startSeconds: 1149.9, endSeconds: 1150 },
    ])
  })

  it('keeps boundaries held back by the minimum length on frames', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [INTRO] })
    const { result } = await renderLoadedSession({
      runtimeSeconds: 1300,
      frameStepSeconds: 0.04,
    })

    act(() =>
      result.current.importSegments(
        [segment('b8f9667b-0b42-4900-87d8-94b181223490', 'Recap', 10, 10.04)],
        'merge',
      ),
    )
    act(() => result.current.update({ id: INTRO.id }, { startSeconds: 89.99 }))

    expect(result.current.segments).toMatchObject([
      { type: 'Recap', startSeconds: 10, endSeconds: 10.12 },
      { type: 'Intro', startSeconds: 89.88, endSeconds: 90 },
    ])
  })

  it('drops the draft when the item changes', async () => {
    fakeSegmentServer({ itemId: ITEM_ID, bulk: true, segments: [INTRO] })
    const { result, rerender } = await renderLoadedSession()

    act(() => result.current.create({ type: 'Outro', start: 1200, end: 1260 }))
    rerender({ id: OTHER_ITEM_ID })
    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(types(result.current.segments)).toEqual(['Intro'])
    expect(result.current.isDirty).toBe(false)
  })
})
