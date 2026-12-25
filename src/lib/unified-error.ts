/**
 * Unified error handling for the entire application.
 *
 * Security: Error messages are sanitized to prevent credential leakage.
 * Tokens, API keys, and other sensitive data are never exposed in error messages.
 */

import { lookup } from './utils'

import type { ErrorInfo } from 'react'
import type { $ZodError } from 'zod/v4/core'

export const ErrorCodes = {
  API_UNAVAILABLE: 'API_UNAVAILABLE',
  NETWORK_ERROR: 'NETWORK_ERROR',
  TIMEOUT: 'TIMEOUT',
  CANCELLED: 'CANCELLED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  SERVER_ERROR: 'SERVER_ERROR',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_INPUT: 'INVALID_INPUT',
  CONFLICT: 'CONFLICT',
  PARTIAL_SAVE: 'PARTIAL_SAVE',
  UNKNOWN: 'UNKNOWN',
} as const

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes]

/**
 * Sensitive patterns that should never appear in error messages.
 * Security: Used to sanitize error messages before display.
 */
const SENSITIVE_PATTERNS = [
  // First, because the next pattern would redact only the word "Bearer".
  /bearer\s+[^\s]+/gi,
  /(?:token|api_?key|password|authorization)\s*[=:]\s*["']?[^"'\s]+["']?/gi,
]

/**
 * Sanitizes a message to remove any potentially sensitive information.
 * Security: Prevents credential leakage in error messages.
 */
function sanitizeErrorMessage(message: string): string {
  let sanitized = message
  for (const pattern of SENSITIVE_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[REDACTED]')
  }
  return sanitized
}

export const isAbortError = (cause: unknown): boolean =>
  (cause instanceof DOMException && cause.name === 'AbortError') ||
  (cause instanceof AppError && cause.code === ErrorCodes.CANCELLED)

export const isRecoverableError = (cause: unknown): boolean =>
  cause instanceof AppError && cause.recoverable

// HTTP status mapping
const STATUS_MAP = {
  401: {
    code: ErrorCodes.UNAUTHORIZED,
    message: 'Authentication required',
    recoverable: false,
  },
  403: {
    code: ErrorCodes.FORBIDDEN,
    message: 'Access denied',
    recoverable: false,
  },
  404: {
    code: ErrorCodes.NOT_FOUND,
    message: 'Resource not found',
    recoverable: false,
  },
  429: {
    code: ErrorCodes.SERVER_ERROR,
    message: 'Too many requests',
    recoverable: true,
  },
} satisfies Record<
  number,
  { code: ErrorCode; message: string; recoverable: boolean }
>

/** The message of a rejected request that the server did not explain. */
export const REQUEST_FAILED = 'Request failed'

export class AppError extends Error {
  readonly name = 'AppError'

  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly recoverable = false,
    public readonly status?: number,
    cause?: unknown,
  ) {
    super(message, { cause })
  }

  static from(cause: unknown, context?: string): AppError {
    if (cause instanceof AppError) return cause

    if (isAbortError(cause))
      return new AppError(
        'Request cancelled',
        ErrorCodes.CANCELLED,
        false,
        undefined,
        cause,
      )

    // Security: Sanitize error message to prevent credential leakage
    const msg = getErrorMessage(cause)
    return new AppError(
      context ? `${context}: ${msg}` : msg,
      ErrorCodes.UNKNOWN,
      false,
      undefined,
      cause,
    )
  }

  /** `reason` is the server's own explanation, shown when the status has no fixed message. */
  static fromStatus(
    status: number,
    cause?: unknown,
    reason?: string,
  ): AppError {
    const mapped = lookup(STATUS_MAP, status)
    if (mapped)
      return new AppError(
        mapped.message,
        mapped.code,
        mapped.recoverable,
        status,
        cause,
      )
    if (status >= 500)
      return new AppError(
        'Server error',
        ErrorCodes.SERVER_ERROR,
        true,
        status,
        cause,
      )
    if (status >= 400)
      return new AppError(
        reason === undefined ? REQUEST_FAILED : sanitizeErrorMessage(reason),
        ErrorCodes.VALIDATION_ERROR,
        false,
        status,
        cause,
      )
    return new AppError(
      'Unexpected response',
      ErrorCodes.UNKNOWN,
      false,
      status,
      cause,
    )
  }

  static validation = (msg: string) =>
    new AppError(msg, ErrorCodes.INVALID_INPUT, false)
  static unavailable = () =>
    new AppError('API not available', ErrorCodes.API_UNAVAILABLE, true)
}

const getErrorMessage = (cause: unknown): string => {
  const rawMessage =
    cause instanceof Error
      ? cause.message
      : typeof cause === 'string'
        ? cause
        : 'An unexpected error occurred'
  // Security: Sanitize error message to prevent credential leakage
  return sanitizeErrorMessage(rawMessage)
}

// ============================================================================
// Logging utilities
// ============================================================================

interface ErrorLogContext {
  component?: string
  action?: string
  severity?: 'low' | 'medium' | 'high' | 'critical'
}

interface LoggedError {
  message: string
  stack?: string
  componentStack?: string
  timestamp: string
  context: ErrorLogContext
}

/** Logs an error with context. Dev: full details. Prod: condensed.
 * Security: All messages are sanitized to prevent credential leakage.
 */
export function logError(
  error: Error,
  errorInfo?: ErrorInfo | null,
  context: ErrorLogContext = {},
): LoggedError {
  const sanitizedMessage = sanitizeErrorMessage(error.message)

  const loggedError: LoggedError = {
    message: sanitizedMessage,
    stack: error.stack,
    componentStack: errorInfo?.componentStack ?? undefined,
    timestamp: new Date().toISOString(),
    context: { severity: 'medium', ...context },
  }

  if (process.env.NODE_ENV === 'development') {
    console.group(`🚨 Error: ${sanitizedMessage}`)
    console.error('Error:', error)
    if (errorInfo?.componentStack)
      console.error('Component Stack:', errorInfo.componentStack)
    if (Object.keys(context).length > 0) console.info('Context:', context)
    console.groupEnd()
  } else {
    console.error(
      `[${loggedError.timestamp}] ${context.component ?? 'Unknown'}: ${sanitizedMessage}`,
    )
  }

  return loggedError
}

/** Logs validation warnings for API responses with context. */
export function logValidationWarning(context: string, error: $ZodError): void {
  console.warn(`[${context}] Validation warning:`, {
    issues: error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    })),
  })
}
