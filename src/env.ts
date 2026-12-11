import "server-only";

import { z } from "zod";

// Vercel and most dotenv tooling materialise an unset variable as "". Treating
// "" as absent makes `.optional()` and `.default()` behave the way operators
// expect instead of failing a min-length check with a confusing message.
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalString = z.preprocess(emptyToUndefined, z.string().trim().min(1).optional());

const postgresUrl = z
  .string()
  .trim()
  .regex(/^postgres(?:ql)?:\/\/\S+$/, "must be a postgres:// or postgresql:// connection string");

const emailSender = z
  .string()
  .trim()
  .regex(
    /^(?:[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+|[^<>]+ <[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>)$/,
    'must be "address@domain.tld" or "Display Name <address@domain.tld>"',
  );

const serverSchema = z.object({
  NODE_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(["development", "test", "production"]).default("development"),
  ),
  DATABASE_URL: postgresUrl,
  DATABASE_URL_UNPOOLED: z.preprocess(emptyToUndefined, postgresUrl.optional()),
  BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
  BETTER_AUTH_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  RESEND_API_KEY: z.string().trim().min(1),
  EMAIL_FROM: emailSender,
  CRON_SECRET: z.string().min(32, "must be at least 32 characters"),
  DISABLE_SIGNUP: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).default("false")),
  VERCEL_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(["production", "preview", "development"]).optional(),
  ),
  VERCEL_URL: optionalString,
});

type ParsedServerEnv = z.infer<typeof serverSchema>;

function resolveAuthUrl(parsed: ParsedServerEnv): string {
  if (parsed.BETTER_AUTH_URL !== undefined) {
    return parsed.BETTER_AUTH_URL.replace(/\/+$/, "");
  }
  // Every Preview Deployment has its own hostname, so a single configured
  // BETTER_AUTH_URL cannot be correct for all of them. VERCEL_URL is the
  // hostname of the deployment that is serving this request.
  if (parsed.VERCEL_ENV === "preview" && parsed.VERCEL_URL !== undefined) {
    return `https://${parsed.VERCEL_URL}`;
  }
  if (parsed.NODE_ENV !== "production") {
    return "http://localhost:3000";
  }
  // Production must never guess its origin: a wrong value silently breaks
  // cookie scope and the trusted-origin check on every auth request.
  throw new Error(
    "Invalid environment: BETTER_AUTH_URL is required in production (the VERCEL_URL fallback applies to Preview Deployments only).",
  );
}

function loadServerEnv() {
  const result = serverSchema.safeParse(process.env);
  if (!result.success) {
    // Issues carry variable names and rule descriptions only; values are
    // never echoed, so this is safe to surface in build and runtime logs.
    const details = result.error.issues
      .map((issue) => `  ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${details}`);
  }

  const parsed = result.data;
  return Object.freeze({
    NODE_ENV: parsed.NODE_ENV,
    DATABASE_URL: parsed.DATABASE_URL,
    DATABASE_URL_UNPOOLED: parsed.DATABASE_URL_UNPOOLED ?? null,
    BETTER_AUTH_SECRET: parsed.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: resolveAuthUrl(parsed),
    RESEND_API_KEY: parsed.RESEND_API_KEY,
    EMAIL_FROM: parsed.EMAIL_FROM,
    CRON_SECRET: parsed.CRON_SECRET,
    DISABLE_SIGNUP: parsed.DISABLE_SIGNUP === "true",
    VERCEL_ENV: parsed.VERCEL_ENV ?? null,
  });
}

export type ServerEnv = ReturnType<typeof loadServerEnv>;

/** Secrets and server configuration. Never pass this object, or a spread of it, to a Client Component. */
export const env: ServerEnv = loadServerEnv();

/**
 * The only values derived from the environment that may cross the server/client
 * boundary (as props or serialised into HTML). Adding a field here is a
 * deliberate act of publication, which is why it is a separate object and not
 * a filter over `env`.
 */
export const publicEnv = Object.freeze({
  appUrl: env.BETTER_AUTH_URL,
  deployment: env.VERCEL_ENV ?? (env.NODE_ENV === "production" ? "production" : "development"),
} as const);

export type PublicEnv = typeof publicEnv;
