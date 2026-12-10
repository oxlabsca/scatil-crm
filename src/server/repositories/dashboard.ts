import "server-only";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { deals, estimates, leads, users, type DealStage } from "@/db/schema";
import { firstYearValueCents, idleDays, rollupPipeline, type PipelineRollup } from "@/domain/pipeline-math";
import type { WorkspaceContext } from "@/lib/tenant-guard";

import { listDeals, type DealRow } from "./deals";
import { listPendingFollowUps, type InboxItem } from "./follow-ups";

export const DASHBOARD_PERIOD_DAYS = 30;

export interface SlaLeadItem {
  id: string;
  label: string;
  slaDueAt: Date;
  assigneeName: string | null;
}

export interface StaleDealItem {
  id: string;
  title: string;
  companyName: string;
  stage: DealStage;
  idleDays: number;
  firstYearValueCents: number;
}

export interface DashboardData {
  pipeline: PipelineRollup;
  kpis: {
    activeLeads: { count: number; createdCurrent: number; createdPrevious: number };
    slaQueue: { untriaged: number; breached: number };
    proposalsOut: { count: number; valueCents: number; unviewed: number; sentCurrent: number; sentPrevious: number };
    won: { tcvCents: number; mrrCents: number; count: number; previousTcvCents: number };
    forecast: { weightedCents: number; riskAdjustedCents: number; dealCount: number };
  };
  attention: { followUps: InboxItem[]; slaLeads: SlaLeadItem[]; staleDeals: StaleDealItem[] };
  openDeals: DealRow[];
}

const intervalDays = (days: number) => sql.raw(`interval '${days} days'`);

export async function getDashboard(
  context: WorkspaceContext,
  scope: "mine" | "team",
  now: Date,
): Promise<DashboardData> {
  const mine = scope === "mine";
  const period = intervalDays(DASHBOARD_PERIOD_DAYS);
  const doublePeriod = intervalDays(DASHBOARD_PERIOD_DAYS * 2);
  const leadScope = and(
    eq(leads.workspaceId, context.workspaceId),
    isNull(leads.archivedAt),
    mine ? eq(leads.assignedToUserId, context.userId) : undefined,
  );
  const dealOwner = mine ? eq(deals.ownerUserId, context.userId) : undefined;

  const [openDeals, leadStats, proposalStats, wonStats, followUps, slaLeads] = await Promise.all([
    listDeals(context, { query: "", serviceModels: [], mine, includeClosed: false }),
    db
      .select({
        active: sql<number>`count(*) filter (where ${leads.status} in ('unassigned', 'attempting_contact', 'discovery_scheduled', 'nurture'))::int`,
        untriaged: sql<number>`count(*) filter (where ${leads.status} = 'unassigned')::int`,
        // The breach test runs against now() in the database: no stored flag,
        // no background job, correct to the second on every render.
        breached: sql<number>`count(*) filter (where ${leads.firstContactedAt} is null and ${leads.status} in ('unassigned', 'attempting_contact') and ${leads.slaDueAt} < now())::int`,
        createdCurrent: sql<number>`count(*) filter (where ${leads.createdAt} >= now() - ${period})::int`,
        createdPrevious: sql<number>`count(*) filter (where ${leads.createdAt} >= now() - ${doublePeriod} and ${leads.createdAt} < now() - ${period})::int`,
      })
      .from(leads)
      .where(leadScope),
    db
      .select({
        count: sql<number>`count(*) filter (where ${estimates.isLatestVersion} and ${estimates.status} in ('sent', 'client_viewed') and ${estimates.validUntil} >= current_date)::int`,
        valueCents: sql<number>`coalesce(sum(${estimates.totalContractValueCents}) filter (where ${estimates.isLatestVersion} and ${estimates.status} in ('sent', 'client_viewed') and ${estimates.validUntil} >= current_date), 0)::bigint`.mapWith(Number),
        unviewed: sql<number>`count(*) filter (where ${estimates.isLatestVersion} and ${estimates.status} = 'sent' and ${estimates.validUntil} >= current_date)::int`,
        sentCurrent: sql<number>`count(*) filter (where ${estimates.sentAt} >= now() - ${period})::int`,
        sentPrevious: sql<number>`count(*) filter (where ${estimates.sentAt} >= now() - ${doublePeriod} and ${estimates.sentAt} < now() - ${period})::int`,
      })
      .from(estimates)
      .innerJoin(deals, eq(deals.id, estimates.dealId))
      .where(and(eq(estimates.workspaceId, context.workspaceId), dealOwner)),
    db
      .select({
        count: sql<number>`count(*) filter (where ${deals.closedAt} >= now() - ${period})::int`,
        tcvCents: sql<number>`coalesce(sum(${deals.oneTimeValueCents} + ${deals.monthlyRetainerCents} * ${deals.retainerMonths}) filter (where ${deals.closedAt} >= now() - ${period}), 0)::bigint`.mapWith(Number),
        mrrCents: sql<number>`coalesce(sum(${deals.monthlyRetainerCents}) filter (where ${deals.closedAt} >= now() - ${period}), 0)::bigint`.mapWith(Number),
        previousTcvCents: sql<number>`coalesce(sum(${deals.oneTimeValueCents} + ${deals.monthlyRetainerCents} * ${deals.retainerMonths}) filter (where ${deals.closedAt} < now() - ${period}), 0)::bigint`.mapWith(Number),
      })
      .from(deals)
      .where(
        and(
          eq(deals.workspaceId, context.workspaceId),
          isNull(deals.archivedAt),
          eq(deals.stage, "closed_won"),
          sql`${deals.closedAt} >= now() - ${doublePeriod}`,
          dealOwner,
        ),
      ),
    listPendingFollowUps(db, context.workspaceId, {
      ...(mine ? { assignedToUserId: context.userId } : {}),
      dueBefore: now,
      limit: 8,
    }),
    db
      .select({
        id: leads.id,
        label: sql<string>`coalesce(${leads.companyName}, ${leads.contactName}, ${leads.contactEmail}, 'Lead')`,
        slaDueAt: leads.slaDueAt,
        assigneeName: users.name,
      })
      .from(leads)
      .leftJoin(users, eq(users.id, leads.assignedToUserId))
      .where(
        and(
          leadScope,
          isNull(leads.firstContactedAt),
          inArray(leads.status, ["unassigned", "attempting_contact"]),
          sql`${leads.slaDueAt} < now()`,
        ),
      )
      .orderBy(asc(leads.slaDueAt))
      .limit(8),
  ]);

  const threshold = context.workspace.staleDealThresholdDays;
  const pipeline = rollupPipeline(openDeals, threshold, now);
  const staleDeals = openDeals
    .map((deal) => ({
      id: deal.id,
      title: deal.title,
      companyName: deal.companyName,
      stage: deal.stage,
      idleDays: idleDays(deal.lastActivityAt, now),
      firstYearValueCents: firstYearValueCents(deal),
    }))
    .filter((deal) => deal.idleDays > threshold)
    // Largest exposure first: a stale $200k deal matters more than a stale $5k one.
    .sort((a, b) => b.firstYearValueCents - a.firstYearValueCents)
    .slice(0, 8);

  const leadRow = leadStats[0];
  const proposalRow = proposalStats[0];
  const wonRow = wonStats[0];
  return {
    pipeline,
    kpis: {
      activeLeads: {
        count: leadRow?.active ?? 0,
        createdCurrent: leadRow?.createdCurrent ?? 0,
        createdPrevious: leadRow?.createdPrevious ?? 0,
      },
      slaQueue: { untriaged: leadRow?.untriaged ?? 0, breached: leadRow?.breached ?? 0 },
      proposalsOut: {
        count: proposalRow?.count ?? 0,
        valueCents: proposalRow?.valueCents ?? 0,
        unviewed: proposalRow?.unviewed ?? 0,
        sentCurrent: proposalRow?.sentCurrent ?? 0,
        sentPrevious: proposalRow?.sentPrevious ?? 0,
      },
      won: {
        tcvCents: wonRow?.tcvCents ?? 0,
        mrrCents: wonRow?.mrrCents ?? 0,
        count: wonRow?.count ?? 0,
        previousTcvCents: wonRow?.previousTcvCents ?? 0,
      },
      forecast: {
        weightedCents: pipeline.weightedCents,
        riskAdjustedCents: pipeline.riskAdjustedCents,
        dealCount: pipeline.dealCount,
      },
    },
    attention: { followUps, slaLeads, staleDeals },
    openDeals,
  };
}
