export type ErrorCode = 'forbidden' | 'not_found' | 'invalid' | 'conflict' | 'unauthenticated' | 'server'
export const STATUS: Record<ErrorCode, number> = { invalid: 422, unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, server: 500 }

export class AppError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode, message: string) {
    super(message)
    this.name = 'AppError'
    this.code = code
  }
}

export function pgCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined
}
/** Postgres refused two bookings for the same flat and night. */
export const isOverlap = (error: unknown): boolean => pgCode(error) === '23P01'
/** Two transactions met at the same moment. Running it again is safe. */
export const isRetryable = (error: unknown): boolean => ['40P01', '40001'].includes(pgCode(error) ?? '')
