import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import { followUps, organizations, users, type FollowUpType } from "@/db/schema";
import { FOLLOW_UP_TYPE_LABELS } from "@/domain/labels";
import { env } from "@/env";
import { toIsoDate } from "@/lib/dates";
import { sendEmail } from "@/lib/email";
import { recordActivity, systemActor } from "@/server/repositories/activities";
import { purgeApiHousekeeping } from "@/server/repositories/api-keys";
import { materializeExpiredEstimates } from "@/server/repositories/estimates";

const CLAIM_BATCH_SIZE = 200;
/** Days a sent proposal may sit without a client decision before it is chased. */
const PROPOSAL_CHASE_AFTER_DAYS = 5;

export interface DigestSummary {
  digestDate: string;
  expiredEstimates: number;
  apiRowsPurged: number;
  proposalChasesCreated: number;
  followUpsClaimed: number;
  emailsSent: number;
  emailsFailed: number;
}

interface ClaimedItem {
  id: string;
  workspaceId: string;
  assignedToUserId: string;
  title: string;
  type: FollowUpType;
  dueAt: Date;
  snoozedUntil: Date | null;
  companyId: string | null;
  dealId: string | null;
}

/**
 * Turns proposals that have gone unanswered into inbox work. One statement,
 * and safe to repeat: a proposal is skipped while it has a pending follow-up
 * or had one created within the chase window.
 */
async function createProposalChases(): Promise<number> {
  const window = sql.raw(`interval '${PROPOSAL_CHASE_AFTER_DAYS} days'`);
  const result = await db.execute(sql`
    insert into follow_ups
      (workspace_id, assigned_to_user_id, deal_id, company_id, estimate_id, type, priority, title, context_brief, due_at)
    select
      e.workspace_id,
      coalesce(d.owner_user_id, e.created_by_user_id),
      e.deal_id,
      e.company_id,
      e.id,
      'stale_deal_check',
      1,
      'No decision yet on ' || e.estimate_number || ' v' || e.version_number,
      case when e.view_count = 0
        then 'Sent ' || to_char(e.sent_at, 'DD Mon') || ' and not opened. Confirm it arrived.'
        else 'Sent ' || to_char(e.sent_at, 'DD Mon') || ', opened ' || e.view_count || ' times. Ask what is holding the decision.'
      end,
      now()
    from estimates e
    join deals d on d.id = e.deal_id
    where e.is_latest_version
      and e.status in ('sent', 'client_viewed')
      and e.sent_at < now() - ${window}
      and e.valid_until >= current_date
      and not exists (
        select 1 from follow_ups f
        where f.estimate_id = e.id
          and (f.status = 'pending' or f.created_at > now() - ${window})
      )
    order by e.sent_at
    limit ${CLAIM_BATCH_SIZE}
    returning id
  `);
  return result.rows.length;
}

/**
 * Atomically claims up to 200 overdue follow-ups that have not been included
 * in today's digest.
 *
 * `last_digest_sent_on` is the lock. The inner SELECT takes row locks with
 * SKIP LOCKED and the outer UPDATE stamps today's date in the same statement,
 * so two overlapping invocations claim disjoint rows, and a second invocation
 * later the same UTC day finds nothing left to claim. Nobody is emailed twice.
 */
async function claimOverdueFollowUps(digestDate: string): Promise<ClaimedItem[]> {
  const due = db
    .select({ id: followUps.id })
    .from(followUps)
    .where(
      and(
        eq(followUps.status, "pending"),
        sql`coalesce(${followUps.snoozedUntil}, ${followUps.dueAt}) < now()`,
        sql`${followUps.lastDigestSentOn} is distinct from ${digestDate}`,
      ),
    )
    .orderBy(asc(followUps.dueAt))
    .limit(CLAIM_BATCH_SIZE)
    .for("update", { skipLocked: true });

  return db
    .update(followUps)
    .set({ lastDigestSentOn: digestDate })
    .where(inArray(followUps.id, due))
    .returning({
      id: followUps.id,
      workspaceId: followUps.workspaceId,
      assignedToUserId: followUps.assignedToUserId,
      title: followUps.title,
      type: followUps.type,
      dueAt: followUps.dueAt,
      snoozedUntil: followUps.snoozedUntil,
      companyId: followUps.companyId,
      dealId: followUps.dealId,
    });
}

function overdueLabel(item: ClaimedItem, now: Date): string {
  const due = item.snoozedUntil ?? item.dueAt;
  const hours = Math.max(1, Math.floor((now.getTime() - due.getTime()) / 3_600_000));
  return hours >= 48 ? `${Math.floor(hours / 24)} days overdue` : `${hours}h overdue`;
}

export async function runDailyDigest(now: Date, deadline: number): Promise<DigestSummary> {
  const digestDate = toIsoDate(now);
  const summary: DigestSummary = {
    digestDate,
    expiredEstimates: await materializeExpiredEstimates(),
    apiRowsPurged: await purgeApiHousekeeping(),
    proposalChasesCreated: await createProposalChases(),
    followUpsClaimed: 0,
    emailsSent: 0,
    emailsFailed: 0,
  };

  // Claim in batches until the backlog is drained or the time budget is spent.
  // Whatever is left unclaimed is picked up by the next invocation.
  const claimed: ClaimedItem[] = [];
  while (Date.now() < deadline) {
    const batch = await claimOverdueFollowUps(digestDate);
    claimed.push(...batch);
    if (batch.length < CLAIM_BATCH_SIZE) break;
  }
  summary.followUpsClaimed = claimed.length;
  if (claimed.length === 0) return summary;

  const groups = new Map<string, ClaimedItem[]>();
  for (const item of claimed) {
    const key = `${item.workspaceId}\u0000${item.assignedToUserId}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }

  const [recipients, workspaces] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(inArray(users.id, [...new Set(claimed.map((item) => item.assignedToUserId))])),
    db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(inArray(organizations.id, [...new Set(claimed.map((item) => item.workspaceId))])),
  ]);
  const recipientById = new Map(recipients.map((recipient) => [recipient.id, recipient]));
  const workspaceById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));

  for (const items of groups.values()) {
    const first = items[0];
    if (!first) continue;
    const recipient = recipientById.get(first.assignedToUserId);
    const workspace = workspaceById.get(first.workspaceId);
    const ids = items.map((item) => item.id);

    const outcome =
      recipient && workspace && Date.now() < deadline
        ? await sendEmail({
            to: recipient.email,
            subject: `${workspace.name}: ${items.length} follow-up${items.length === 1 ? "" : "s"} overdue`,
            paragraphs: [
              `${recipient.name.split(/\s+/)[0] ?? "Hello"}, these follow-ups in ${workspace.name} are past due:`,
              items
                .slice(0, 15)
                .map((item) => `• ${item.title} (${FOLLOW_UP_TYPE_LABELS[item.type]}, ${overdueLabel(item, now)})`)
                .join("\n"),
              ...(items.length > 15 ? [`and ${items.length - 15} more.`] : []),
            ],
            action: { label: "Open inbox", url: `${env.BETTER_AUTH_URL}/inbox` },
            // Provider-side de-duplication for the same person, workspace and
            // day: a retry after a timeout cannot produce a second email.
            idempotencyKey: `digest/${digestDate}/${first.workspaceId}/${first.assignedToUserId}`,
          })
        : ({ delivered: false, reason: "Recipient missing or time budget exhausted" } as const);

    if (outcome.delivered) {
      summary.emailsSent += 1;
      await recordActivity(db, systemActor(first.workspaceId), {
        entityType: "follow_up",
        entityId: first.id,
        companyId: first.companyId,
        dealId: first.dealId,
        metadata: {
          kind: "follow_up.digest_sent",
          recipientUserId: first.assignedToUserId,
          itemCount: items.length,
          digestDate,
          emailId: outcome.id,
        },
      });
    } else {
      summary.emailsFailed += 1;
      // Release the claim so a later run today can try this person again.
      await db
        .update(followUps)
        .set({ lastDigestSentOn: null })
        .where(and(inArray(followUps.id, ids), eq(followUps.lastDigestSentOn, digestDate)));
    }
  }
  return summary;
}
