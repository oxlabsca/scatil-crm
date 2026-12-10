import "server-only";

import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import { db, withTransaction, type DbExecutor } from "@/db";
import {
  companies,
  deals,
  estimates,
  followUps,
  leads,
  users,
  type EstimateStatus,
  type FollowUpType,
} from "@/db/schema";
import { DomainException, notFound, staleVersion } from "@/domain/result";
import type { SnoozePreset } from "@/domain/schemas";
import { addDays, atWorkdayStart, nextMonday, startOfUtcDay } from "@/lib/dates";
import type { WorkspaceContext } from "@/lib/tenant-guard";

import { recordActivity, userActor, type Actor } from "./activities";

export interface FollowUpTargets {
  leadId?: string | null;
  dealId?: string | null;
  companyId?: string | null;
  estimateId?: string | null;
}

export interface ScheduleFollowUpValues extends FollowUpTargets {
  assignedToUserId: string;
  type: FollowUpType;
  title: string;
  dueAt: Date;
  priority?: number;
  contextBrief?: string | null;
}

/**
 * Inserts a follow-up and its timeline event. Fills in the company and deal
 * rollups from the most specific target, so a follow-up created on an estimate
 * also appears on that estimate's deal and company timelines.
 */
export async function scheduleFollowUp(
  executor: DbExecutor,
  actor: Actor,
  values: ScheduleFollowUpValues,
): Promise<string> {
  let dealId = values.dealId ?? null;
  let companyId = values.companyId ?? null;
  const estimateId = values.estimateId ?? null;
  const leadId = values.leadId ?? null;

  if (estimateId !== null && (dealId === null || companyId === null)) {
    const [estimate] = await executor
      .select({ dealId: estimates.dealId, companyId: estimates.companyId })
      .from(estimates)
      .where(and(eq(estimates.workspaceId, actor.workspaceId), eq(estimates.id, estimateId)));
    if (!estimate) throw notFound("Estimate");
    dealId = estimate.dealId;
    companyId = estimate.companyId;
  }
  if (dealId !== null && companyId === null) {
    const [deal] = await executor
      .select({ companyId: deals.companyId })
      .from(deals)
      .where(and(eq(deals.workspaceId, actor.workspaceId), eq(deals.id, dealId)));
    if (!deal) throw notFound("Deal");
    companyId = deal.companyId;
  }

  const [created] = await executor
    .insert(followUps)
    .values({
      workspaceId: actor.workspaceId,
      assignedToUserId: values.assignedToUserId,
      createdByUserId: actor.actorUserId,
      leadId,
      dealId,
      companyId,
      estimateId,
      type: values.type,
      priority: values.priority ?? 2,
      title: values.title,
      contextBrief: values.contextBrief ?? null,
      dueAt: values.dueAt,
    })
    .returning({ id: followUps.id });
  if (!created) throw new Error("follow-up insert returned no row");

  await recordActivity(executor, actor, {
    entityType: "follow_up",
    entityId: created.id,
    companyId,
    dealId,
    metadata: {
      kind: "follow_up.created",
      type: values.type,
      dueAt: values.dueAt.toISOString(),
      assignedToUserId: values.assignedToUserId,
      origin: actor.actorType === "user" ? "manual" : "system",
    },
  });
  return created.id;
}

/** Closes pending follow-ups of the given types on a record, e.g. the triage item once first contact is made. */
export async function resolvePendingFollowUps(
  executor: DbExecutor,
  actor: Actor,
  target: { leadId: string } | { dealId: string } | { estimateId: string },
  resolution: { status: "completed" | "cancelled"; summary: string; types?: readonly FollowUpType[] },
): Promise<void> {
  const targetFilter =
    "leadId" in target
      ? eq(followUps.leadId, target.leadId)
      : "dealId" in target
        ? eq(followUps.dealId, target.dealId)
        : eq(followUps.estimateId, target.estimateId);

  await executor
    .update(followUps)
    .set({
      status: resolution.status,
      completedAt: resolution.status === "completed" ? sql`now()` : null,
      completedByUserId: resolution.status === "completed" ? actor.actorUserId : null,
      outcomeSummary: resolution.summary,
      version: sql`${followUps.version} + 1`,
    })
    .where(
      and(
        eq(followUps.workspaceId, actor.workspaceId),
        eq(followUps.status, "pending"),
        targetFilter,
        resolution.types ? inArray(followUps.type, [...resolution.types]) : undefined,
      ),
    );
}

// --- Inbox -------------------------------------------------------------------

export interface InboxTarget {
  kind: "lead" | "deal" | "company" | "estimate";
  id: string;
  label: string;
  href: string;
}

export interface InboxItem {
  id: string;
  version: number;
  type: FollowUpType;
  priority: number;
  title: string;
  contextBrief: string | null;
  /** coalesce(snoozed_until, due_at): the moment this item next needs attention. */
  effectiveDueAt: Date;
  originalDueAt: Date;
  isSnoozed: boolean;
  assignedToUserId: string;
  assigneeName: string;
  target: InboxTarget;
}

export interface AwaitingClientItem {
  id: string;
  estimateNumber: string;
  versionNumber: number;
  title: string;
  companyName: string;
  status: EstimateStatus;
  sentAt: Date | null;
  viewCount: number;
  lastViewedAt: Date | null;
  validUntil: string | null;
  totalContractValueCents: number;
  currency: string;
}

export interface Inbox {
  overdue: InboxItem[];
  dueToday: InboxItem[];
  upcoming: InboxItem[];
  awaitingClient: AwaitingClientItem[];
}

const effectiveDue = sql<Date>`coalesce(${followUps.snoozedUntil}, ${followUps.dueAt})`.mapWith(followUps.dueAt);

export async function listPendingFollowUps(
  executor: DbExecutor,
  workspaceId: string,
  filter: {
    assignedToUserId?: string;
    companyId?: string;
    dealId?: string;
    leadId?: string;
    dueBefore?: Date;
    limit?: number;
  },
): Promise<InboxItem[]> {
  const rows = await executor
    .select({
      id: followUps.id,
      version: followUps.version,
      type: followUps.type,
      priority: followUps.priority,
      title: followUps.title,
      contextBrief: followUps.contextBrief,
      effectiveDueAt: effectiveDue,
      originalDueAt: followUps.dueAt,
      snoozedUntil: followUps.snoozedUntil,
      assignedToUserId: followUps.assignedToUserId,
      assigneeName: users.name,
      leadId: followUps.leadId,
      dealId: followUps.dealId,
      companyId: followUps.companyId,
      estimateId: followUps.estimateId,
      leadLabel: sql<string | null>`coalesce(${leads.companyName}, ${leads.contactName}, ${leads.contactEmail})`,
      dealTitle: deals.title,
      companyName: companies.name,
      estimateNumber: estimates.estimateNumber,
    })
    .from(followUps)
    .innerJoin(users, eq(users.id, followUps.assignedToUserId))
    .leftJoin(leads, eq(leads.id, followUps.leadId))
    .leftJoin(deals, eq(deals.id, followUps.dealId))
    .leftJoin(companies, eq(companies.id, followUps.companyId))
    .leftJoin(estimates, eq(estimates.id, followUps.estimateId))
    .where(
      and(
        eq(followUps.workspaceId, workspaceId),
        eq(followUps.status, "pending"),
        filter.assignedToUserId ? eq(followUps.assignedToUserId, filter.assignedToUserId) : undefined,
        filter.companyId ? eq(followUps.companyId, filter.companyId) : undefined,
        filter.dealId ? eq(followUps.dealId, filter.dealId) : undefined,
        filter.leadId ? eq(followUps.leadId, filter.leadId) : undefined,
        filter.dueBefore ? lt(effectiveDue, filter.dueBefore) : undefined,
      ),
    )
    .orderBy(asc(effectiveDue), asc(followUps.priority), asc(followUps.id))
    .limit(filter.limit ?? 300);

  return rows.map((row) => {
    // The most specific target wins: an estimate follow-up links to the
    // estimate even though it also carries its deal and company rollups.
    const target: InboxTarget =
      row.estimateId !== null
        ? { kind: "estimate", id: row.estimateId, label: row.estimateNumber ?? "Estimate", href: `/estimates/${row.estimateId}` }
        : row.dealId !== null
          ? { kind: "deal", id: row.dealId, label: row.dealTitle ?? "Deal", href: `/deals?inspect=${row.dealId}` }
          : row.leadId !== null
            ? { kind: "lead", id: row.leadId, label: row.leadLabel ?? "Lead", href: `/leads?inspect=${row.leadId}` }
            : { kind: "company", id: row.companyId ?? "", label: row.companyName ?? "Company", href: `/companies/${row.companyId ?? ""}` };
    return {
      id: row.id,
      version: row.version,
      type: row.type,
      priority: row.priority,
      title: row.title,
      contextBrief: row.contextBrief,
      effectiveDueAt: row.effectiveDueAt,
      originalDueAt: row.originalDueAt,
      isSnoozed: row.snoozedUntil !== null,
      assignedToUserId: row.assignedToUserId,
      assigneeName: row.assigneeName,
      target,
    };
  });
}

export async function getInbox(
  context: WorkspaceContext,
  scope: "mine" | "team",
  now: Date,
): Promise<Inbox> {
  const [items, awaitingClient] = await Promise.all([
    listPendingFollowUps(db, context.workspaceId, scope === "mine" ? { assignedToUserId: context.userId } : {}),
    db
      .select({
        id: estimates.id,
        estimateNumber: estimates.estimateNumber,
        versionNumber: estimates.versionNumber,
        title: estimates.title,
        companyName: companies.name,
        status: estimates.status,
        sentAt: estimates.sentAt,
        viewCount: estimates.viewCount,
        lastViewedAt: estimates.lastViewedAt,
        validUntil: estimates.validUntil,
        totalContractValueCents: estimates.totalContractValueCents,
        currency: estimates.currency,
      })
      .from(estimates)
      .innerJoin(companies, eq(companies.id, estimates.companyId))
      .innerJoin(deals, eq(deals.id, estimates.dealId))
      .where(
        and(
          eq(estimates.workspaceId, context.workspaceId),
          eq(estimates.isLatestVersion, true),
          inArray(estimates.status, ["sent", "client_viewed"]),
          scope === "mine"
            ? or(eq(deals.ownerUserId, context.userId), eq(estimates.createdByUserId, context.userId))
            : undefined,
        ),
      )
      .orderBy(asc(estimates.validUntil), asc(estimates.id))
      .limit(100),
  ]);

  const endOfToday = addDays(startOfUtcDay(now), 1);
  const inbox: Inbox = { overdue: [], dueToday: [], upcoming: [], awaitingClient };
  for (const item of items) {
    if (item.effectiveDueAt < now) inbox.overdue.push(item);
    else if (item.effectiveDueAt < endOfToday) inbox.dueToday.push(item);
    else inbox.upcoming.push(item);
  }
  return inbox;
}

export interface AttentionCounts {
  overdueFollowUps: number;
  slaBreachedLeads: number;
}

/** Feeds the sidebar indicator. Both figures are evaluated against now() in SQL. */
export async function getAttentionCounts(context: WorkspaceContext): Promise<AttentionCounts> {
  const [followUpCount, leadCount] = await Promise.all([
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(followUps)
      .where(
        and(
          eq(followUps.workspaceId, context.workspaceId),
          eq(followUps.status, "pending"),
          eq(followUps.assignedToUserId, context.userId),
          sql`${effectiveDue} < now()`,
        ),
      ),
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(leads)
      .where(
        and(
          eq(leads.workspaceId, context.workspaceId),
          isNull(leads.archivedAt),
          isNull(leads.firstContactedAt),
          inArray(leads.status, ["unassigned", "attempting_contact"]),
          sql`${leads.slaDueAt} < now()`,
        ),
      ),
  ]);
  return {
    overdueFollowUps: followUpCount[0]?.value ?? 0,
    slaBreachedLeads: leadCount[0]?.value ?? 0,
  };
}

// --- Mutations ---------------------------------------------------------------

async function lockPendingFollowUp(
  tx: DbExecutor,
  workspaceId: string,
  id: string,
  expectedVersion: number,
) {
  const [row] = await tx
    .select()
    .from(followUps)
    .where(and(eq(followUps.workspaceId, workspaceId), eq(followUps.id, id)))
    .for("update");
  if (!row) throw notFound("Follow-up");
  if (row.version !== expectedVersion) throw staleVersion("This follow-up");
  if (row.status !== "pending") {
    throw new DomainException("INVALID_STATE_TRANSITION", "This follow-up is already closed.");
  }
  return row;
}

export function snoozeTarget(preset: SnoozePreset, now: Date): Date {
  if (preset === "1d") return atWorkdayStart(addDays(now, 1));
  if (preset === "3d") return atWorkdayStart(addDays(now, 3));
  return nextMonday(now);
}

export async function snoozeFollowUp(
  context: WorkspaceContext,
  input: { id: string; version: number; preset: SnoozePreset },
): Promise<{ snoozedUntil: Date }> {
  return withTransaction(async (tx) => {
    const row = await lockPendingFollowUp(tx, context.workspaceId, input.id, input.version);
    const snoozedUntil = snoozeTarget(input.preset, new Date());
    await tx
      .update(followUps)
      .set({ snoozedUntil, version: row.version + 1 })
      .where(eq(followUps.id, row.id));
    await recordActivity(tx, userActor(context), {
      entityType: "follow_up",
      entityId: row.id,
      companyId: row.companyId,
      dealId: row.dealId,
      metadata: {
        kind: "follow_up.snoozed",
        type: row.type,
        previousDueAt: (row.snoozedUntil ?? row.dueAt).toISOString(),
        snoozedUntil: snoozedUntil.toISOString(),
      },
    });
    return { snoozedUntil };
  });
}

export async function completeFollowUp(
  context: WorkspaceContext,
  input: {
    id: string;
    version: number;
    outcomeSummary: string | null;
    nextInDays: number | null;
    nextTitle: string | null;
  },
): Promise<{ nextFollowUpId: string | null }> {
  return withTransaction(async (tx) => {
    const row = await lockPendingFollowUp(tx, context.workspaceId, input.id, input.version);
    const now = new Date();
    const actor = userActor(context);

    await tx
      .update(followUps)
      .set({
        status: "completed",
        completedAt: now,
        completedByUserId: context.userId,
        outcomeSummary: input.outcomeSummary,
        version: row.version + 1,
      })
      .where(eq(followUps.id, row.id));

    // Logging an outcome and scheduling the next touch are one decision for
    // the rep, so they are one transaction: a deal is never left with its
    // last follow-up closed and no next step because a second request failed.
    const nextFollowUpId =
      input.nextInDays === null
        ? null
        : await scheduleFollowUp(tx, actor, {
            assignedToUserId: row.assignedToUserId,
            leadId: row.leadId,
            dealId: row.dealId,
            companyId: row.companyId,
            estimateId: row.estimateId,
            type: row.type === "initial_triage" ? "general_touchpoint" : row.type,
            priority: row.priority,
            title: input.nextTitle ?? row.title,
            dueAt: atWorkdayStart(addDays(now, input.nextInDays)),
          });

    await recordActivity(tx, actor, {
      entityType: "follow_up",
      entityId: row.id,
      companyId: row.companyId,
      dealId: row.dealId,
      metadata: {
        kind: "follow_up.completed",
        type: row.type,
        outcomeSummary: input.outcomeSummary,
        wasOverdue: (row.snoozedUntil ?? row.dueAt) < now,
        nextFollowUpId,
      },
    });
    return { nextFollowUpId };
  });
}

export async function cancelFollowUp(
  context: WorkspaceContext,
  input: { id: string; version: number },
): Promise<void> {
  await withTransaction(async (tx) => {
    const row = await lockPendingFollowUp(tx, context.workspaceId, input.id, input.version);
    await tx
      .update(followUps)
      .set({ status: "cancelled", version: row.version + 1 })
      .where(eq(followUps.id, row.id));
    await recordActivity(tx, userActor(context), {
      entityType: "follow_up",
      entityId: row.id,
      companyId: row.companyId,
      dealId: row.dealId,
      metadata: { kind: "follow_up.cancelled", type: row.type, reason: null },
    });
  });
}
