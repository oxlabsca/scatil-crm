export const DOMAIN_ERROR_CODES = [
  "UNAUTHORIZED",
  "FORBIDDEN_ROLE",
  "VALIDATION_ERROR",
  "INVALID_STATE_TRANSITION",
  "CONFLICT_STALE_VERSION",
  "NOT_FOUND",
  "INTERNAL_ERROR",
] as const;

export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];

export interface DomainError {
  code: DomainErrorCode;
  /** Safe to show to the user: never contains SQL, stack traces or identifiers of other tenants. */
  message: string;
  fieldErrors: Record<string, string[]>;
  /** Correlates a generic client message with the detailed server log line. */
  requestId: string | null;
}

export type Result<T, E = DomainError> = { ok: true; data: T } | { ok: false; error: E };

export const ok = <T>(data: T): Result<T, never> => ({ ok: true, data });

export function domainError(
  code: DomainErrorCode,
  message: string,
  fieldErrors: Record<string, string[]> = {},
): DomainError {
  return { code, message, fieldErrors, requestId: null };
}

export const err = (
  code: DomainErrorCode,
  message: string,
  fieldErrors: Record<string, string[]> = {},
): Result<never> => ({ ok: false, error: domainError(code, message, fieldErrors) });

/**
 * Thrown by repositories and state machines. The action wrapper converts it to
 * an `err` Result; inside `withTransaction` throwing is also what rolls the
 * transaction back, so a rejected guard can never leave a partial write.
 */
export class DomainException extends Error {
  readonly error: DomainError;

  constructor(code: DomainErrorCode, message: string, fieldErrors: Record<string, string[]> = {}) {
    super(message);
    this.name = "DomainException";
    this.error = domainError(code, message, fieldErrors);
  }
}

export const notFound = (what: string) => new DomainException("NOT_FOUND", `${what} was not found.`);

export const staleVersion = (what: string) =>
  new DomainException(
    "CONFLICT_STALE_VERSION",
    `${what} was changed by someone else. Reload to see the latest version, then try again.`,
  );
