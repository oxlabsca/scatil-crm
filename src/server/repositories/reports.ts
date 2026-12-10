import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { activities, deals, leads, type DealStage, type LeadSource, type ServiceModel } from "@/db/schema";
import { projectCashflow, totalContractValueCents, type CashflowMonth } from "@/domain/pipeline-math";
import { DEAL_STAGE_ORDER, OPEN_DEAL_STAGES } from "@/domain/state-machines";
import type { WorkspaceContext } from "@/lib/tenant-guard";

export interface FunnelStage {
  stage: DealStage;
  /** Deals that reached this stage or went further. */
  reached: number;
  /** Share of the previous stage's deals that reached this one, in basis points. */
  conversionBps: number | null;
  avgDaysInStage: number | null;
}

export interface ServiceModelStat {
  serviceModel: ServiceModel;
  open: number;
  won: number;
  lost: number;
  winRateBps: number | null;
  wonValueCents: number;
  wonMrrCents: number;
  avgCycleDays: number | null;
}

export interface LeadSourceStat {
  source: LeadSource;
  leads: number;
  converted: number;
  conversionBps: number | null;
  wonDeals: number;
  wonValueCents: number;
}

export interface LossReasonStat {
  reason: string;
  count: number;
  valueCents: number;
}

export interface ReportsData {
  periodDays: number;
  dealCount: number;
  closedCount: number;
  funnel: FunnelStage[];
  serviceModels: ServiceModelStat[];
  sources: LeadSourceStat[];
  lossReasons: LossReasonStat[];
  cashflow: CashflowMonth[];
}

const ratioBps = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((part * 10_000) / whole);

/** The pipeline stages a deal passes through on the way to a win. */
const FUNNEL_STAGES: readonly DealStage[] = [...OPEN_DEAL_STAGES, "closed_won"];

export async function getReports(
  context: WorkspaceContext,
  periodDays: number,
  now: Date,
): Promise<ReportsData> {
  const period = sql.raw(`interval '${periodDays} days'`);
  const dealScope = and(eq(deals.workspaceId, context.workspaceId), isNull(deals.archivedAt));

  const [dealRows, lostStages, velocity, sourceRows] = await Promise.all([
    db
      .select({
        id: deals.id,
        stage: deals.stage,
        serviceModel: deals.serviceModel,
        probabilityBps: deals.probabilityBps,
        oneTimeValueCents: deals.oneTimeValueCents,
        monthlyRetainerCents: deals.monthlyRetainerCents,
        retainerMonths: deals.retainerMonths,
        expectedCloseDate: deals.expectedCloseDate,
        createdAt: deals.createdAt,
        closedAt: deals.closedAt,
        winLossReason: deals.winLossReason,
      })
      .from(deals)
      // Everything still open, plus deals closed inside the period. Cashflow
      // also needs earlier wins whose retainers are still billing.
      .where(and(dealScope, sql`(${deals.closedAt} is null or ${deals.closedAt} >= now() - ${period} or (${deals.stage} = 'closed_won' and ${deals.retainerMonths} > 0))`))
      .limit(5000),
    // Where a lost deal died is recorded on its closing event, because the
    // deal row itself only says "closed_lost".
    db
      .select({
        dealId: activities.dealId,
        lostAtStage: sql<DealStage>`${activities.metadata} ->> 'lostAtStage'`,
      })
      .from(activities)
      .where(
        and(
          eq(activities.workspaceId, context.workspaceId),
          eq(activities.eventType, "deal.closed_lost"),
          sql`${activities.createdAt} >= now() - ${period}`,
        ),
      ),
    db
      .select({
        stage: sql<DealStage>`${activities.metadata} ->> 'from'`,
        avgDays: sql<number>`round(avg((${activities.metadata} ->> 'daysInPreviousStage')::int))::int`,
      })
      .from(activities)
      .where(
        and(
          eq(activities.workspaceId, context.workspaceId),
          eq(activities.eventType, "deal.stage_changed"),
          sql`${activities.metadata} ->> 'direction' = 'forward'`,
          sql`${activities.createdAt} >= now() - ${period}`,
        ),
      )
      .groupBy(sql`${activities.metadata} ->> 'from'`),
    db
      .select({
        source: leads.source,
        leads: sql<number>`count(*)::int`,
        converted: sql<number>`count(*) filter (where ${leads.status} = 'qualified_converted')::int`,
        wonDeals: sql<number>`count(*) filter (where ${deals.stage} = 'closed_won')::int`,
        wonValueCents: sql<number>`coalesce(sum(${deals.oneTimeValueCents} + ${deals.monthlyRetainerCents} * ${deals.retainerMonths}) filter (where ${deals.stage} = 'closed_won'), 0)::bigint`.mapWith(Number),
      })
      .from(leads)
      .leftJoin(deals, eq(deals.id, leads.convertedDealId))
      .where(
        and(
          eq(leads.workspaceId, context.workspaceId),
          isNull(leads.archivedAt),
          sql`${leads.createdAt} >= now() - ${period}`,
        ),
      )
      .groupBy(leads.source),
  ]);

  const periodStart = now.getTime() - periodDays * 86_400_000;
  const inPeriod = dealRows.filter((deal) => deal.closedAt === null || deal.closedAt.getTime() >= periodStart);

  // --- Funnel: how far did each deal get? ---
  const lostAt = new Map(lostStages.map((row) => [row.dealId, row.lostAtStage]));
  const reached = new Map<DealStage, number>(FUNNEL_STAGES.map((stage) => [stage, 0]));
  for (const deal of inPeriod) {
    const furthest = deal.stage === "closed_lost" ? (lostAt.get(deal.id) ?? "discovery") : deal.stage;
    const furthestIndex = DEAL_STAGE_ORDER.indexOf(furthest);
    for (const stage of FUNNEL_STAGES) {
      if (DEAL_STAGE_ORDER.indexOf(stage) <= furthestIndex) reached.set(stage, (reached.get(stage) ?? 0) + 1);
    }
  }
  const velocityByStage = new Map(velocity.map((row) => [row.stage, row.avgDays]));
  const funnel: FunnelStage[] = FUNNEL_STAGES.map((stage, index) => {
    const previous = index === 0 ? null : FUNNEL_STAGES[index - 1];
    const count = reached.get(stage) ?? 0;
    return {
      stage,
      reached: count,
      conversionBps: previous ? ratioBps(count, reached.get(previous) ?? 0) : null,
      avgDaysInStage: velocityByStage.get(stage) ?? null,
    };
  });

  // --- Win rate and revenue by service model ---
  const byModel = new Map<ServiceModel, ServiceModelStat & { cycleDays: number[] }>();
  for (const deal of inPeriod) {
    let stat = byModel.get(deal.serviceModel);
    if (!stat) {
      stat = { serviceModel: deal.serviceModel, open: 0, won: 0, lost: 0, winRateBps: null, wonValueCents: 0, wonMrrCents: 0, avgCycleDays: null, cycleDays: [] };
      byModel.set(deal.serviceModel, stat);
    }
    if (deal.stage === "closed_won") {
      stat.won += 1;
      stat.wonValueCents += totalContractValueCents(deal);
      stat.wonMrrCents += deal.monthlyRetainerCents;
      if (deal.closedAt) stat.cycleDays.push(Math.floor((deal.closedAt.getTime() - deal.createdAt.getTime()) / 86_400_000));
    } else if (deal.stage === "closed_lost") {
      stat.lost += 1;
    } else {
      stat.open += 1;
    }
  }
  const serviceModels = [...byModel.values()]
    .map(({ cycleDays, ...stat }) => ({
      ...stat,
      winRateBps: ratioBps(stat.won, stat.won + stat.lost),
      avgCycleDays:
        cycleDays.length === 0 ? null : Math.round(cycleDays.reduce((sum, days) => sum + days, 0) / cycleDays.length),
    }))
    .sort((a, b) => b.wonValueCents - a.wonValueCents);

  // --- Loss reasons ---
  const reasons = new Map<string, LossReasonStat>();
  for (const deal of inPeriod) {
    if (deal.stage !== "closed_lost") continue;
    const reason = deal.winLossReason ?? "Not recorded";
    const stat = reasons.get(reason) ?? { reason, count: 0, valueCents: 0 };
    stat.count += 1;
    stat.valueCents += totalContractValueCents(deal);
    reasons.set(reason, stat);
  }

  return {
    periodDays,
    dealCount: inPeriod.length,
    closedCount: inPeriod.filter((deal) => deal.closedAt !== null).length,
    funnel,
    serviceModels,
    sources: sourceRows
      .map((row) => ({ ...row, conversionBps: ratioBps(row.converted, row.leads) }))
      .sort((a, b) => b.wonValueCents - a.wonValueCents || b.leads - a.leads),
    lossReasons: [...reasons.values()].sort((a, b) => b.valueCents - a.valueCents),
    cashflow: projectCashflow(dealRows, now, 6),
  };
}
