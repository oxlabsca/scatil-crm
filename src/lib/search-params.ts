import {
  createLoader,
  parseAsArrayOf,
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
} from "nuqs/server";

// One parser map per screen, imported by BOTH the Server Component (to run
// the first query) and the client controls (to write the URL). Server and
// client therefore cannot disagree about what a URL means, and every filtered
// view, including an open inspector, is a link that can be shared.

const LEAD_STATUSES = ["unassigned", "attempting_contact", "discovery_scheduled", "qualified_converted", "disqualified", "nurture"] as const;
const LEAD_SOURCES = ["inbound_website", "referral", "outbound_abm", "clutch_directory", "linkedin", "partner", "repeat_client", "other"] as const;
const SERVICE_MODELS = ["custom_build", "ai_cloud_retainer", "ui_ux_engagement", "staff_augmentation", "discovery_sprint"] as const;
const ESTIMATE_STATUSES = ["draft", "internal_review", "sent", "client_viewed", "revision_requested", "accepted_signed", "declined", "expired", "superseded"] as const;

export const leadsParams = {
  status: parseAsArrayOf(parseAsStringLiteral(LEAD_STATUSES)).withDefault([]),
  source: parseAsArrayOf(parseAsStringLiteral(LEAD_SOURCES)).withDefault([]),
  service: parseAsArrayOf(parseAsStringLiteral(SERVICE_MODELS)).withDefault([]),
  q: parseAsString.withDefault(""),
  mine: parseAsBoolean.withDefault(false),
  page: parseAsInteger.withDefault(1),
  inspect: parseAsString,
  capture: parseAsBoolean.withDefault(false),
};
export const loadLeadsParams = createLoader(leadsParams);

export const companiesParams = {
  q: parseAsString.withDefault(""),
  page: parseAsInteger.withDefault(1),
  inspect: parseAsString,
  create: parseAsBoolean.withDefault(false),
};
export const loadCompaniesParams = createLoader(companiesParams);

export const dealsParams = {
  view: parseAsStringLiteral(["board", "table"] as const).withDefault("board"),
  service: parseAsArrayOf(parseAsStringLiteral(SERVICE_MODELS)).withDefault([]),
  q: parseAsString.withDefault(""),
  mine: parseAsBoolean.withDefault(false),
  closed: parseAsBoolean.withDefault(false),
  inspect: parseAsString,
  create: parseAsBoolean.withDefault(false),
  /** Preselects the company in the New deal dialog. */
  company: parseAsString,
};
export const loadDealsParams = createLoader(dealsParams);

export const estimatesParams = {
  status: parseAsArrayOf(parseAsStringLiteral(ESTIMATE_STATUSES)).withDefault([]),
  q: parseAsString.withDefault(""),
};
export const loadEstimatesParams = createLoader(estimatesParams);

export const scopeParams = {
  scope: parseAsStringLiteral(["mine", "team"] as const).withDefault("team"),
};
export const loadScopeParams = createLoader(scopeParams);

export const dashboardParams = {
  ...scopeParams,
  focus: parseAsStringLiteral(["all", "stale", "closing", "proposal"] as const).withDefault("all"),
};
export const loadDashboardParams = createLoader(dashboardParams);

export const reportsParams = {
  period: parseAsStringLiteral(["90", "180", "365"] as const).withDefault("180"),
};
export const loadReportsParams = createLoader(reportsParams);

/** URL writes re-render the Server Component (shallow: false) and replace history. */
export const URL_OPTIONS = { shallow: false, history: "replace" } as const;
/** Opening an inspector pushes history, so Back closes it. */
export const INSPECT_OPTIONS = { shallow: false, history: "push", scroll: false } as const;
