import "server-only";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { type Capability } from "@/domain/permissions";
import { DomainException, type DomainError, ok, type Result } from "@/domain/result";
import { err } from "@/domain/result";
import { authorizeWorkspace, getSessionUser, type SessionUser, type WorkspaceContext } from "@/lib/tenant-guard";

// Constraint names are part of the schema's contract, so they are a stable key
// for turning a database rejection into a sentence a person can act on.
const CONSTRAINT_MESSAGES: Record<string, { message: string; field?: string }> = {
  companies_ws_domain_active_uq: { message: "A company with this domain already exists.", field: "domain" },
  companies_domain_normalized_ck: { message: "Enter a bare domain such as acme.com.", field: "domain" },
  contacts_ws_email_active_uq: { message: "A contact with this email already exists.", field: "email" },
  contacts_ws_company_primary_uq: { message: "This company already has a primary contact." },
  contacts_email_format_ck: { message: "Enter a valid email address.", field: "email" },
  leads_contact_email_format_ck: { message: "Enter a valid email address.", field: "contactEmail" },
  leads_converted_deal_uq: { message: "This lead has already been converted." },
  leads_conversion_integrity_ck: { message: "This lead has already been converted." },
  estimates_ws_number_latest_uq: { message: "A newer version of this estimate already exists. Reload to see it." },
  estimates_ws_number_accepted_uq: { message: "This proposal has already been accepted." },
  estimates_ws_idempotency_key_uq: { message: "This request was already processed. Reload to see the result." },
  users_email_lower_uq: { message: "An account with this email already exists.", field: "email" },
  organizations_slug_uq: { message: "That workspace URL is taken.", field: "name" },
  members_organization_user_uq: { message: "That person is already a member of this workspace." },
};

interface PostgresErrorShape {
  code: string;
  constraint: string | null;
}

function findPostgresError(error: unknown): PostgresErrorShape | null {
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

function toDomainError(error: unknown, requestId: string, action: string): DomainError {
  if (error instanceof DomainException) return { ...error.error, requestId };

  if (error instanceof z.ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const key = issue.path.join(".") || "form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { code: "VALIDATION_ERROR", message: "Check the highlighted fields.", fieldErrors, requestId };
  }

  const pg = findPostgresError(error);
  if (pg) {
    const known = pg.constraint ? CONSTRAINT_MESSAGES[pg.constraint] : undefined;
    // 23505 unique, 23514 check, 23503 foreign key, P0001 raised by a guard trigger.
    if (known) {
      return {
        code: "VALIDATION_ERROR",
        message: known.message,
        fieldErrors: known.field ? { [known.field]: [known.message] } : {},
        requestId,
      };
    }
    if (pg.code === "23514" || pg.code === "23503" || pg.code === "23505" || pg.code === "23001") {
      console.error(JSON.stringify({ level: "warn", requestId, action, pgCode: pg.code, constraint: pg.constraint }));
      return {
        code: "VALIDATION_ERROR",
        message: "That change conflicts with a data rule and was not saved.",
        fieldErrors: {},
        requestId,
      };
    }
  }

  // Anything else is a bug or an outage. The client gets a reference id; the
  // detail stays in the server log.
  console.error(
    JSON.stringify({
      level: "error",
      requestId,
      action,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    }),
  );
  return {
    code: "INTERNAL_ERROR",
    message: "Something went wrong on our side. Nothing was saved.",
    fieldErrors: {},
    requestId,
  };
}

async function run<T>(action: string, body: () => Promise<Result<T>>): Promise<Result<T>> {
  const requestId = crypto.randomUUID();
  try {
    return await body();
  } catch (error) {
    // redirect() and notFound() signal by throwing; they must reach Next.js.
    unstable_rethrow(error);
    return { ok: false, error: toDomainError(error, requestId, action) };
  }
}

/**
 * Builds a Server Action that always runs, in order: session and workspace
 * resolution, the role check for `capability`, Zod validation, then the
 * handler. Every action in the app is created here, so there is no code path
 * that mutates tenant data without all four.
 */
export function workspaceAction<Schema extends z.ZodType, T>(options: {
  name: string;
  capability: Capability;
  input: Schema;
  handler: (context: WorkspaceContext, input: z.output<Schema>) => Promise<T>;
}): (raw: z.input<Schema>) => Promise<Result<T>> {
  return async (raw) =>
    run(options.name, async () => {
      const access = await authorizeWorkspace(options.capability);
      if (!access.ok) return access;
      const input = options.input.parse(raw);
      const data = await options.handler(access.data, input);
      // Every screen is rendered per request, so this only has to discard the
      // client router cache for the authenticated tree.
      revalidatePath("/", "layout");
      return ok(data);
    });
}

/** For signed-in users who may not have a workspace yet (onboarding, switching). */
export function userAction<Schema extends z.ZodType, T>(options: {
  name: string;
  input: Schema;
  handler: (user: SessionUser, input: z.output<Schema>) => Promise<T>;
}): (raw: z.input<Schema>) => Promise<Result<T>> {
  return async (raw) =>
    run(options.name, async () => {
      const user = await getSessionUser();
      if (!user) return err("UNAUTHORIZED", "Sign in to continue.");
      const input = options.input.parse(raw);
      const data = await options.handler(user, input);
      revalidatePath("/", "layout");
      return ok(data);
    });
}

/** For the public client portal: validated and error-mapped, but with no session. */
export function publicAction<Schema extends z.ZodType, T>(options: {
  name: string;
  input: Schema;
  handler: (input: z.output<Schema>) => Promise<T>;
}): (raw: z.input<Schema>) => Promise<Result<T>> {
  return async (raw) =>
    run(options.name, async () => {
      const input = options.input.parse(raw);
      return ok(await options.handler(input));
    });
}
