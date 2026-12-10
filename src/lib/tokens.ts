import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export interface ShareToken {
  /** Sent to the client once, inside the link. Never stored. */
  token: string;
  /** SHA-256 hex of the token: the only form the database holds. */
  hash: string;
  /** Last four characters, so staff can tell two links apart without seeing either. */
  hint: string;
}

export const hashShareToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/** 256 bits of entropy, base64url: unguessable, URL-safe, 43 characters. */
export function generateShareToken(): ShareToken {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashShareToken(token), hint: token.slice(-4) };
}

/**
 * Constant-time comparison for shared secrets. Both sides are hashed first so
 * the inputs to timingSafeEqual always have equal length, which also hides the
 * length of the expected value.
 */
export function secretsMatch(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
