import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { after } from "next/server";
import { z } from "zod";

import type { ApiScope } from "@/db/schema";
import { DomainException } from "@/domain/result";
import { authenticateApiKey, consumeRateLimit, touchApiKey, type ApiPrincipal, type RateDecision } from "@/server/repositories/api-keys";

import type { ApiErrorType } from "./schemas";

/** Requests per minute. A publishable key is also limited per caller, since anyone can read it from a page. */
export const RATE_LIMITS = {
  secret: 120,
  publishable: 60,
  publishablePerIp: 10,
} as const;

const MAX_BODY_BYTES = 64 * 1024;

/** A failure with a deliberate HTTP status. Anything else that is thrown becomes a 500 and is logged. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly type: ApiErrorType,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string[]>,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const notFoundError = (resource: string): ApiError =>
  new ApiError(404, "not_found_error", "resource_not_found", `No ${resource} with that id exists in this workspace.`);

export interface ApiResult {
  status?: number;
  body: unknown;
  headers?: Record<string, string>;
}

interface RouteContext<Params> {
  principal: ApiPrincipal;
  request: Request;
  url: URL;
  params: Params;
  requestId: string;
}

function fieldsOf(error: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    // An unknown key is reported at the object level; name the key instead.
    const keys = issue.code === "unrecognized_keys" ? issue.keys : [issue.path.join(".") || "body"];
    for (const key of keys) (fields[key] ??= []).push(issue.code === "unrecognized_keys" ? "Unknown field" : issue.message);
  }
  return fields;
}

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  if (error instanceof z.ZodError) {
    return new ApiError(400, "invalid_request_error", "validation_failed", "The request did not pass validation. See `fields`.", fieldsOf(error));
  }
  if (error instanceof DomainException) {
    const { code, message, fieldErrors } = error.error;
    const fields = fieldErrors && Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined;
    if (code === "VALIDATION_ERROR") return new ApiError(400, "invalid_request_error", "validation_failed", message, fields);
    if (code === "NOT_FOUND") return new ApiError(404, "not_found_error", "resource_not_found", message);
    if (code === "CONFLICT_STALE_VERSION") return new ApiError(409, "idempotency_error", "idempotency_key_reused", message);
    if (code === "INVALID_STATE_TRANSITION") return new ApiError(409, "invalid_request_error", "conflict", message);
  }
  return null;
}

function corsHeaders(origin: string | null, principal: ApiPrincipal | null): Record<string, string> {
  // Only a publishable key is ever answered with CORS headers, and only for an
  // origin on its list. A secret key used from a page is blocked by the browser.
  if (origin === null || principal?.kind !== "publishable" || !principal.allowedOrigins.includes(origin)) {
    return { Vary: "Origin" };
  }
  return {
    Vary: "Origin",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Expose-Headers": "X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After, Idempotent-Replayed",
  };
}

const rateHeaders = (rate: RateDecision | null): Record<string, string> =>
  rate === null
    ? {}
    : {
        "RateLimit-Limit": String(rate.limit),
        "RateLimit-Remaining": String(rate.remaining),
        "RateLimit-Reset": String(rate.resetSeconds),
      };

function respond(status: number, body: unknown, headers: Record<string, string>): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded && forwarded !== "" ? forwarded : (request.headers.get("x-real-ip") ?? "unknown");
}

async function authenticate(request: Request): Promise<ApiPrincipal> {
  const header = request.headers.get("authorization");
  const match = header === null ? null : /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match?.[1]) {
    throw new ApiError(
      401,
      "authentication_error",
      "missing_api_key",
      "Send your API key in the Authorization header: `Authorization: Bearer crm_sk_...`.",
      undefined,
      { "WWW-Authenticate": 'Bearer realm="api"' },
    );
  }
  const principal = await authenticateApiKey(match[1]);
  if (!principal) {
    throw new ApiError(401, "authentication_error", "invalid_api_key", "This API key does not exist or has been revoked.", undefined, {
      "WWW-Authenticate": 'Bearer realm="api", error="invalid_token"',
    });
  }
  return principal;
}

/**
 * Wraps a resource handler with everything every endpoint shares:
 * authentication, origin and scope checks, rate limiting, CORS, a request id,
 * and one error format. Handlers only parse their input and return data.
 */
export function apiRoute<Params = Record<string, never>>(options: {
  /** The scope the key must hold. `null` accepts any valid key. */
  scope: ApiScope | null;
  handler: (context: RouteContext<Params>) => Promise<ApiResult>;
}) {
  return async (request: Request, route: { params: Promise<Params> }): Promise<Response> => {
    const requestId = `req_${randomBytes(12).toString("base64url")}`;
    const origin = request.headers.get("origin");
    let principal: ApiPrincipal | null = null;
    let rate: RateDecision | null = null;

    try {
      principal = await authenticate(request);
      const caller = principal;

      if (caller.kind === "publishable" && origin !== null && !caller.allowedOrigins.includes(origin)) {
        throw new ApiError(403, "permission_error", "origin_not_allowed", `This publishable key is not allowed to be used from ${origin}.`);
      }
      if (options.scope !== null && !caller.scopes.includes(options.scope)) {
        throw new ApiError(403, "permission_error", "insufficient_scope", `This API key does not have the \`${options.scope}\` scope.`);
      }

      rate = await consumeRateLimit(caller.keyId, "key", RATE_LIMITS[caller.kind]);
      if (rate.allowed && caller.kind === "publishable") {
        const ipHash = createHash("sha256").update(clientIp(request)).digest("hex").slice(0, 24);
        const perIp = await consumeRateLimit(caller.keyId, `ip:${ipHash}`, RATE_LIMITS.publishablePerIp);
        if (!perIp.allowed || perIp.remaining < rate.remaining) rate = perIp;
      }
      if (!rate.allowed) {
        throw new ApiError(429, "rate_limit_error", "rate_limited", `Too many requests. Retry in ${rate.resetSeconds} seconds.`, undefined, {
          "Retry-After": String(rate.resetSeconds),
        });
      }

      after(() => touchApiKey(caller.keyId));

      const result = await options.handler({
        principal: caller,
        request,
        url: new URL(request.url),
        params: await route.params,
        requestId,
      });
      return respond(result.status ?? 200, result.body, {
        "X-Request-Id": requestId,
        ...rateHeaders(rate),
        ...corsHeaders(origin, caller),
        ...result.headers,
      });
    } catch (error) {
      const known = toApiError(error);
      if (!known) {
        console.error(
          JSON.stringify({
            level: "error",
            event: "api.unhandled",
            requestId,
            path: new URL(request.url).pathname,
            message: error instanceof Error ? error.message : String(error),
          }),
        );
      }
      const failure = known ?? new ApiError(500, "api_error", "internal_error", "Something went wrong on our side. The request can be retried.");
      return respond(
        failure.status,
        {
          error: {
            type: failure.type,
            code: failure.code,
            message: failure.message,
            ...(failure.fields ? { fields: failure.fields } : {}),
            request_id: requestId,
          },
        },
        { "X-Request-Id": requestId, ...rateHeaders(rate), ...corsHeaders(origin, principal), ...failure.headers },
      );
    }
  };
}

/**
 * Answers a CORS preflight. A preflight carries no credentials, so it cannot
 * be tied to a key; the real request that follows is where the origin is
 * checked against the key's list.
 */
export function apiPreflight(request: Request): Response {
  const origin = request.headers.get("origin");
  return new Response(null, {
    status: 204,
    headers: {
      Vary: "Origin, Access-Control-Request-Headers",
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key",
      "Access-Control-Max-Age": "600",
    },
  });
}

/** Reads and validates a JSON request body. */
export async function readJson<Schema extends z.ZodType>(request: Request, schema: Schema): Promise<z.output<Schema>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(contentType)) {
    throw new ApiError(415, "invalid_request_error", "unsupported_media_type", "Send the body as JSON with `Content-Type: application/json`.");
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    throw new ApiError(413, "invalid_request_error", "payload_too_large", "The request body is larger than 64 KB.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_request_error", "invalid_json", "The request body is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ApiError(400, "invalid_request_error", "invalid_json", "The request body must be a JSON object.");
  }
  return schema.parse(parsed);
}

/** Validates the query string. Parameters the endpoint does not define are ignored. */
export function readQuery<Schema extends z.ZodType>(url: URL, schema: Schema): z.output<Schema> {
  return schema.parse(Object.fromEntries(url.searchParams));
}

export function readId(value: string, resource: string): string {
  if (!z.uuid().safeParse(value).success) throw notFoundError(resource);
  return value;
}

export function readIdempotencyKey(request: Request): string | null {
  const key = request.headers.get("idempotency-key")?.trim() ?? "";
  if (key === "") return null;
  if (key.length > 255 || !/^[\x21-\x7e]+$/.test(key)) {
    throw new ApiError(400, "invalid_request_error", "invalid_idempotency_key", "Idempotency-Key must be 1 to 255 printable ASCII characters without spaces.");
  }
  return key;
}

export const list = <Row>(page: { rows: Row[]; nextCursor: string | null }): ApiResult => ({
  body: { object: "list", data: page.rows, has_more: page.nextCursor !== null, next_cursor: page.nextCursor },
});
