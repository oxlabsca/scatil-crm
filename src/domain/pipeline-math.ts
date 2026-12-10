import type { DealStage } from "@/db/schema";

import { applyBps } from "./money";
import { isClosedStage, OPEN_DEAL_STAGES } from "./state-machines";

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

export interface DealValue {
  oneTimeValueCents: number;
  monthlyRetainerCents: number;
  retainerMonths: number;
}

/** Everything the contract is worth over its full term. */
export function totalContractValueCents(deal: DealValue): number {
  return deal.oneTimeValueCents + deal.monthlyRetainerCents * deal.retainerMonths;
}

/**
 * The unit for every pipeline figure: one-time value plus at most twelve
 * months of retainer. Capping at a year stops a 36-month retainer from
 * swamping fixed-bid work in the same chart.
 */
export function firstYearValueCents(deal: DealValue): number {
  return deal.oneTimeValueCents + deal.monthlyRetainerCents * Math.min(deal.retainerMonths, 12);
}

export const annualizedMrrCents = (monthlyRetainerCents: number): number => monthlyRetainerCents * 12;

export function weightedValueCents(deal: DealValue, probabilityBps: number): number {
  return applyBps(firstYearValueCents(deal), probabilityBps);
}

// --- Stale-deal decay --------------------------------------------------------

export const STALE_DECAY_HALF_LIFE_DAYS = 14;
export const STALE_DECAY_FLOOR_BPS = 2500;

export function idleDays(lastActivityAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - lastActivityAt.getTime()) / MS_PER_DAY));
}

export function isStaleDeal(
  stage: DealStage,
  lastActivityAt: Date,
  thresholdDays: number,
  now: Date,
): boolean {
  return !isClosedStage(stage) && idleDays(lastActivityAt, now) > thresholdDays;
}

/**
 * Confidence multiplier in basis points for a deal that has gone quiet.
 * 10000 until the threshold, then halves every STALE_DECAY_HALF_LIFE_DAYS,
 * never below the floor. Computed in fourteenths of a half-life with integer
 * math: each whole half-life is a right shift, and the remainder is linear
 * interpolation toward the next halving.
 */
export function staleDecayBps(idle: number, thresholdDays: number): number {
  const overdue = idle - thresholdDays;
  if (overdue <= 0) return 10_000;
  const halvings = Math.floor(overdue / STALE_DECAY_HALF_LIFE_DAYS);
  const remainder = overdue % STALE_DECAY_HALF_LIFE_DAYS;
  if (halvings >= 3) return STALE_DECAY_FLOOR_BPS;
  const upper = 10_000 >> halvings;
  const lower = upper >> 1;
  const value = upper - Math.round(((upper - lower) * remainder) / STALE_DECAY_HALF_LIFE_DAYS);
  return Math.max(STALE_DECAY_FLOOR_BPS, value);
}

export function riskAdjustedValueCents(
  deal: DealValue,
  probabilityBps: number,
  idle: number,
  thresholdDays: number,
): number {
  return applyBps(weightedValueCents(deal, probabilityBps), staleDecayBps(idle, thresholdDays));
}

// --- Pipeline rollup ---------------------------------------------------------

export interface PipelineDeal extends DealValue {
  stage: DealStage;
  probabilityBps: number;
  lastActivityAt: Date;
}

export interface StageRollup {
  stage: DealStage;
  dealCount: number;
  unweightedCents: number;
  weightedCents: number;
  riskAdjustedCents: number;
  mrrCents: number;
  staleCount: number;
}

export interface PipelineRollup {
  stages: StageRollup[];
  dealCount: number;
  unweightedCents: number;
  weightedCents: number;
  riskAdjustedCents: number;
  mrrCents: number;
  weightedMrrCents: number;
  staleCount: number;
}

/** Open deals only. Closed-won revenue is booked, not pipeline; closed-lost is gone. */
export function rollupPipeline(
  deals: readonly PipelineDeal[],
  staleThresholdDays: number,
  now: Date,
): PipelineRollup {
  const byStage = new Map<DealStage, StageRollup>(
    OPEN_DEAL_STAGES.map((stage) => [
      stage,
      { stage, dealCount: 0, unweightedCents: 0, weightedCents: 0, riskAdjustedCents: 0, mrrCents: 0, staleCount: 0 },
    ]),
  );
  let weightedMrrCents = 0;

  for (const deal of deals) {
    const bucket = byStage.get(deal.stage);
    if (!bucket) continue;
    const idle = idleDays(deal.lastActivityAt, now);
    bucket.dealCount += 1;
    bucket.unweightedCents += firstYearValueCents(deal);
    bucket.weightedCents += weightedValueCents(deal, deal.probabilityBps);
    bucket.riskAdjustedCents += riskAdjustedValueCents(deal, deal.probabilityBps, idle, staleThresholdDays);
    bucket.mrrCents += deal.monthlyRetainerCents;
    if (idle > staleThresholdDays) bucket.staleCount += 1;
    weightedMrrCents += applyBps(deal.monthlyRetainerCents, deal.probabilityBps);
  }

  const stages = [...byStage.values()];
  const sum = (pick: (stage: StageRollup) => number) => stages.reduce((total, stage) => total + pick(stage), 0);
  return {
    stages,
    dealCount: sum((s) => s.dealCount),
    unweightedCents: sum((s) => s.unweightedCents),
    weightedCents: sum((s) => s.weightedCents),
    riskAdjustedCents: sum((s) => s.riskAdjustedCents),
    mrrCents: sum((s) => s.mrrCents),
    weightedMrrCents,
    staleCount: sum((s) => s.staleCount),
  };
}

// --- Triage SLA --------------------------------------------------------------

export type SlaState = "met" | "on_track" | "due_soon" | "breached";

export interface SlaEvaluation {
  state: SlaState;
  /** Positive: hours remaining. Negative: hours overdue. Null once the SLA is met. */
  hoursRemaining: number | null;
}

/**
 * Evaluated from timestamps at render time. `due_soon` is the last quarter of
 * the window, measured against the workspace's SLA length.
 */
export function evaluateSla(
  slaDueAt: Date,
  firstContactedAt: Date | null,
  slaWindowHours: number,
  now: Date,
): SlaEvaluation {
  if (firstContactedAt !== null) return { state: "met", hoursRemaining: null };
  const remainingMs = slaDueAt.getTime() - now.getTime();
  const hoursRemaining = Math.trunc(remainingMs / MS_PER_HOUR);
  if (remainingMs < 0) return { state: "breached", hoursRemaining };
  const dueSoonWindowMs = (slaWindowHours * MS_PER_HOUR) / 4;
  return { state: remainingMs <= dueSoonWindowMs ? "due_soon" : "on_track", hoursRemaining };
}

export function slaDueAt(createdAt: Date, slaWindowHours: number): Date {
  return new Date(createdAt.getTime() + slaWindowHours * MS_PER_HOUR);
}

// --- Cashflow projection -----------------------------------------------------

export interface CashflowDeal extends DealValue {
  stage: DealStage;
  probabilityBps: number;
  expectedCloseDate: string | null;
  closedAt: Date | null;
}

export interface CashflowMonth {
  /** "2026-12" */
  month: string;
  wonFixedCents: number;
  wonRetainerCents: number;
  weightedFixedCents: number;
  weightedRetainerCents: number;
}

const monthKey = (year: number, monthIndex: number): string => {
  const date = new Date(Date.UTC(year, monthIndex, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};

/**
 * Projects recognised cash by calendar month. Won retainers bill monthly from
 * the month after close for their term; won fixed fees land the month after
 * close. Open deals are placed from their expected close month and weighted by
 * stage probability. Deals with no expected close date cannot be scheduled and
 * are left out.
 */
export function projectCashflow(
  deals: readonly CashflowDeal[],
  from: Date,
  months: number,
): CashflowMonth[] {
  const startYear = from.getUTCFullYear();
  const startMonth = from.getUTCMonth();
  const buckets: CashflowMonth[] = Array.from({ length: months }, (_, offset) => ({
    month: monthKey(startYear, startMonth + offset),
    wonFixedCents: 0,
    wonRetainerCents: 0,
    weightedFixedCents: 0,
    weightedRetainerCents: 0,
  }));
  const indexOf = (date: Date) =>
    (date.getUTCFullYear() - startYear) * 12 + (date.getUTCMonth() - startMonth);

  for (const deal of deals) {
    if (deal.stage === "closed_lost") continue;
    const won = deal.stage === "closed_won";
    const anchor = won ? deal.closedAt : deal.expectedCloseDate ? new Date(`${deal.expectedCloseDate}T00:00:00Z`) : null;
    if (anchor === null) continue;
    const firstBillingIndex = indexOf(anchor) + 1;

    const fixed = won ? deal.oneTimeValueCents : applyBps(deal.oneTimeValueCents, deal.probabilityBps);
    const fixedBucket = buckets[firstBillingIndex];
    if (fixedBucket) {
      if (won) fixedBucket.wonFixedCents += fixed;
      else fixedBucket.weightedFixedCents += fixed;
    }

    const monthly = won ? deal.monthlyRetainerCents : applyBps(deal.monthlyRetainerCents, deal.probabilityBps);
    for (let term = 0; term < deal.retainerMonths; term += 1) {
      const bucket = buckets[firstBillingIndex + term];
      if (!bucket) continue;
      if (won) bucket.wonRetainerCents += monthly;
      else bucket.weightedRetainerCents += monthly;
    }
  }
  return buckets;
}
