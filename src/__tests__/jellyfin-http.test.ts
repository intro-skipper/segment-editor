import { afterEach, describe, expect, it, vi } from 'vitest'
import { jellyfinFetchEmpty, jellyfinFetchJson } from '@/services/jellyfin/http'
import { AppError, ErrorCodes } from '@/lib/unified-error'

const baseOptions = {
  accessToken: 'secret-token',
  baseUrl: 'http://localhost:8096',
  endpoint: 'MediaSegmentsApi/item-id',
} as const

describe('jellyfin http helper', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('sends authenticated JSON requests without ApiKey query params', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ Id: 'segment-id' }), { status: 200 }),
      )

    await jellyfinFetchJson({
      ...baseOptions,
      body: { Name: 'Intro' },
      method: 'POST',
      query: new URLSearchParams({ providerId: 'IntroSkipper' }),
    })

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe(
      'http://localhost:8096/MediaSegmentsApi/item-id?providerId=IntroSkipper',
    )
    expect(String(url)).not.toContain('ApiKey')
    expect(init?.headers).toMatchObject({
      Authorization: expect.stringMatching(
        /^MediaBrowser Client="Segment%20Editor", Device="[^"]+", DeviceId="[^"]+", Version="1\.0\.0", Token="secret-token"$/,
      ),
      'Content-Type': 'application/json',
    })
    expect(init?.body).toBe(JSON.stringify({ Name: 'Intro' }))
  })

  it('supports conditional writes and exposes response headers', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { ETag: '"v2"' },
      }),
    )
    let responseEtag: string | null = null

    await jellyfinFetchJson({
      ...baseOptions,
      headers: { 'If-Match': '"v1"' },
      method: 'PUT',
      onResponse: (response) => {
        responseEtag = response.headers.get('ETag')
      },
    })

    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      'If-Match': '"v1"',
    })
    expect(responseEtag).toBe('"v2"')
  })

  it('maps non-2xx responses through AppError status mapping', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('', { status: 403 }),
    )

    await expect(
      jellyfinFetchEmpty({ ...baseOptions, method: 'DELETE' }),
    ).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN, status: 403 })
  })

  it.each([
    [
      'a JSON string',
      '"End is too early, token=abc"',
      'End is too early, [REDACTED]',
    ],
    [
      'a string with a spaced token',
      '"End is too early, authorization: Bearer abc"',
      'End is too early, [REDACTED]',
    ],
    ['problem details', '{"title":"Validation failed"}', 'Request failed'],
    ['an empty JSON string', '""', 'Request failed'],
    ['nothing', '', 'Request failed'],
  ])('words a 400 whose body is %s', async (_body, body, message) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(body, { status: 400 }),
    )

    await expect(
      jellyfinFetchEmpty({ ...baseOptions, method: 'POST' }),
    ).rejects.toMatchObject({ code: ErrorCodes.VALIDATION_ERROR, message })
  })

  it('stays a cancellation when aborted while a 400 explains itself', async () => {
    const aborted = new DOMException('Aborted', 'AbortError')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        new ReadableStream({ pull: (stream) => stream.error(aborted) }),
        { status: 400 },
      ),
    )

    await expect(
      jellyfinFetchEmpty({ ...baseOptions, method: 'POST' }),
    ).rejects.toBe(aborted)
  })

  it('normalizes network failures through recoverable AppError', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(
      new TypeError('fetch failed'),
    )

    await expect(
      jellyfinFetchEmpty({ ...baseOptions, method: 'DELETE' }),
    ).rejects.toMatchObject({
      code: ErrorCodes.NETWORK_ERROR,
      recoverable: true,
    })
  })

  it('preserves caller abort as cancellation', async () => {
    const controller = new AbortController()
    controller.abort(new DOMException('Aborted', 'AbortError'))
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(
      new DOMException('Aborted', 'AbortError'),
    )

    await expect(
      jellyfinFetchEmpty({
        ...baseOptions,
        method: 'DELETE',
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('rejects invalid endpoints before attaching abort or timeout cleanup work', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const addListener = vi.spyOn(controller.signal, 'addEventListener')
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener')
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    await expect(
      jellyfinFetchEmpty({
        ...baseOptions,
        endpoint: '../Users',
        method: 'DELETE',
        signal: controller.signal,
        timeout: 100,
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.INVALID_INPUT })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(addListener).not.toHaveBeenCalled()
    expect(removeListener).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('maps helper-created timeout distinctly from caller abort', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal
          if (signal instanceof AbortSignal) {
            signal.addEventListener('abort', () => reject(signal.reason), {
              once: true,
            })
          }
        }),
    )

    const request = jellyfinFetchEmpty({
      ...baseOptions,
      method: 'DELETE',
      timeout: 100,
    })
    const assertion = expect(request).rejects.toMatchObject({
      code: ErrorCodes.TIMEOUT,
    })
    await vi.advanceTimersByTimeAsync(100)

    await assertion
  })

  it('parses JSON responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ Id: 'segment-id' }), { status: 200 }),
    )

    await expect(
      jellyfinFetchJson<{ Id: string }>({ ...baseOptions, method: 'POST' }),
    ).resolves.toEqual({ Id: 'segment-id' })
  })

  it('accepts empty and 204 responses for empty-response calls', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 204 }),
    )

    await expect(
      jellyfinFetchEmpty({ ...baseOptions, method: 'DELETE' }),
    ).resolves.toBeUndefined()
  })

  it('rejects empty bodies when JSON is expected', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('', { status: 200 }),
    )

    await expect(
      jellyfinFetchJson({ ...baseOptions, method: 'POST' }),
    ).rejects.toBeInstanceOf(AppError)
  })

  it('rejects 204 responses when JSON is expected', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 204 }),
    )

    await expect(
      jellyfinFetchJson({ ...baseOptions, method: 'POST' }),
    ).rejects.toBeInstanceOf(AppError)
  })

  it('rejects invalid JSON when JSON is expected', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('not-json', { status: 200 }),
    )

    await expect(
      jellyfinFetchJson({ ...baseOptions, method: 'POST' }),
    ).rejects.toBeInstanceOf(AppError)
  })
})
