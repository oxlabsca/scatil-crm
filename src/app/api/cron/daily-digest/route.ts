import { env } from "@/env";
import { secretsMatch } from "@/lib/tokens";
import { runDailyDigest } from "@/server/jobs/daily-digest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The Hobby plan allows a function 300 seconds. The job stops claiming work
// at 240 so it always finishes its writes and returns a summary.
export const maxDuration = 300;

/**
 * Vercel Cron calls this once per UTC day (see vercel.json) with
 * `Authorization: Bearer $CRON_SECRET`. On Hobby the call can arrive any time
 * within the scheduled hour, which is why no screen depends on it having run:
 * overdue, SLA and expiry states are all computed from timestamps on read.
 */
export async function GET(request: Request): Promise<Response> {
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  // Constant-time comparison: response timing must not reveal how much of a
  // guessed secret was correct.
  if (!secretsMatch(provided, env.CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  try {
    const summary = await runDailyDigest(new Date(startedAt), startedAt + 240_000);
    console.log(JSON.stringify({ level: "info", event: "cron.daily_digest", durationMs: Date.now() - startedAt, ...summary }));
    return Response.json({ ok: true, ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({
        level: "error",
        event: "cron.daily_digest_failed",
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      }),
    );
    // Details stay in the log; the response says only that it failed.
    return Response.json({ ok: false, error: "Digest run failed" }, { status: 500 });
  }
}
