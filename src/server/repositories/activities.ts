import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { db, type DbExecutor } from "@/db";
import {
  activities,
  companies,
  contacts,
  deals,
  estimates,
  followUps,
  leads,
  type ActivityActorType,
  type ActivityEntityType,
  type ActivityEventType,
  type ActivityMetadata,
} from "@/db/schema";
import { notFound } from "@/domain/result";
import type { WorkspaceContext } from "@/lib/tenant-guard";

export interface Actor {
  workspaceId: string;
  actorType: ActivityActorType;
  actorUserId: string | null;
  actorLabel: string;
}

export const userActor = (context: WorkspaceContext): Actor => ({
  workspaceId: context.workspaceId,
  actorType: "user",
  actorUserId: context.userId,
  actorLabel: context.userName,
});

export const systemActor = (workspaceId: string): Actor => ({
  workspaceId,
  actorType: "system",
  actorUserId: null,
  actorLabel: "System",
});

export const clientActor = (workspaceId: string, label: string): Actor => ({
  workspaceId,
  actorType: "client_share",
  actorUserId: null,
  actorLabel: label,
});

export interface ActivityEntry {
  entityType: ActivityEntityType;
  entityId: string;
  companyId: string | null;
  dealId: string | null;
  metadata: ActivityMetadata;
}

/**
 * Appends one timeline event. Called with the transaction handle of the write
 * it describes, so the audit row commits or rolls back with that write.
 *
 * A human or client event on a deal also refreshes `last_activity_at`. System
 * events do not: otherwise the daily digest and automatic reminders would keep
 * resetting the stale-deal clock on deals nobody has touched.
 */
export async function recordActivity(
  executor: DbExecutor,
  actor: Actor,
  entry: ActivityEntry,
): Promise<void> {
  await executor.insert(activities).values({
    workspaceId: actor.workspaceId,
    actorUserId: actor.actorUserId,
    actorType: actor.actorType,
    actorLabel: actor.actorLabel,
    entityType: entry.entityType,
    entityId: entry.entityId,
    companyId: entry.companyId,
    dealId: entry.dealId,
    eventType: entry.metadata.kind,
    metadata: entry.metadata,
  });

  if (entry.dealId !== null && actor.actorType !== "system") {
    await executor
      .update(deals)
      .set({ lastActivityAt: sql`now()` })
      .where(and(eq(deals.workspaceId, actor.workspaceId), eq(deals.id, entry.dealId)));
  }
}

export interface TimelineItem {
  id: string;
  eventType: ActivityEventType;
  actorType: ActivityActorType;
  actorLabel: string;
  entityType: ActivityEntityType;
  entityId: string;
  metadata: ActivityMetadata;
  createdAt: Date;
}

export type TimelineScope =
  | { companyId: string }
  | { dealId: string }
  | { entityType: ActivityEntityType; entityId: string };

/** One index range scan per scope: see the rollup indexes on `activities`. */
export async function listTimeline(
  executor: DbExecutor,
  workspaceId: string,
  scope: TimelineScope,
  limit = 80,
): Promise<TimelineItem[]> {
  const scopeFilter =
    "companyId" in scope
      ? eq(activities.companyId, scope.companyId)
      : "dealId" in scope
        ? eq(activities.dealId, scope.dealId)
        : and(eq(activities.entityType, scope.entityType), eq(activities.entityId, scope.entityId));

  return executor
    .select({
      id: activities.id,
      eventType: activities.eventType,
      actorType: activities.actorType,
      actorLabel: activities.actorLabel,
      entityType: activities.entityType,
      entityId: activities.entityId,
      metadata: activities.metadata,
      createdAt: activities.createdAt,
    })
    .from(activities)
    .where(and(eq(activities.workspaceId, workspaceId), scopeFilter))
    .orderBy(desc(activities.createdAt), desc(activities.id))
    .limit(limit);
}

/**
 * Finds the company and deal a record rolls up to, and proves the record
 * belongs to this workspace. Used before attaching a note, so a note can only
 * be written against something the caller can actually see.
 */
export async function resolveRollup(
  executor: DbExecutor,
  workspaceId: string,
  entityType: ActivityEntityType,
  entityId: string,
): Promise<{ companyId: string | null; dealId: string | null }> {
  const scoped = (table: { workspaceId: AnyPgColumn; id: AnyPgColumn }) =>
    and(eq(table.workspaceId, workspaceId), eq(table.id, entityId));

  switch (entityType) {
    case "company": {
      const [row] = await executor.select({ id: companies.id }).from(companies).where(scoped(companies));
      if (!row) throw notFound("Company");
      return { companyId: row.id, dealId: null };
    }
    case "contact": {
      const [row] = await executor.select({ companyId: contacts.companyId }).from(contacts).where(scoped(contacts));
      if (!row) throw notFound("Contact");
      return { companyId: row.companyId, dealId: null };
    }
    case "deal": {
      const [row] = await executor.select({ id: deals.id, companyId: deals.companyId }).from(deals).where(scoped(deals));
      if (!row) throw notFound("Deal");
      return { companyId: row.companyId, dealId: row.id };
    }
    case "estimate": {
      const [row] = await executor
        .select({ companyId: estimates.companyId, dealId: estimates.dealId })
        .from(estimates)
        .where(scoped(estimates));
      if (!row) throw notFound("Estimate");
      return row;
    }
    case "follow_up": {
      const [row] = await executor
        .select({ companyId: followUps.companyId, dealId: followUps.dealId })
        .from(followUps)
        .where(scoped(followUps));
      if (!row) throw notFound("Follow-up");
      return row;
    }
    case "lead": {
      const [row] = await executor
        .select({ companyId: leads.convertedCompanyId, dealId: leads.convertedDealId })
        .from(leads)
        .where(scoped(leads));
      if (!row) throw notFound("Lead");
      return row;
    }
  }
}

export async function addNote(
  context: WorkspaceContext,
  input: { entityType: ActivityEntityType; entityId: string; body: string },
): Promise<void> {
  const rollup = await resolveRollup(db, context.workspaceId, input.entityType, input.entityId);
  await recordActivity(db, userActor(context), {
    entityType: input.entityType,
    entityId: input.entityId,
    ...rollup,
    metadata: { kind: "note.added", body: input.body },
  });
}

export function getTimeline(context: WorkspaceContext, scope: TimelineScope, limit = 80): Promise<TimelineItem[]> {
  return listTimeline(db, context.workspaceId, scope, limit);
}
