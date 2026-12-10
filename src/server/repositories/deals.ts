import "server-only";

import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";

import { db, withTransaction, type DbExecutor } from "@/db";
import {
  companies,
  contacts,
  deals,
  estimates,
  users,
  type Deal,
  type DealStage,
  type EstimateStatus,
  type PricingModel,
  type ServiceModel,
} from "@/db/schema";
import { DomainException, notFound, staleVersion } from "@/domain/result";
import type { createDealInput, moveDealStageInput, updateDealInput } from "@/domain/schemas";
import {
  assertDealTransition,
  dealTransitionDirection,
  DEFAULT_STAGE_PROBABILITY_BPS,
  isClosedStage,
} from "@/domain/state-machines";
import { addDays, atWorkdayStart, daysBetween } from "@/lib/dates";
import { escapeLike } from "@/lib/normalize";
import type { WorkspaceContext } from "@/lib/tenant-guard";

import { listTimeline, recordActivity, userActor, type TimelineItem } from "./activities";
import { listPendingFollowUps, resolvePendingFollowUps, scheduleFollowUp, type InboxItem } from "./follow-ups";

export interface DealFilters {
  query: string;
  serviceModels: readonly ServiceModel[];
  mine: boolean;
  includeClosed: boolean;
}

export interface DealRow {
  id: string;
  version: number;
  title: string;
  companyId: string;
  companyName: string;
  ownerUserId: string | null;
  ownerName: string | null;
  serviceModel: ServiceModel;
  pricingModel: PricingModel;
  stage: DealStage;
  probabilityBps: number;
  oneTimeValueCents: number;
  monthlyRetainerCents: number;
  retainerMonths: number;
  expectedCloseDate: string | null;
  stageEnteredAt: Date;
  lastActivityAt: Date;
  closedAt: Date | null;
  hasClientFacingEstimate: boolean;
}

// A proposal counts as "out" once the client could have opened it.
const CLIENT_FACING_STATUSES: readonly EstimateStatus[] = [
  "sent",
  "client_viewed",
  "revision_requested",
  "accepted_signed",
  "declined",
  "expired",
];

const clientFacingList = sql.raw(CLIENT_FACING_STATUSES.map((status) => `'${status}'`).join(", "));

const dealRowColumns = {
  id: deals.id,
  version: deals.version,
  title: deals.title,
  companyId: deals.companyId,
  companyName: companies.name,
  ownerUserId: deals.ownerUserId,
  ownerName: users.name,
  serviceModel: deals.serviceModel,
  pricingModel: deals.pricingModel,
  stage: deals.stage,
  probabilityBps: deals.probabilityBps,
  oneTimeValueCents: deals.oneTimeValueCents,
  monthlyRetainerCents: deals.monthlyRetainerCents,
  retainerMonths: deals.retainerMonths,
  expectedCloseDate: deals.expectedCloseDate,
  stageEnteredAt: deals.stageEnteredAt,
  lastActivityAt: deals.lastActivityAt,
  closedAt: deals.closedAt,
  hasClientFacingEstimate: sql<boolean>`exists (select 1 from estimates e where e.deal_id = ${deals.id} and e.status in (${clientFacingList}))`,
};

export async function listDeals(context: WorkspaceContext, filters: DealFilters): Promise<DealRow[]> {
  const pattern = `%${escapeLike(filters.query)}%`;
  return db
    .select(dealRowColumns)
    .from(deals)
    .innerJoin(companies, eq(companies.id, deals.companyId))
    .leftJoin(users, eq(users.id, deals.ownerUserId))
    .where(
      and(
        eq(deals.workspaceId, context.workspaceId),
        isNull(deals.archivedAt),
        filters.includeClosed
          ? // Closed deals older than 90 days belong to reports, not the board.
            or(isNull(deals.closedAt), sql`${deals.closedAt} > now() - interval '90 days'`)
          : sql`${deals.stage} not in ('closed_won', 'closed_lost')`,
        filters.serviceModels.length > 0 ? inArray(deals.serviceModel, [...filters.serviceModels]) : undefined,
        filters.mine ? eq(deals.ownerUserId, context.userId) : undefined,
        filters.query !== "" ? or(ilike(deals.title, pattern), ilike(companies.name, pattern)) : undefined,
      ),
    )
    .orderBy(asc(deals.expectedCloseDate), desc(deals.lastActivityAt), asc(deals.id))
    .limit(500);
}

export interface DealEstimateSummary {
  id: string;
  estimateNumber: string;
  versionNumber: number;
  title: string;
  status: EstimateStatus;
  isLatestVersion: boolean;
  totalContractValueCents: number;
  currency: string;
  validUntil: string | null;
  viewCount: number;
}

export interface Deal360 {
  deal: Deal;
  companyName: string;
  ownerName: string | null;
  primaryContact: { id: string; name: string; email: string | null; jobTitle: string | null } | null;
  estimates: DealEstimateSummary[];
  followUps: InboxItem[];
  timeline: TimelineItem[];
}

export async function getDeal360(context: WorkspaceContext, id: string): Promise<Deal360 | null> {
  const [row] = await db
    .select({
      deal: deals,
      companyName: companies.name,
      ownerName: users.name,
      contactId: contacts.id,
      contactFirstName: contacts.firstName,
      contactLastName: contacts.lastName,
      contactEmail: contacts.email,
      contactJobTitle: contacts.jobTitle,
    })
    .from(deals)
    .innerJoin(companies, eq(companies.id, deals.companyId))
    .leftJoin(users, eq(users.id, deals.ownerUserId))
    .leftJoin(contacts, eq(contacts.id, deals.primaryContactId))
    .where(and(eq(deals.workspaceId, context.workspaceId), eq(deals.id, id)))
    .limit(1);
  if (!row) return null;

  const [estimateRows, followUps, timeline] = await Promise.all([
    db
      .select({
        id: estimates.id,
        estimateNumber: estimates.estimateNumber,
        versionNumber: estimates.versionNumber,
        title: estimates.title,
        status: estimates.status,
        isLatestVersion: estimates.isLatestVersion,
        totalContractValueCents: estimates.totalContractValueCents,
        currency: estimates.currency,
        validUntil: estimates.validUntil,
        viewCount: estimates.viewCount,
      })
      .from(estimates)
      .where(and(eq(estimates.workspaceId, context.workspaceId), eq(estimates.dealId, id)))
      .orderBy(desc(estimates.estimateNumber), desc(estimates.versionNumber)),
    listPendingFollowUps(db, context.workspaceId, { dealId: id, limit: 30 }),
    listTimeline(db, context.workspaceId, { dealId: id }, 80),
  ]);

  return {
    deal: row.deal,
    companyName: row.companyName,
    ownerName: row.ownerName,
    primaryContact:
      row.contactId === null
        ? null
        : {
            id: row.contactId,
            name: [row.contactFirstName, row.contactLastName].filter(Boolean).join(" "),
            email: row.contactEmail,
            jobTitle: row.contactJobTitle,
          },
    estimates: estimateRows,
    followUps,
    timeline,
  };
}

export async function listDealOptions(
  context: WorkspaceContext,
): Promise<{ id: string; title: string; companyName: string }[]> {
  return db
    .select({ id: deals.id, title: deals.title, companyName: companies.name })
    .from(deals)
    .innerJoin(companies, eq(companies.id, deals.companyId))
    .where(
      and(
        eq(deals.workspaceId, context.workspaceId),
        isNull(deals.archivedAt),
        sql`${deals.stage} not in ('closed_won', 'closed_lost')`,
      ),
    )
    .orderBy(asc(sql`lower(${companies.name})`), asc(deals.title))
    .limit(500);
}

export async function createDeal(
  context: WorkspaceContext,
  input: z.output<typeof createDealInput>,
): Promise<{ id: string }> {
  return withTransaction(async (tx) => {
    const now = new Date();
    // The composite foreign keys reject a company or contact from another
    // workspace; this pre-check exists only to return a readable error.
    const [company] = await tx
      .select({ id: companies.id })
      .from(companies)
      .where(and(eq(companies.workspaceId, context.workspaceId), eq(companies.id, input.companyId)))
      .limit(1);
    if (!company) throw notFound("Company");

    const [deal] = await tx
      .insert(deals)
      .values({
        workspaceId: context.workspaceId,
        companyId: input.companyId,
        primaryContactId: input.primaryContactId,
        ownerUserId: context.userId,
        title: input.title,
        serviceModel: input.serviceModel,
        pricingModel: input.pricingModel,
        stage: "discovery",
        probabilityBps: DEFAULT_STAGE_PROBABILITY_BPS.discovery,
        oneTimeValueCents: input.oneTimeValueCents,
        monthlyRetainerCents: input.monthlyRetainerCents,
        retainerMonths: input.retainerMonths,
        expectedCloseDate: input.expectedCloseDate,
        stageEnteredAt: now,
        lastActivityAt: now,
      })
      .returning({ id: deals.id });
    if (!deal) throw new Error("deal insert returned no row");

    await recordActivity(tx, userActor(context), {
      entityType: "deal",
      entityId: deal.id,
      companyId: input.companyId,
      dealId: deal.id,
      metadata: {
        kind: "deal.created",
        companyId: input.companyId,
        serviceModel: input.serviceModel,
        pricingModel: input.pricingModel,
        originLeadId: null,
        oneTimeValueCents: input.oneTimeValueCents,
        monthlyRetainerCents: input.monthlyRetainerCents,
        retainerMonths: input.retainerMonths,
      },
    });
    return deal;
  });
}

export async function lockDeal(tx: DbExecutor, workspaceId: string, id: string): Promise<Deal> {
  const [deal] = await tx
    .select()
    .from(deals)
    .where(and(eq(deals.workspaceId, workspaceId), eq(deals.id, id)))
    .for("update");
  if (!deal) throw notFound("Deal");
  return deal;
}

async function hasClientFacingEstimate(tx: DbExecutor, workspaceId: string, dealId: string) {
  const [row] = await tx
    .select({ id: estimates.id })
    .from(estimates)
    .where(
      and(
        eq(estimates.workspaceId, workspaceId),
        eq(estimates.dealId, dealId),
        inArray(estimates.status, [...CLIENT_FACING_STATUSES]),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Applies a stage transition to an already-locked deal and writes its audit
 * events. Shared by the Kanban move, estimate send (auto-advance to Proposal
 * sent) and client acceptance (auto-win), so every path through the pipeline
 * produces the same side effects.
 */
export async function applyDealStageChange(
  tx: DbExecutor,
  actor: Parameters<typeof recordActivity>[1],
  deal: Deal,
  change: {
    to: DealStage;
    winLossReason: string | null;
    winLossNotes: string | null;
    competitorName: string | null;
    acceptedEstimateId: string | null;
  },
): Promise<void> {
  const now = new Date();
  const closing = isClosedStage(change.to);
  const reopening = isClosedStage(deal.stage);

  await tx
    .update(deals)
    .set({
      stage: change.to,
      // Reset to the stage default on every move: a manual override expresses
      // confidence within a stage and does not carry into the next one.
      probabilityBps: DEFAULT_STAGE_PROBABILITY_BPS[change.to],
      stageEnteredAt: now,
      lastActivityAt: now,
      closedAt: closing ? now : null,
      winLossReason: closing ? change.winLossReason : reopening ? null : deal.winLossReason,
      winLossNotes: closing ? change.winLossNotes : reopening ? null : deal.winLossNotes,
      competitorName: change.to === "closed_lost" ? change.competitorName : null,
      version: sql`${deals.version} + 1`,
    })
    .where(eq(deals.id, deal.id));

  const base = { entityType: "deal" as const, entityId: deal.id, companyId: deal.companyId, dealId: deal.id };
  await recordActivity(tx, actor, {
    ...base,
    metadata: {
      kind: "deal.stage_changed",
      from: deal.stage,
      to: change.to,
      direction: dealTransitionDirection(deal.stage, change.to),
      daysInPreviousStage: daysBetween(deal.stageEnteredAt, now),
      probabilityBps: DEFAULT_STAGE_PROBABILITY_BPS[change.to],
    },
  });

  if (change.to === "closed_won") {
    await recordActivity(tx, actor, {
      ...base,
      metadata: {
        kind: "deal.closed_won",
        acceptedEstimateId: change.acceptedEstimateId,
        salesCycleDays: daysBetween(deal.createdAt, now),
        oneTimeValueCents: deal.oneTimeValueCents,
        monthlyRetainerCents: deal.monthlyRetainerCents,
        retainerMonths: deal.retainerMonths,
      },
    });
  }
  if (change.to === "closed_lost") {
    await recordActivity(tx, actor, {
      ...base,
      metadata: {
        kind: "deal.closed_lost",
        reason: change.winLossReason ?? "Not recorded",
        competitorName: change.competitorName,
        lostAtStage: deal.stage,
      },
    });
  }
  if (closing) {
    await resolvePendingFollowUps(tx, actor, { dealId: deal.id }, {
      status: "cancelled",
      summary: change.to === "closed_won" ? "Deal won." : "Deal lost.",
    });
  }
}

export async function moveDealStage(
  context: WorkspaceContext,
  input: z.output<typeof moveDealStageInput>,
): Promise<{ version: number }> {
  return withTransaction(async (tx) => {
    const deal = await lockDeal(tx, context.workspaceId, input.id);
    // Two reps dragging the same card: the row lock serialises them and the
    // second arrives with a version the first has already advanced.
    if (deal.version !== input.version) throw staleVersion("This deal");
    if (deal.stage === input.to) return { version: deal.version };

    assertDealTransition(deal.stage, input.to, {
      hasClientFacingEstimate: await hasClientFacingEstimate(tx, context.workspaceId, deal.id),
      winLossReason: input.winLossReason,
    });

    const actor = userActor(context);
    await applyDealStageChange(tx, actor, deal, {
      to: input.to,
      winLossReason: input.winLossReason,
      winLossNotes: input.winLossNotes,
      competitorName: input.competitorName,
      acceptedEstimateId: null,
    });

    if (input.to === "closed_won") {
      await scheduleFollowUp(tx, actor, {
        assignedToUserId: deal.ownerUserId ?? context.userId,
        dealId: deal.id,
        companyId: deal.companyId,
        type: "general_touchpoint",
        priority: 1,
        title: `Hand off to delivery: ${deal.title}`,
        dueAt: atWorkdayStart(addDays(new Date(), 1)),
      });
    }
    return { version: deal.version + 1 };
  });
}

export async function updateDeal(
  context: WorkspaceContext,
  input: z.output<typeof updateDealInput>,
): Promise<void> {
  await withTransaction(async (tx) => {
    const deal = await lockDeal(tx, context.workspaceId, input.id);
    if (deal.version !== input.version) throw staleVersion("This deal");
    if (isClosedStage(deal.stage)) {
      throw new DomainException("INVALID_STATE_TRANSITION", "Reopen the deal before editing it.");
    }

    await tx
      .update(deals)
      .set({
        title: input.title,
        oneTimeValueCents: input.oneTimeValueCents,
        monthlyRetainerCents: input.monthlyRetainerCents,
        retainerMonths: input.retainerMonths,
        probabilityBps: input.probabilityBps,
        expectedCloseDate: input.expectedCloseDate,
        version: deal.version + 1,
      })
      .where(eq(deals.id, deal.id));

    const valueChanged =
      deal.oneTimeValueCents !== input.oneTimeValueCents ||
      deal.monthlyRetainerCents !== input.monthlyRetainerCents ||
      deal.retainerMonths !== input.retainerMonths;
    if (valueChanged) {
      await recordActivity(tx, userActor(context), {
        entityType: "deal",
        entityId: deal.id,
        companyId: deal.companyId,
        dealId: deal.id,
        metadata: {
          kind: "deal.value_changed",
          previous: {
            oneTimeValueCents: deal.oneTimeValueCents,
            monthlyRetainerCents: deal.monthlyRetainerCents,
            retainerMonths: deal.retainerMonths,
          },
          next: {
            oneTimeValueCents: input.oneTimeValueCents,
            monthlyRetainerCents: input.monthlyRetainerCents,
            retainerMonths: input.retainerMonths,
          },
          cause: "manual",
        },
      });
    }
  });
}
