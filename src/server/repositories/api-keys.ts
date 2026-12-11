import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { and, asc, desc, eq, isNull, lt, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  apiIdempotencyKeys,
  apiKeys,
  apiRateWindows,
  members,
  organizations,
  users,
  type ApiKeyKind,
  type ApiScope,
} from "@/db/schema";
import { notFound } from "@/domain/result";
import type { WorkspaceContext } from "@/lib/tenant-guard";

const KEY_PREFIX: Record<ApiKeyKind, string> = { secret: "crm_sk_", publishable: "crm_pk_" };

const hashKey = (key: string): string => createHash("sha256").update(key).digest("hex");

export interface ApiKeyRow {
  id: string;
  name: string;
  kind: ApiKeyKind;
  /** "crm_sk_…a1B2": safe to display, useless for authenticating. */
  display: string;
  scopes: ApiScope[];
  allowedOrigins: string[];
  createdByName: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export async function listApiKeys(context: WorkspaceContext): Promise<ApiKeyRow[]> {
  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      kind: apiKeys.kind,
      displayPrefix: apiKeys.displayPrefix,
      displaySuffix: apiKeys.displaySuffix,
      scopes: apiKeys.scopes,
      allowedOrigins: apiKeys.allowedOrigins,
      createdByName: users.name,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
    })
    .from(apiKeys)
    .leftJoin(users, eq(users.id, apiKeys.createdByUserId))
    .where(eq(apiKeys.workspaceId, context.workspaceId))
    .orderBy(sql`${apiKeys.revokedAt} is not null`, desc(apiKeys.createdAt));
  return rows.map(({ displayPrefix, displaySuffix, ...row }) => ({ ...row, display: `${displayPrefix}…${displaySuffix}` }));
}

/** Returns the full key exactly once. Only its SHA-256 hash is written. */
export async function createApiKey(
  context: WorkspaceContext,
  input: { name: string; kind: ApiKeyKind; scopes: ApiScope[]; allowedOrigins: string[] },
): Promise<{ id: string; key: string }> {
  const key = `${KEY_PREFIX[input.kind]}${randomBytes(32).toString("base64url")}`;
  // A publishable key is safe to embed in a page precisely because this is all it can do.
  const scopes: ApiScope[] = input.kind === "publishable" ? ["leads:write"] : [...new Set(input.scopes)];
  const [row] = await db
    .insert(apiKeys)
    .values({
      workspaceId: context.workspaceId,
      name: input.name,
      kind: input.kind,
      displayPrefix: KEY_PREFIX[input.kind],
      displaySuffix: key.slice(-4),
      keyHash: hashKey(key),
      scopes,
      allowedOrigins: input.kind === "publishable" ? input.allowedOrigins : [],
      createdByUserId: context.userId,
    })
    .returning({ id: apiKeys.id });
  if (!row) throw new Error("api key insert returned no row");
  return { id: row.id, key };
}

export async function revokeApiKey(context: WorkspaceContext, id: string): Promise<void> {
  const revoked = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.workspaceId, context.workspaceId), eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
    .returning({ id: apiKeys.id });
  if (revoked.length === 0) throw notFound("API key");
}

/** Everything a request handler needs to know about the caller. There is no user: the key is the principal. */
export interface ApiPrincipal {
  keyId: string;
  keyName: string;
  kind: ApiKeyKind;
  scopes: readonly ApiScope[];
  allowedOrigins: readonly string[];
  workspaceId: string;
  workspaceName: string;
  currency: string;
  slaResponseHours: number;
}

/**
 * Looks the presented key up by hash. An unknown key and a revoked key are
 * indistinguishable to the caller, and the comparison is a unique-index lookup
 * on a hash, so response time says nothing about how close a guess was.
 */
export async function authenticateApiKey(presented: string): Promise<ApiPrincipal | null> {
  if (!presented.startsWith(KEY_PREFIX.secret) && !presented.startsWith(KEY_PREFIX.publishable)) return null;
  const [row] = await db
    .select({
      keyId: apiKeys.id,
      keyName: apiKeys.name,
      kind: apiKeys.kind,
      scopes: apiKeys.scopes,
      allowedOrigins: apiKeys.allowedOrigins,
      workspaceId: organizations.id,
      workspaceName: organizations.name,
      currency: organizations.defaultCurrency,
      slaResponseHours: organizations.slaResponseHours,
    })
    .from(apiKeys)
    .innerJoin(organizations, eq(organizations.id, apiKeys.workspaceId))
    .where(and(eq(apiKeys.keyHash, hashKey(presented)), isNull(apiKeys.revokedAt)))
    .limit(1);
  return row ?? null;
}

export interface RateDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the current window closes. */
  resetSeconds: number;
}

const WINDOW_MS = 60_000;

/**
 * Counts this request against a one-minute window and reports whether it fits.
 * The upsert is atomic, so concurrent requests cannot each read the same count.
 * The same statement stamps last_used_at, saving a round trip per request.
 */
export async function consumeRateLimit(keyId: string, bucket: string, limit: number, now = new Date()): Promise<RateDecision> {
  const windowStart = new Date(Math.floor(now.getTime() / WINDOW_MS) * WINDOW_MS);
  const [row] = await db
    .insert(apiRateWindows)
    .values({ apiKeyId: keyId, bucket, windowStart })
    .onConflictDoUpdate({
      target: [apiRateWindows.apiKeyId, apiRateWindows.bucket, apiRateWindows.windowStart],
      set: { requestCount: sql`${apiRateWindows.requestCount} + 1` },
    })
    .returning({ requestCount: apiRateWindows.requestCount });
  const used = row?.requestCount ?? 1;
  return {
    allowed: used <= limit,
    limit,
    remaining: Math.max(0, limit - used),
    resetSeconds: Math.max(1, Math.ceil((windowStart.getTime() + WINDOW_MS - now.getTime()) / 1000)),
  };
}

export async function touchApiKey(keyId: string): Promise<void> {
  // Minute resolution is plenty for "last used", and skipping the write when
  // the stamp is fresh keeps a busy key from rewriting its row on every call.
  await db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(apiKeys.id, keyId), sql`(${apiKeys.lastUsedAt} is null or ${apiKeys.lastUsedAt} < now() - interval '1 minute')`));
}

/**
 * Called by the daily job. Rate windows older than a day can never be consulted
 * again, and idempotency keys are promised for 24 hours; a week is kept so a
 * client retrying after a long outage is still protected.
 */
export async function purgeApiHousekeeping(now = new Date()): Promise<number> {
  const windows = await db
    .delete(apiRateWindows)
    .where(lt(apiRateWindows.windowStart, new Date(now.getTime() - 86_400_000)))
    .returning({ apiKeyId: apiRateWindows.apiKeyId });
  const keys = await db
    .delete(apiIdempotencyKeys)
    .where(lt(apiIdempotencyKeys.createdAt, new Date(now.getTime() - 7 * 86_400_000)))
    .returning({ apiKeyId: apiIdempotencyKeys.apiKeyId });
  return windows.length + keys.length;
}

/** Leads created by a key have no author, so their triage follow-up goes to the longest-standing owner. */
export async function findTriageOwner(workspaceId: string): Promise<string | null> {
  const [owner] = await db
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.organizationId, workspaceId), eq(members.role, "owner")))
    .orderBy(asc(members.createdAt))
    .limit(1);
  return owner?.userId ?? null;
}
