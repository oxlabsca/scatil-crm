import "server-only";

import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { z } from "zod";

import { db, withTransaction, type DbExecutor } from "@/db";
import {
  companies,
  contacts,
  deals,
  estimateLineItems,
  estimates,
  organizations,
  users,
  type BillingUnit,
  type Estimate,
  type EstimateStatus,
  type PricingModel,
  type ScopeCategory,
} from "@/db/schema";
import { applyBps, computeEstimateTotals, lineSubtotalCents, type EstimateTotals } from "@/domain/money";
import { can } from "@/domain/permissions";
import { DomainException, notFound, staleVersion } from "@/domain/result";
import type { estimatePayload } from "@/domain/schemas";
import {
  assertEstimateTransition,
  CLIENT_ACTIONABLE_ESTIMATE_STATUSES,
  EDITABLE_ESTIMATE_STATUSES,
  effectiveEstimateStatus,
  isClosedStage,
  REVISABLE_ESTIMATE_STATUSES,
} from "@/domain/state-machines";
import { addDays, atWorkdayStart, toIsoDate } from "@/lib/dates";
import { escapeLike } from "@/lib/normalize";
import type { WorkspaceContext } from "@/lib/tenant-guard";
import { generateShareToken, hashShareToken } from "@/lib/tokens";

import { clientActor, recordActivity, systemActor, userActor } from "./activities";
import { applyDealStageChange, lockDeal } from "./deals";
import { resolvePendingFollowUps, scheduleFollowUp } from "./follow-ups";

type Payload = z.output<typeof estimatePayload>;

const DEFAULT_VALIDITY_DAYS = 30;

// --- Read models -------------------------------------------------------------

export interface EstimateRow {
  id: string;
  estimateNumber: string;
  versionNumber: number;
  title: string;
  status: EstimateStatus;
  companyName: string;
  dealId: string;
  dealTitle: string;
  pricingModel: PricingModel;
  totalOneTimeCents: number;
  totalMrrCents: number;
  totalContractValueCents: number;
  currency: string;
  validUntil: string | null;
  sentAt: Date | null;
  viewCount: number;
  createdByName: string;
  updatedAt: Date;
}

export async function listEstimates(
  context: WorkspaceContext,
  filters: { statuses: readonly EstimateStatus[]; query: string },
): Promise<EstimateRow[]> {
  const pattern = `%${escapeLike(filters.query)}%`;
  const today = toIsoDate(new Date());
  const rows = await db
    .select({
      id: estimates.id,
      estimateNumber: estimates.estimateNumber,
      versionNumber: estimates.versionNumber,
      title: estimates.title,
      status: estimates.status,
      companyName: companies.name,
      dealId: estimates.dealId,
      dealTitle: deals.title,
      pricingModel: estimates.pricingModel,
      totalOneTimeCents: estimates.totalOneTimeCents,
      totalMrrCents: estimates.totalMrrCents,
      totalContractValueCents: estimates.totalContractValueCents,
      currency: estimates.currency,
      validUntil: estimates.validUntil,
      sentAt: estimates.sentAt,
      viewCount: estimates.viewCount,
      createdByName: users.name,
      updatedAt: estimates.updatedAt,
    })
    .from(estimates)
    .innerJoin(companies, eq(companies.id, estimates.companyId))
    .innerJoin(deals, eq(deals.id, estimates.dealId))
    .innerJoin(users, eq(users.id, estimates.createdByUserId))
    .where(
      and(
        eq(estimates.workspaceId, context.workspaceId),
        // The list shows the head of each proposal; history lives on its page.
        eq(estimates.isLatestVersion, true),
        filters.query !== ""
          ? or(
              ilike(estimates.title, pattern),
              ilike(estimates.estimateNumber, pattern),
              ilike(companies.name, pattern),
            )
          : undefined,
      ),
    )
    .orderBy(desc(estimates.updatedAt), desc(estimates.id))
    .limit(300);

  // Expiry is applied before filtering so "Expired" matches what the badge shows.
  const resolved = rows.map((row) => ({
    ...row,
    status: effectiveEstimateStatus(row.status, row.validUntil, today),
  }));
  return filters.statuses.length > 0
    ? resolved.filter((row) => filters.statuses.includes(row.status))
    : resolved;
}

export interface EstimateLineView {
  id: string;
  category: ScopeCategory;
  title: string;
  description: string | null;
  billingUnit: BillingUnit;
  isRecurring: boolean;
  quantityHundredths: number;
  unitPriceCents: number;
  /** Null when the viewer's role may not see internal cost. */
  internalUnitCostCents: number | null;
  lineSubtotalCents: number;
  optionalItem: boolean;
  isSelected: boolean;
  sortOrder: number;
}

export interface EstimateVersionSummary {
  id: string;
  versionNumber: number;
  status: EstimateStatus;
  isLatestVersion: boolean;
  totalContractValueCents: number;
  createdAt: Date;
  sentAt: Date | null;
}

export interface EstimateDetail {
  estimate: Omit<Estimate, "estimatedInternalCostCents" | "publicTokenHash" | "clientSignerIp"> & {
    estimatedInternalCostCents: number | null;
  };
  effectiveStatus: EstimateStatus;
  companyName: string;
  dealTitle: string;
  dealStage: string;
  createdByName: string;
  recipient: { name: string; email: string | null } | null;
  lines: EstimateLineView[];
  totals: EstimateTotals;
  /** Null when the viewer's role may not see margin. */
  grossMarginBps: number | null;
  versions: EstimateVersionSummary[];
  canViewCost: boolean;
}

async function loadLines(executor: DbExecutor, workspaceId: string, estimateId: string) {
  return executor
    .select()
    .from(estimateLineItems)
    .where(and(eq(estimateLineItems.workspaceId, workspaceId), eq(estimateLineItems.estimateId, estimateId)))
    .orderBy(asc(estimateLineItems.sortOrder), asc(estimateLineItems.id));
}

export async function getEstimateDetail(
  context: WorkspaceContext,
  id: string,
): Promise<EstimateDetail | null> {
  const [row] = await db
    .select({
      estimate: estimates,
      companyName: companies.name,
      dealTitle: deals.title,
      dealStage: deals.stage,
      createdByName: users.name,
      contactFirstName: contacts.firstName,
      contactLastName: contacts.lastName,
      contactEmail: contacts.email,
    })
    .from(estimates)
    .innerJoin(companies, eq(companies.id, estimates.companyId))
    .innerJoin(deals, eq(deals.id, estimates.dealId))
    .innerJoin(users, eq(users.id, estimates.createdByUserId))
    .leftJoin(contacts, eq(contacts.id, deals.primaryContactId))
    .where(and(eq(estimates.workspaceId, context.workspaceId), eq(estimates.id, id)))
    .limit(1);
  if (!row) return null;

  const [lineRows, versions] = await Promise.all([
    loadLines(db, context.workspaceId, id),
    db
      .select({
        id: estimates.id,
        versionNumber: estimates.versionNumber,
        status: estimates.status,
        isLatestVersion: estimates.isLatestVersion,
        totalContractValueCents: estimates.totalContractValueCents,
        createdAt: estimates.createdAt,
        sentAt: estimates.sentAt,
      })
      .from(estimates)
      .where(
        and(
          eq(estimates.workspaceId, context.workspaceId),
          eq(estimates.estimateNumber, row.estimate.estimateNumber),
        ),
      )
      .orderBy(desc(estimates.versionNumber)),
  ]);

  const canViewCost = can(context.role, "estimates.viewCost");
  const totals = computeEstimateTotals(lineRows, row.estimate);
  const { publicTokenHash: _hash, clientSignerIp: _ip, estimatedInternalCostCents, ...safe } = row.estimate;

  return {
    // Cost is removed here, on the server, for roles that may not see it. A
    // read-only seat never receives the figures, hidden or otherwise.
    estimate: { ...safe, estimatedInternalCostCents: canViewCost ? estimatedInternalCostCents : null },
    effectiveStatus: effectiveEstimateStatus(row.estimate.status, row.estimate.validUntil, toIsoDate(new Date())),
    companyName: row.companyName,
    dealTitle: row.dealTitle,
    dealStage: row.dealStage,
    createdByName: row.createdByName,
    recipient:
      row.contactFirstName === null
        ? null
        : {
            name: [row.contactFirstName, row.contactLastName].filter(Boolean).join(" "),
            email: row.contactEmail,
          },
    lines: lineRows.map((line) => ({
      id: line.id,
      category: line.category,
      title: line.title,
      description: line.description,
      billingUnit: line.billingUnit,
      isRecurring: line.isRecurring,
      quantityHundredths: line.quantityHundredths,
      unitPriceCents: line.unitPriceCents,
      internalUnitCostCents: canViewCost ? line.internalUnitCostCents : null,
      lineSubtotalCents: line.lineSubtotalCents,
      optionalItem: line.optionalItem,
      isSelected: line.isSelected,
      sortOrder: line.sortOrder,
    })),
    totals: canViewCost ? totals : { ...totals, estimatedInternalCostCents: 0, grossMarginBps: null },
    grossMarginBps: canViewCost ? totals.grossMarginBps : null,
    versions,
    canViewCost,
  };
}

// --- Writes ------------------------------------------------------------------

function headerFromPayload(payload: Payload, totals: EstimateTotals) {
  return {
    title: payload.title,
    executiveSummary: payload.executiveSummary,
    assumptionsAndExclusions: payload.assumptionsAndExclusions,
    pricingModel: payload.pricingModel,
    discountBps: payload.discountBps,
    taxBps: payload.taxBps,
    contractMonths: payload.contractMonths,
    validUntil: payload.validUntil,
    oneTimeSubtotalCents: totals.oneTimeSubtotalCents,
    mrrSubtotalCents: totals.mrrSubtotalCents,
    totalOneTimeCents: totals.totalOneTimeCents,
    totalMrrCents: totals.totalMrrCents,
    totalContractValueCents: totals.totalContractValueCents,
    estimatedInternalCostCents: totals.estimatedInternalCostCents,
  };
}

async function insertLines(
  tx: DbExecutor,
  workspaceId: string,
  estimateId: string,
  lines: Payload["lines"],
): Promise<void> {
  await tx.insert(estimateLineItems).values(
    lines.map((line, index) => ({
      workspaceId,
      estimateId,
      category: line.category,
      title: line.title,
      description: line.description,
      billingUnit: line.billingUnit,
      isRecurring: line.isRecurring,
      quantityHundredths: line.quantityHundredths,
      unitPriceCents: line.unitPriceCents,
      internalUnitCostCents: line.internalUnitCostCents,
      // Recomputed on the server from quantity and rate; a client-supplied
      // subtotal is never trusted, and the SQL identity re-checks this value.
      lineSubtotalCents: lineSubtotalCents(line.quantityHundredths, line.unitPriceCents),
      optionalItem: line.optionalItem,
      isSelected: line.isSelected,
      sortOrder: index,
    })),
  );
}

/**
 * A viewer without cost access submits zeros for internal cost. Saving those
 * would erase the real figures, so their edits keep the stored cost of each
 * line that still exists (matched by position) and price new lines at zero.
 */
function preserveHiddenCosts(
  lines: Payload["lines"],
  existing: readonly { internalUnitCostCents: number }[],
): Payload["lines"] {
  return lines.map((line, index) => ({
    ...line,
    internalUnitCostCents: existing[index]?.internalUnitCostCents ?? 0,
  }));
}

async function nextEstimateNumber(tx: DbExecutor, workspaceId: string, year: number): Promise<string> {
  // Serialises numbering per workspace for the life of this transaction, so
  // two estimates created at once cannot be handed the same number.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`estimate-number:${workspaceId}`}, 0))`);
  const prefix = `EST-${year}-`;
  const [row] = await tx
    .select({ last: sql<number>`coalesce(max(substring(${estimates.estimateNumber} from 10)::int), 0)` })
    .from(estimates)
    .where(and(eq(estimates.workspaceId, workspaceId), ilike(estimates.estimateNumber, `${prefix}%`)));
  return `${prefix}${String((row?.last ?? 0) + 1).padStart(4, "0")}`;
}

export async function createEstimate(
  context: WorkspaceContext,
  input: { dealId: string; idempotencyKey: string; payload: Payload },
): Promise<{ id: string }> {
  return withTransaction(async (tx) => {
    // A retried submit (double click, network replay) resolves to the estimate
    // the first attempt created.
    const [replay] = await tx
      .select({ id: estimates.id })
      .from(estimates)
      .where(and(eq(estimates.workspaceId, context.workspaceId), eq(estimates.idempotencyKey, input.idempotencyKey)))
      .limit(1);
    if (replay) return replay;

    const deal = await lockDeal(tx, context.workspaceId, input.dealId);
    if (deal.stage === "closed_lost") {
      throw new DomainException("INVALID_STATE_TRANSITION", "This deal is closed lost. Reopen it to draft an estimate.");
    }

    const totals = computeEstimateTotals(input.payload.lines, input.payload);
    const estimateNumber = await nextEstimateNumber(tx, context.workspaceId, new Date().getUTCFullYear());
    const [estimate] = await tx
      .insert(estimates)
      .values({
        workspaceId: context.workspaceId,
        dealId: deal.id,
        companyId: deal.companyId,
        createdByUserId: context.userId,
        estimateNumber,
        versionNumber: 1,
        currency: context.workspace.defaultCurrency,
        idempotencyKey: input.idempotencyKey,
        ...headerFromPayload(input.payload, totals),
      })
      .returning({ id: estimates.id });
    if (!estimate) throw new Error("estimate insert returned no row");

    await insertLines(tx, context.workspaceId, estimate.id, input.payload.lines);
    await recordActivity(tx, userActor(context), {
      entityType: "estimate",
      entityId: estimate.id,
      companyId: deal.companyId,
      dealId: deal.id,
      metadata: { kind: "estimate.created", pricingModel: input.payload.pricingModel, estimateNumber, versionNumber: 1 },
    });
    return estimate;
  });
}

async function lockEstimate(tx: DbExecutor, workspaceId: string, id: string, expectedVersion: number) {
  const [estimate] = await tx
    .select()
    .from(estimates)
    .where(and(eq(estimates.workspaceId, workspaceId), eq(estimates.id, id)))
    .for("update");
  if (!estimate) throw notFound("Estimate");
  if (estimate.version !== expectedVersion) throw staleVersion("This estimate");
  return estimate;
}

const refOf = (estimate: Pick<Estimate, "estimateNumber" | "versionNumber">) => ({
  estimateNumber: estimate.estimateNumber,
  versionNumber: estimate.versionNumber,
});

export async function saveEstimateDraft(
  context: WorkspaceContext,
  input: { id: string; version: number; payload: Payload },
): Promise<{ version: number }> {
  return withTransaction(async (tx) => {
    const estimate = await lockEstimate(tx, context.workspaceId, input.id, input.version);
    if (!EDITABLE_ESTIMATE_STATUSES.includes(estimate.status)) {
      throw new DomainException(
        "INVALID_STATE_TRANSITION",
        "This version has been sent and can no longer be edited. Create a revision instead.",
      );
    }

    const lines = can(context.role, "estimates.viewCost")
      ? input.payload.lines
      : preserveHiddenCosts(input.payload.lines, await loadLines(tx, context.workspaceId, estimate.id));
    const totals = computeEstimateTotals(lines, input.payload);

    await tx.delete(estimateLineItems).where(
      and(eq(estimateLineItems.workspaceId, context.workspaceId), eq(estimateLineItems.estimateId, estimate.id)),
    );
    await insertLines(tx, context.workspaceId, estimate.id, lines);
    await tx
      .update(estimates)
      .set({ ...headerFromPayload(input.payload, totals), version: estimate.version + 1 })
      .where(eq(estimates.id, estimate.id));
    return { version: estimate.version + 1 };
  });
}

export async function submitEstimateForReview(
  context: WorkspaceContext,
  input: { id: string; version: number },
): Promise<void> {
  await withTransaction(async (tx) => {
    const estimate = await lockEstimate(tx, context.workspaceId, input.id, input.version);
    assertEstimateTransition(estimate.status, "internal_review");
    const totals = computeEstimateTotals(await loadLines(tx, context.workspaceId, estimate.id), estimate);
    await tx
      .update(estimates)
      .set({ status: "internal_review", version: estimate.version + 1 })
      .where(eq(estimates.id, estimate.id));
    await recordActivity(tx, userActor(context), {
      entityType: "estimate",
      entityId: estimate.id,
      companyId: estimate.companyId,
      dealId: estimate.dealId,
      metadata: {
        kind: "estimate.submitted_for_review",
        totalContractValueCents: totals.totalContractValueCents,
        grossMarginBps: totals.grossMarginBps ?? 0,
        ...refOf(estimate),
      },
    });
  });
}

export async function returnEstimateToDraft(
  context: WorkspaceContext,
  input: { id: string; version: number; comment: string | null },
): Promise<void> {
  await withTransaction(async (tx) => {
    const estimate = await lockEstimate(tx, context.workspaceId, input.id, input.version);
    assertEstimateTransition(estimate.status, "draft");
    await tx
      .update(estimates)
      .set({ status: "draft", version: estimate.version + 1 })
      .where(eq(estimates.id, estimate.id));
    if (input.comment !== null) {
      await recordActivity(tx, userActor(context), {
        entityType: "estimate",
        entityId: estimate.id,
        companyId: estimate.companyId,
        dealId: estimate.dealId,
        metadata: { kind: "note.added", body: `Changes requested: ${input.comment}` },
      });
    }
  });
}

export interface SentEstimate {
  token: string;
  estimateNumber: string;
  versionNumber: number;
  title: string;
  companyName: string;
  validUntil: string;
  totalContractValueCents: number;
  currency: string;
}

/**
 * Approves and sends a version. From this commit on the row is the permanent
 * record of what was offered: the guard trigger in drizzle/0002 rejects any
 * later change to its commercial columns or line items.
 */
export async function sendEstimate(
  context: WorkspaceContext,
  input: { id: string; version: number; recipientEmail: string | null },
): Promise<SentEstimate> {
  return withTransaction(async (tx) => {
    const estimate = await lockEstimate(tx, context.workspaceId, input.id, input.version);
    assertEstimateTransition(estimate.status, "sent");
    if (!estimate.isLatestVersion) {
      throw new DomainException("INVALID_STATE_TRANSITION", "Only the latest version can be sent.");
    }

    const deal = await lockDeal(tx, context.workspaceId, estimate.dealId);
    if (isClosedStage(deal.stage)) {
      throw new DomainException("INVALID_STATE_TRANSITION", "This deal is closed. Reopen it before sending a proposal.");
    }

    const lines = await loadLines(tx, context.workspaceId, estimate.id);
    if (lines.length === 0) {
      throw new DomainException("VALIDATION_ERROR", "Add at least one line item before sending.");
    }
    const totals = computeEstimateTotals(lines, estimate);
    if (totals.totalContractValueCents !== estimate.totalContractValueCents) {
      throw new Error(`stored totals of estimate ${estimate.id} disagree with its line items`);
    }

    const now = new Date();
    const actor = userActor(context);
    const share = generateShareToken();
    const validUntil = estimate.validUntil ?? toIsoDate(addDays(now, DEFAULT_VALIDITY_DAYS));
    if (validUntil < toIsoDate(now)) {
      throw new DomainException("VALIDATION_ERROR", "The valid-until date has already passed.", {
        validUntil: ["Choose a future date"],
      });
    }

    await tx
      .update(estimates)
      .set({
        status: "sent",
        approvedByUserId: context.userId,
        sentAt: now,
        validUntil,
        publicTokenHash: share.hash,
        publicTokenHint: share.hint,
        version: estimate.version + 1,
      })
      .where(eq(estimates.id, estimate.id));

    await recordActivity(tx, actor, {
      entityType: "estimate",
      entityId: estimate.id,
      companyId: estimate.companyId,
      dealId: estimate.dealId,
      metadata: {
        kind: "estimate.sent",
        recipientEmail: input.recipientEmail ?? "link shared manually",
        totalOneTimeCents: totals.totalOneTimeCents,
        totalMrrCents: totals.totalMrrCents,
        contractMonths: estimate.contractMonths,
        totalContractValueCents: totals.totalContractValueCents,
        validUntil,
        ...refOf(estimate),
      },
    });

    // The deal's forecast value now follows the proposal. Pipeline figures are
    // pre-tax, so the deal takes discounted subtotals, not tax-inclusive totals.
    const nextValue = {
      oneTimeValueCents: totals.oneTimeSubtotalCents - totals.oneTimeDiscountCents,
      monthlyRetainerCents: totals.mrrSubtotalCents - totals.mrrDiscountCents,
      retainerMonths: estimate.contractMonths,
    };
    const previousValue = {
      oneTimeValueCents: deal.oneTimeValueCents,
      monthlyRetainerCents: deal.monthlyRetainerCents,
      retainerMonths: deal.retainerMonths,
    };
    const valueChanged =
      nextValue.oneTimeValueCents !== previousValue.oneTimeValueCents ||
      nextValue.monthlyRetainerCents !== previousValue.monthlyRetainerCents ||
      nextValue.retainerMonths !== previousValue.retainerMonths;
    if (valueChanged) {
      await tx
        .update(deals)
        .set({ ...nextValue, version: sql`${deals.version} + 1` })
        .where(eq(deals.id, deal.id));
      await recordActivity(tx, actor, {
        entityType: "deal",
        entityId: deal.id,
        companyId: deal.companyId,
        dealId: deal.id,
        metadata: { kind: "deal.value_changed", previous: previousValue, next: nextValue, cause: "estimate_sent" },
      });
    }
    if (deal.stage === "discovery" || deal.stage === "technical_scoping") {
      await applyDealStageChange(tx, actor, { ...deal, ...nextValue }, {
        to: "proposal_sent",
        winLossReason: null,
        winLossNotes: null,
        competitorName: null,
        acceptedEstimateId: null,
      });
    }

    await scheduleFollowUp(tx, actor, {
      assignedToUserId: deal.ownerUserId ?? context.userId,
      estimateId: estimate.id,
      dealId: deal.id,
      companyId: deal.companyId,
      type: "proposal_walkthrough",
      priority: 2,
      title: `Walk the client through ${estimate.estimateNumber} v${estimate.versionNumber}`,
      dueAt: atWorkdayStart(addDays(now, 3)),
    });

    const [company] = await tx
      .select({ name: companies.name })
      .from(companies)
      .where(eq(companies.id, estimate.companyId));
    return {
      token: share.token,
      estimateNumber: estimate.estimateNumber,
      versionNumber: estimate.versionNumber,
      title: estimate.title,
      companyName: company?.name ?? "",
      validUntil,
      totalContractValueCents: totals.totalContractValueCents,
      currency: estimate.currency,
    };
  });
}

/**
 * v(n) -> v(n+1), atomically.
 *
 * The source row is locked, flagged superseded and no longer latest, and a
 * draft copy is inserted with the next version number and a lineage pointer
 * back to it. The source's figures are not touched: they stay exactly as the
 * client saw them. If two people revise at once, the second insert violates
 * the one-latest-per-proposal unique index and its transaction rolls back.
 */
export async function createEstimateRevision(
  context: WorkspaceContext,
  input: { id: string; version: number; reason: string | null; idempotencyKey: string },
): Promise<{ id: string; versionNumber: number }> {
  return withTransaction(async (tx) => {
    const [replay] = await tx
      .select({ id: estimates.id, versionNumber: estimates.versionNumber })
      .from(estimates)
      .where(and(eq(estimates.workspaceId, context.workspaceId), eq(estimates.idempotencyKey, input.idempotencyKey)))
      .limit(1);
    if (replay) return replay;

    const source = await lockEstimate(tx, context.workspaceId, input.id, input.version);
    const today = toIsoDate(new Date());
    const status = effectiveEstimateStatus(source.status, source.validUntil, today);
    if (!source.isLatestVersion || !REVISABLE_ESTIMATE_STATUSES.includes(status)) {
      throw new DomainException(
        "INVALID_STATE_TRANSITION",
        source.status === "accepted_signed"
          ? "An accepted proposal cannot be revised. Create a new estimate for the change in scope."
          : "Only the latest sent version can be revised.",
      );
    }

    const actor = userActor(context);
    await tx
      .update(estimates)
      .set({ status: "superseded", isLatestVersion: false, version: source.version + 1 })
      .where(eq(estimates.id, source.id));

    const versionNumber = source.versionNumber + 1;
    const [revision] = await tx
      .insert(estimates)
      .values({
        workspaceId: context.workspaceId,
        dealId: source.dealId,
        companyId: source.companyId,
        createdByUserId: context.userId,
        estimateNumber: source.estimateNumber,
        versionNumber,
        rootEstimateId: source.rootEstimateId ?? source.id,
        previousVersionId: source.id,
        isLatestVersion: true,
        status: "draft",
        title: source.title,
        executiveSummary: source.executiveSummary,
        assumptionsAndExclusions: source.assumptionsAndExclusions,
        pricingModel: source.pricingModel,
        currency: source.currency,
        oneTimeSubtotalCents: source.oneTimeSubtotalCents,
        mrrSubtotalCents: source.mrrSubtotalCents,
        discountBps: source.discountBps,
        taxBps: source.taxBps,
        totalOneTimeCents: source.totalOneTimeCents,
        totalMrrCents: source.totalMrrCents,
        contractMonths: source.contractMonths,
        totalContractValueCents: source.totalContractValueCents,
        estimatedInternalCostCents: source.estimatedInternalCostCents,
        validUntil: toIsoDate(addDays(new Date(), DEFAULT_VALIDITY_DAYS)),
        idempotencyKey: input.idempotencyKey,
      })
      .returning({ id: estimates.id });
    if (!revision) throw new Error("estimate revision insert returned no row");

    const sourceLines = await loadLines(tx, context.workspaceId, source.id);
    if (sourceLines.length > 0) {
      await tx.insert(estimateLineItems).values(
        sourceLines.map((line) => ({
          workspaceId: context.workspaceId,
          estimateId: revision.id,
          category: line.category,
          title: line.title,
          description: line.description,
          billingUnit: line.billingUnit,
          isRecurring: line.isRecurring,
          quantityHundredths: line.quantityHundredths,
          unitPriceCents: line.unitPriceCents,
          internalUnitCostCents: line.internalUnitCostCents,
          lineSubtotalCents: line.lineSubtotalCents,
          optionalItem: line.optionalItem,
          isSelected: line.isSelected,
          sortOrder: line.sortOrder,
        })),
      );
    }

    const rollup = { companyId: source.companyId, dealId: source.dealId };
    await recordActivity(tx, actor, {
      entityType: "estimate",
      entityId: source.id,
      ...rollup,
      metadata: { kind: "estimate.superseded", supersededByEstimateId: revision.id, ...refOf(source) },
    });
    await recordActivity(tx, actor, {
      entityType: "estimate",
      entityId: revision.id,
      ...rollup,
      metadata: {
        kind: "estimate.version_created",
        previousVersionId: source.id,
        previousTotalContractValueCents: source.totalContractValueCents,
        reason: input.reason,
        estimateNumber: source.estimateNumber,
        versionNumber,
      },
    });
    await resolvePendingFollowUps(tx, actor, { estimateId: source.id }, {
      status: "cancelled",
      summary: `Superseded by v${versionNumber}.`,
    });
    return { id: revision.id, versionNumber };
  });
}

// --- Public client portal ----------------------------------------------------

export interface PublicEstimateLine {
  id: string;
  category: ScopeCategory;
  title: string;
  description: string | null;
  billingUnit: BillingUnit;
  isRecurring: boolean;
  quantityHundredths: number;
  unitPriceCents: number;
  lineSubtotalCents: number;
  optionalItem: boolean;
  isSelected: boolean;
}

export interface PublicEstimate {
  id: string;
  workspaceId: string;
  agencyName: string;
  companyName: string;
  estimateNumber: string;
  versionNumber: number;
  title: string;
  executiveSummary: string | null;
  assumptionsAndExclusions: string | null;
  status: EstimateStatus;
  pricingModel: PricingModel;
  currency: string;
  discountBps: number;
  taxBps: number;
  contractMonths: number;
  validUntil: string | null;
  sentAt: Date | null;
  decidedAt: Date | null;
  clientSignerName: string | null;
  lines: PublicEstimateLine[];
  totals: Omit<EstimateTotals, "estimatedInternalCostCents" | "grossMarginBps">;
}

/**
 * The only read path the public portal and public PDF use. It selects
 * client-safe columns explicitly: internal cost, margin, staff identities and
 * other versions are never loaded, so they cannot leak through a template.
 */
export async function getPublicEstimate(token: string): Promise<PublicEstimate | null> {
  const [row] = await db
    .select({
      id: estimates.id,
      workspaceId: estimates.workspaceId,
      agencyName: organizations.name,
      companyName: companies.name,
      estimateNumber: estimates.estimateNumber,
      versionNumber: estimates.versionNumber,
      title: estimates.title,
      executiveSummary: estimates.executiveSummary,
      assumptionsAndExclusions: estimates.assumptionsAndExclusions,
      status: estimates.status,
      pricingModel: estimates.pricingModel,
      currency: estimates.currency,
      discountBps: estimates.discountBps,
      taxBps: estimates.taxBps,
      contractMonths: estimates.contractMonths,
      validUntil: estimates.validUntil,
      sentAt: estimates.sentAt,
      decidedAt: estimates.decidedAt,
      clientSignerName: estimates.clientSignerName,
    })
    .from(estimates)
    .innerJoin(organizations, eq(organizations.id, estimates.workspaceId))
    .innerJoin(companies, eq(companies.id, estimates.companyId))
    .where(eq(estimates.publicTokenHash, hashShareToken(token)))
    .limit(1);
  if (!row) return null;

  const lines = await db
    .select({
      id: estimateLineItems.id,
      category: estimateLineItems.category,
      title: estimateLineItems.title,
      description: estimateLineItems.description,
      billingUnit: estimateLineItems.billingUnit,
      isRecurring: estimateLineItems.isRecurring,
      quantityHundredths: estimateLineItems.quantityHundredths,
      unitPriceCents: estimateLineItems.unitPriceCents,
      lineSubtotalCents: estimateLineItems.lineSubtotalCents,
      optionalItem: estimateLineItems.optionalItem,
      isSelected: estimateLineItems.isSelected,
    })
    .from(estimateLineItems)
    .where(eq(estimateLineItems.estimateId, row.id))
    .orderBy(asc(estimateLineItems.sortOrder), asc(estimateLineItems.id));

  const { estimatedInternalCostCents: _cost, grossMarginBps: _margin, ...totals } = computeEstimateTotals(
    lines.map((line) => ({ ...line, internalUnitCostCents: 0 })),
    row,
  );
  return {
    ...row,
    status: effectiveEstimateStatus(row.status, row.validUntil, toIsoDate(new Date())),
    lines,
    totals,
  };
}

async function lockEstimateByToken(tx: DbExecutor, token: string) {
  const [estimate] = await tx
    .select()
    .from(estimates)
    .where(eq(estimates.publicTokenHash, hashShareToken(token)))
    .for("update");
  if (!estimate) throw notFound("This proposal");
  return estimate;
}

/**
 * Counts a client view at most once per 30 minutes per proposal, and moves
 * Sent -> Client viewed on the first one. Returns false when nothing was
 * recorded (throttled, or the proposal is no longer open).
 */
export async function recordEstimateView(token: string): Promise<boolean> {
  return withTransaction(async (tx) => {
    const estimate = await lockEstimateByToken(tx, token);
    const now = new Date();
    const open = CLIENT_ACTIONABLE_ESTIMATE_STATUSES.includes(
      effectiveEstimateStatus(estimate.status, estimate.validUntil, toIsoDate(now)),
    );
    const throttled =
      estimate.lastViewedAt !== null && now.getTime() - estimate.lastViewedAt.getTime() < 30 * 60_000;
    if (!open || throttled) return false;

    const isFirstView = estimate.firstViewedAt === null;
    const viewCount = estimate.viewCount + 1;
    await tx
      .update(estimates)
      .set({
        status: "client_viewed",
        firstViewedAt: estimate.firstViewedAt ?? now,
        lastViewedAt: now,
        viewCount,
        version: estimate.version + 1,
      })
      .where(eq(estimates.id, estimate.id));
    await recordActivity(tx, clientActor(estimate.workspaceId, "Client"), {
      entityType: "estimate",
      entityId: estimate.id,
      companyId: estimate.companyId,
      dealId: estimate.dealId,
      metadata: { kind: "estimate.client_viewed", viewCount, isFirstView, ...refOf(estimate) },
    });
    return true;
  });
}

export async function acceptEstimate(input: {
  token: string;
  signerName: string;
  signerEmail: string;
  signerIp: string | null;
}): Promise<{ alreadyAccepted: boolean }> {
  return withTransaction(async (tx) => {
    const estimate = await lockEstimateByToken(tx, input.token);

    // Idempotent replay: the same signer submitting again (double click, a
    // retry after a dropped response) gets success, not an error and not a
    // second set of side effects.
    if (estimate.status === "accepted_signed") {
      if (estimate.clientSignerEmail === input.signerEmail) return { alreadyAccepted: true };
      throw new DomainException("INVALID_STATE_TRANSITION", "This proposal has already been accepted.");
    }
    const now = new Date();
    const status = effectiveEstimateStatus(estimate.status, estimate.validUntil, toIsoDate(now));
    if (status === "expired") {
      throw new DomainException("INVALID_STATE_TRANSITION", "This proposal has expired. Ask for an updated version.");
    }
    if (!estimate.isLatestVersion || !CLIENT_ACTIONABLE_ESTIMATE_STATUSES.includes(status)) {
      throw new DomainException("INVALID_STATE_TRANSITION", "This proposal is no longer open for acceptance.");
    }

    await tx
      .update(estimates)
      .set({
        status: "accepted_signed",
        decidedAt: now,
        clientSignerName: input.signerName,
        clientSignerEmail: input.signerEmail,
        clientSignerIp: input.signerIp,
        version: estimate.version + 1,
      })
      .where(eq(estimates.id, estimate.id));

    const client = clientActor(estimate.workspaceId, input.signerName);
    await recordActivity(tx, client, {
      entityType: "estimate",
      entityId: estimate.id,
      companyId: estimate.companyId,
      dealId: estimate.dealId,
      metadata: {
        kind: "estimate.accepted_signed",
        signerName: input.signerName,
        signerEmail: input.signerEmail,
        totalContractValueCents: estimate.totalContractValueCents,
        ...refOf(estimate),
      },
    });

    // Acceptance wins the deal. The signed figures become the deal's booked
    // value, whatever a rep had typed on the card in the meantime.
    const system = systemActor(estimate.workspaceId);
    const deal = await lockDeal(tx, estimate.workspaceId, estimate.dealId);
    const signedValue = {
      oneTimeValueCents: estimate.oneTimeSubtotalCents - applyBps(estimate.oneTimeSubtotalCents, estimate.discountBps),
      monthlyRetainerCents: estimate.mrrSubtotalCents - applyBps(estimate.mrrSubtotalCents, estimate.discountBps),
      retainerMonths: estimate.contractMonths,
    };
    await tx
      .update(deals)
      .set({ ...signedValue, version: sql`${deals.version} + 1` })
      .where(eq(deals.id, deal.id));
    if (deal.stage !== "closed_won") {
      await applyDealStageChange(tx, system, { ...deal, ...signedValue }, {
        to: "closed_won",
        winLossReason: "Proposal accepted by client",
        winLossNotes: `${estimate.estimateNumber} v${estimate.versionNumber} accepted by ${input.signerName}.`,
        competitorName: null,
        acceptedEstimateId: estimate.id,
      });
    }
    await resolvePendingFollowUps(tx, system, { estimateId: estimate.id }, {
      status: "completed",
      summary: "Proposal accepted.",
    });
    if (deal.ownerUserId !== null) {
      await scheduleFollowUp(tx, system, {
        assignedToUserId: deal.ownerUserId,
        dealId: deal.id,
        companyId: deal.companyId,
        type: "general_touchpoint",
        priority: 1,
        title: `Hand off to delivery: ${deal.title}`,
        contextBrief: `${input.signerName} accepted ${estimate.estimateNumber} v${estimate.versionNumber}.`,
        dueAt: now,
      });
    }
    return { alreadyAccepted: false };
  });
}

export async function respondToEstimate(input: {
  token: string;
  note: string;
  decline: boolean;
}): Promise<void> {
  await withTransaction(async (tx) => {
    const estimate = await lockEstimateByToken(tx, input.token);
    const now = new Date();
    const status = effectiveEstimateStatus(estimate.status, estimate.validUntil, toIsoDate(now));
    const target: EstimateStatus = input.decline ? "declined" : "revision_requested";
    // Replay of the same response is a no-op.
    if (estimate.status === target && estimate.clientDecisionNote === input.note) return;
    if (!estimate.isLatestVersion || !CLIENT_ACTIONABLE_ESTIMATE_STATUSES.includes(status)) {
      throw new DomainException("INVALID_STATE_TRANSITION", "This proposal is no longer open for changes.");
    }

    await tx
      .update(estimates)
      .set({ status: target, decidedAt: now, clientDecisionNote: input.note, version: estimate.version + 1 })
      .where(eq(estimates.id, estimate.id));
    await recordActivity(tx, clientActor(estimate.workspaceId, "Client"), {
      entityType: "estimate",
      entityId: estimate.id,
      companyId: estimate.companyId,
      dealId: estimate.dealId,
      metadata: input.decline
        ? { kind: "estimate.declined", note: input.note, ...refOf(estimate) }
        : { kind: "estimate.revision_requested", note: input.note, ...refOf(estimate) },
    });

    const system = systemActor(estimate.workspaceId);
    const [deal] = await tx
      .select({ ownerUserId: deals.ownerUserId })
      .from(deals)
      .where(eq(deals.id, estimate.dealId));
    await resolvePendingFollowUps(tx, system, { estimateId: estimate.id }, {
      status: "cancelled",
      summary: input.decline ? "Client declined." : "Client requested a revision.",
    });
    await scheduleFollowUp(tx, system, {
      assignedToUserId: deal?.ownerUserId ?? estimate.createdByUserId,
      estimateId: estimate.id,
      dealId: estimate.dealId,
      companyId: estimate.companyId,
      type: input.decline ? "general_touchpoint" : "contract_redline",
      priority: 1,
      title: input.decline
        ? `${estimate.estimateNumber} declined: decide next step`
        : `Revise ${estimate.estimateNumber}: client requested changes`,
      contextBrief: input.note,
      dueAt: now,
    });
  });
}

// --- Daily cron --------------------------------------------------------------

/**
 * Writes the `expired` status that reads already infer from valid_until. One
 * statement, safe to run any number of times.
 */
export async function materializeExpiredEstimates(): Promise<number> {
  const expired = await db
    .update(estimates)
    .set({ status: "expired", version: sql`${estimates.version} + 1` })
    .where(
      and(
        inArray(estimates.status, ["sent", "client_viewed", "revision_requested"]),
        sql`${estimates.validUntil} < current_date`,
      ),
    )
    .returning({
      id: estimates.id,
      workspaceId: estimates.workspaceId,
      companyId: estimates.companyId,
      dealId: estimates.dealId,
      estimateNumber: estimates.estimateNumber,
      versionNumber: estimates.versionNumber,
      validUntil: estimates.validUntil,
    });
  for (const estimate of expired) {
    await recordActivity(db, systemActor(estimate.workspaceId), {
      entityType: "estimate",
      entityId: estimate.id,
      companyId: estimate.companyId,
      dealId: estimate.dealId,
      metadata: {
        kind: "estimate.expired",
        validUntil: estimate.validUntil ?? "",
        estimateNumber: estimate.estimateNumber,
        versionNumber: estimate.versionNumber,
      },
    });
  }
  return expired.length;
}
