import type { DealStage, ServiceModel } from "@/db/schema";

// Tailwind only emits classes it can read as whole strings, so each mapping is
// written out literally. The colours themselves are defined in globals.css.

/** Open stages step through one blue ramp; won and lost are the only hue changes. */
export const STAGE_BG: Record<DealStage, string> = {
  discovery: "bg-stage-discovery",
  technical_scoping: "bg-stage-technical-scoping",
  proposal_sent: "bg-stage-proposal-sent",
  legal_negotiation: "bg-stage-legal-negotiation",
  closed_won: "bg-stage-closed-won",
  closed_lost: "bg-stage-closed-lost",
};

export const STAGE_FILL: Record<DealStage, string> = {
  discovery: "fill-stage-discovery",
  technical_scoping: "fill-stage-technical-scoping",
  proposal_sent: "fill-stage-proposal-sent",
  legal_negotiation: "fill-stage-legal-negotiation",
  closed_won: "fill-stage-closed-won",
  closed_lost: "fill-stage-closed-lost",
};

/** A service model keeps its colour on every screen, whichever models are in view. */
export const SERVICE_BG: Record<ServiceModel, string> = {
  custom_build: "bg-series-1",
  ai_cloud_retainer: "bg-series-2",
  ui_ux_engagement: "bg-series-3",
  staff_augmentation: "bg-series-4",
  discovery_sprint: "bg-series-5",
};

export const SERVICE_FILL: Record<ServiceModel, string> = {
  custom_build: "fill-series-1",
  ai_cloud_retainer: "fill-series-2",
  ui_ux_engagement: "fill-series-3",
  staff_augmentation: "fill-series-4",
  discovery_sprint: "fill-series-5",
};
