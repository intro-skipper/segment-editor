import { describe, expect, it, vi } from 'vitest'
import { createPluginHistory } from '@/lib/plugin-history'

describe('createPluginHistory', () => {
  it('goes back only once the blocker allows it', async () => {
    const history = createPluginHistory('/')
    history.push('/series/1')
    history.push('/player/1')
    const blockerFn = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    const unblock = history.block({ blockerFn })

    history.back()
    await vi.waitFor(() => {
      expect(blockerFn).toHaveBeenCalledTimes(1)
    })
    await Promise.resolve()
    expect(history.location.pathname).toBe('/player/1')

    history.back()
    await vi.waitFor(() => {
      expect(history.location.pathname).toBe('/series/1')
    })
    expect(blockerFn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'BACK',
        nextLocation: expect.objectContaining({ pathname: '/series/1' }),
      }),
    )

    unblock()
    history.back()
    expect(history.location.pathname).toBe('/')
  })

  it('stays on the first page without asking', () => {
    const history = createPluginHistory('/')
    const blockerFn = vi.fn()
    history.block({ blockerFn })

    history.back()

    expect(blockerFn).not.toHaveBeenCalled()
    expect(history.location.pathname).toBe('/')
  })
})
