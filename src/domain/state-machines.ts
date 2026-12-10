import type { DealStage, EstimateStatus, LeadStatus } from "@/db/schema";

import { DomainException } from "./result";

// Each machine is a pure transition table plus a guard function. The same
// table drives the server-side check and the options a menu offers, so the UI
// can never present a move the server would reject.

// --- Lead triage -----------------------------------------------------------

export const LEAD_TRANSITIONS: Record<LeadStatus, readonly LeadStatus[]> = {
  unassigned: ["attempting_contact", "discovery_scheduled", "nurture", "disqualified"],
  attempting_contact: ["discovery_scheduled", "qualified_converted", "nurture", "disqualified"],
  discovery_scheduled: ["attempting_contact", "qualified_converted", "nurture", "disqualified"],
  nurture: ["attempting_contact", "disqualified"],
  disqualified: ["unassigned"],
  // Terminal: a converted lead lives on as its company, contact and deal.
  qualified_converted: [],
};

export const OPEN_LEAD_STATUSES: readonly LeadStatus[] = [
  "unassigned",
  "attempting_contact",
  "discovery_scheduled",
  "nurture",
];

export interface LeadTransitionContext {
  hasAssignee: boolean;
  disqualifiedReason: string | null;
  nurtureRevisitAt: Date | null;
  /** qualified_converted is reachable only through the conversion transaction. */
  viaConversion: boolean;
}

export function assertLeadTransition(
  from: LeadStatus,
  to: LeadStatus,
  context: LeadTransitionContext,
): void {
  if (!LEAD_TRANSITIONS[from].includes(to)) {
    throw new DomainException(
      "INVALID_STATE_TRANSITION",
      `A lead cannot move from "${from}" to "${to}".`,
    );
  }
  if ((to === "attempting_contact" || to === "discovery_scheduled") && !context.hasAssignee) {
    throw new DomainException(
      "INVALID_STATE_TRANSITION",
      "Assign the lead to someone before working it.",
    );
  }
  if (to === "disqualified" && !context.disqualifiedReason?.trim()) {
    throw new DomainException("VALIDATION_ERROR", "A disqualification reason is required.", {
      disqualifiedReason: ["Required"],
    });
  }
  if (to === "nurture" && context.nurtureRevisitAt === null) {
    throw new DomainException("VALIDATION_ERROR", "Choose a date to revisit this lead.", {
      nurtureRevisitAt: ["Required"],
    });
  }
  if (to === "qualified_converted" && !context.viaConversion) {
    throw new DomainException(
      "INVALID_STATE_TRANSITION",
      "Use Convert to qualify a lead; it creates the company, contact and deal together.",
    );
  }
}

// --- Deal pipeline ---------------------------------------------------------

export const DEAL_STAGE_ORDER: readonly DealStage[] = [
  "discovery",
  "technical_scoping",
  "proposal_sent",
  "legal_negotiation",
  "closed_won",
  "closed_lost",
];

export const OPEN_DEAL_STAGES: readonly DealStage[] = [
  "discovery",
  "technical_scoping",
  "proposal_sent",
  "legal_negotiation",
];

export const DEFAULT_STAGE_PROBABILITY_BPS: Record<DealStage, number> = {
  discovery: 1000,
  technical_scoping: 3000,
  proposal_sent: 6000,
  legal_negotiation: 8000,
  closed_won: 10000,
  closed_lost: 0,
};

export const DEAL_TRANSITIONS: Record<DealStage, readonly DealStage[]> = {
  discovery: ["technical_scoping", "closed_lost"],
  technical_scoping: ["discovery", "proposal_sent", "closed_lost"],
  proposal_sent: ["technical_scoping", "legal_negotiation", "closed_won", "closed_lost"],
  legal_negotiation: ["proposal_sent", "closed_won", "closed_lost"],
  // Reopening is allowed, and lands where the deal can be re-worked.
  closed_won: ["legal_negotiation"],
  closed_lost: ["discovery", "technical_scoping"],
};

export const isClosedStage = (stage: DealStage): boolean =>
  stage === "closed_won" || stage === "closed_lost";

export function dealTransitionDirection(
  from: DealStage,
  to: DealStage,
): "forward" | "backward" | "reopened" {
  if (isClosedStage(from)) return "reopened";
  return DEAL_STAGE_ORDER.indexOf(to) > DEAL_STAGE_ORDER.indexOf(from) ? "forward" : "backward";
}

export interface DealTransitionContext {
  /** True when the deal has an estimate version that has reached the client. */
  hasClientFacingEstimate: boolean;
  winLossReason: string | null;
}

export function assertDealTransition(
  from: DealStage,
  to: DealStage,
  context: DealTransitionContext,
): void {
  if (!DEAL_TRANSITIONS[from].includes(to)) {
    throw new DomainException(
      "INVALID_STATE_TRANSITION",
      `A deal cannot move from "${from}" to "${to}".`,
    );
  }
  // "Proposal sent" is a fact about the world, not a label: the stage is only
  // reachable once a proposal has actually gone out.
  if (to === "proposal_sent" && from === "technical_scoping" && !context.hasClientFacingEstimate) {
    throw new DomainException(
      "INVALID_STATE_TRANSITION",
      "Send an estimate to move this deal to Proposal sent.",
    );
  }
  if (isClosedStage(to) && !context.winLossReason?.trim()) {
    throw new DomainException(
      "VALIDATION_ERROR",
      to === "closed_won" ? "Record why this deal was won." : "Record why this deal was lost.",
      { winLossReason: ["Required"] },
    );
  }
}

// --- Estimate lifecycle ----------------------------------------------------

export const ESTIMATE_TRANSITIONS: Record<EstimateStatus, readonly EstimateStatus[]> = {
  draft: ["internal_review"],
  internal_review: ["draft", "sent"],
  sent: ["client_viewed", "revision_requested", "accepted_signed", "declined", "expired", "superseded"],
  client_viewed: ["revision_requested", "accepted_signed", "declined", "expired", "superseded"],
  revision_requested: ["expired", "superseded"],
  declined: ["superseded"],
  expired: ["superseded"],
  accepted_signed: [],
  superseded: [],
};

/** The commercial content of an estimate may change only in these statuses. */
export const EDITABLE_ESTIMATE_STATUSES: readonly EstimateStatus[] = ["draft", "internal_review"];

/** Statuses in which the client can still act on the proposal. */
export const CLIENT_ACTIONABLE_ESTIMATE_STATUSES: readonly EstimateStatus[] = [
  "sent",
  "client_viewed",
];

/** Statuses from which a new version may be cut. */
export const REVISABLE_ESTIMATE_STATUSES: readonly EstimateStatus[] = [
  "sent",
  "client_viewed",
  "revision_requested",
  "declined",
  "expired",
];

export function assertEstimateTransition(from: EstimateStatus, to: EstimateStatus): void {
  if (!ESTIMATE_TRANSITIONS[from].includes(to)) {
    throw new DomainException(
      "INVALID_STATE_TRANSITION",
      `An estimate cannot move from "${from}" to "${to}".`,
    );
  }
}

/**
 * Expiry is a function of the calendar, not of a job having run: an estimate
 * the client can still act on is expired the day after `validUntil`, whether
 * or not the daily cron has written that status yet.
 */
export function effectiveEstimateStatus(
  status: EstimateStatus,
  validUntil: string | null,
  todayIso: string,
): EstimateStatus {
  const expirable = status === "sent" || status === "client_viewed" || status === "revision_requested";
  return expirable && validUntil !== null && validUntil < todayIso ? "expired" : status;
}
