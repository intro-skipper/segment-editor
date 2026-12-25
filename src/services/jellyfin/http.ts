import { AppError, ErrorCodes, isAbortError } from '@/lib/unified-error'
import { getClientIdentity } from './core'
import { isValidEndpoint } from './security'
import type { JellyfinServer } from './types'

export interface JellyfinFetchOptions extends JellyfinServer {
  headers?: Record<string, string>
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  endpoint: string
  query?: URLSearchParams
  body?: unknown
  signal?: AbortSignal
  timeout?: number
  onResponse?: (response: Response) => void
}

interface RequestOptions extends JellyfinFetchOptions {
  expectJson: boolean
}

/** Jellyfin refuses a login, and names a session wrongly, without the client and device. */
function authorizationHeader(accessToken: string): string {
  const { clientInfo, deviceInfo } = getClientIdentity()
  const fields = {
    Client: clientInfo.name,
    Device: deviceInfo.name,
    DeviceId: deviceInfo.id,
    Version: clientInfo.version,
    Token: accessToken,
  }
  return `MediaBrowser ${Object.entries(fields)
    .map(([key, value]) => `${key}="${encodeURIComponent(value)}"`)
    .join(', ')}`
}

const trimSlashes = (value: string): string => value.replace(/^\/+|\/+$/g, '')

function buildUrl(baseUrl: string, endpoint: string, query?: URLSearchParams) {
  const base = baseUrl.replace(/\/+$/, '')
  const path = trimSlashes(endpoint)
  const qs = query?.toString()
  return `${base}/${path}${qs ? `?${qs}` : ''}`
}

/** An abort signal for one request, plus its teardown and timeout verdict. */
interface RequestSignal {
  signal?: AbortSignal
  cleanup: () => void
  didTimeout: () => boolean
}

function createRequestSignal(
  callerSignal: AbortSignal | undefined,
  timeout: number | undefined,
): RequestSignal {
  if (!callerSignal && timeout == null) {
    return { cleanup: () => {}, didTimeout: () => false }
  }

  const controller = new AbortController()
  let timedOut = false
  let timeoutId: ReturnType<typeof setTimeout> | undefined

  const abortFromCaller = () => {
    controller.abort(
      callerSignal?.reason ?? new DOMException('Aborted', 'AbortError'),
    )
  }

  if (callerSignal?.aborted) abortFromCaller()
  else callerSignal?.addEventListener('abort', abortFromCaller, { once: true })

  if (timeout != null) {
    timeoutId = setTimeout(() => {
      timedOut = true
      controller.abort(new DOMException('Timeout', 'TimeoutError'))
    }, timeout)
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timeoutId) clearTimeout(timeoutId)
      callerSignal?.removeEventListener('abort', abortFromCaller)
    },
    didTimeout: () => timedOut,
  }
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text()
  if (!text) {
    throw new AppError('Expected JSON response', ErrorCodes.UNKNOWN, false)
  }

  try {
    // SAFETY: the response body is unvalidated here by design — `T` is the
    // shape the calling service declares, and each caller validates it with
    // its own schema before the value reaches the rest of the app.
    return JSON.parse(text) as T
  } catch (error) {
    throw new AppError(
      'Failed to parse JSON response',
      ErrorCodes.UNKNOWN,
      false,
      undefined,
      error,
    )
  }
}

/** Intro Skipper explains a 400 with a JSON string as the body. */
async function rejectionReason(
  response: Response,
): Promise<string | undefined> {
  if (response.status !== 400) return undefined
  const text = await response.text()
  try {
    const body: unknown = JSON.parse(text)
    return typeof body === 'string' && body.trim() !== '' ? body : undefined
  } catch {
    return undefined
  }
}

async function jellyfinRequest<T>(options: RequestOptions): Promise<T> {
  const { accessToken, body, expectJson, method, signal, timeout } = options

  if (!isValidEndpoint(options.endpoint)) {
    throw new AppError('Invalid endpoint', ErrorCodes.INVALID_INPUT, false)
  }

  const requestSignal = createRequestSignal(signal, timeout)

  try {
    const headers: Record<string, string> = {
      ...options.headers,
      Authorization: authorizationHeader(accessToken),
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    const response = await fetch(
      buildUrl(options.baseUrl, options.endpoint, options.query),
      {
        body: body === undefined ? undefined : JSON.stringify(body),
        headers,
        method,
        signal: requestSignal.signal,
      },
    )

    options.onResponse?.(response)
    if (!response.ok) {
      const reason = await rejectionReason(response)
      throw AppError.fromStatus(response.status, undefined, reason)
    }
    if (!expectJson) {
      // SAFETY: callers that pass `expectJson: false` declare `T` as void or
      // undefined, because these Jellyfin endpoints answer with an empty body.
      return undefined as T
    }

    return await readJson<T>(response)
  } catch (error) {
    if (requestSignal.didTimeout()) {
      throw new AppError(
        'Request timed out',
        ErrorCodes.TIMEOUT,
        true,
        undefined,
        error,
      )
    }
    if (isAbortError(error)) throw error
    if (error instanceof AppError) throw error
    if (error instanceof TypeError) {
      throw new AppError(
        'Network connection failed',
        ErrorCodes.NETWORK_ERROR,
        true,
        undefined,
        error,
      )
    }
    throw AppError.from(error)
  } finally {
    requestSignal.cleanup()
  }
}

export function jellyfinFetchJson<T>(
  options: JellyfinFetchOptions,
): Promise<T> {
  return jellyfinRequest<T>({ ...options, expectJson: true })
}

export function jellyfinFetchEmpty(
  options: JellyfinFetchOptions,
): Promise<void> {
  return jellyfinRequest<void>({ ...options, expectJson: false })
}
