import "server-only";

export interface PostgresErrorShape {
  code: string;
  constraint: string | null;
}

export function findPostgresError(error: unknown): PostgresErrorShape | null {
  // drizzle wraps driver errors and keeps the original on `cause`.
  let current: unknown = error;
  for (let depth = 0; depth < 4 && typeof current === "object" && current !== null; depth += 1) {
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return {
        code: candidate.code,
        constraint: typeof candidate.constraint === "string" ? candidate.constraint : null,
      };
    }
    current = candidate.cause;
  }
  return null;
}
