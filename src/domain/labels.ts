import type {
  ActivityEventType,
  BillingUnit,
  DealStage,
  EstimateStatus,
  FollowUpType,
  LeadSource,
  LeadStatus,
  PricingModel,
  ScopeCategory,
  ServiceModel,
  StakeholderRole,
  WorkspaceRole,
} from "@/db/schema";

export type StatusTone = "neutral" | "info" | "warning" | "success" | "danger";

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  unassigned: "Unassigned",
  attempting_contact: "Attempting contact",
  discovery_scheduled: "Discovery scheduled",
  qualified_converted: "Converted",
  disqualified: "Disqualified",
  nurture: "Nurture",
};

export const LEAD_STATUS_TONES: Record<LeadStatus, StatusTone> = {
  unassigned: "warning",
  attempting_contact: "info",
  discovery_scheduled: "info",
  qualified_converted: "success",
  disqualified: "neutral",
  nurture: "neutral",
};

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  inbound_website: "Website",
  referral: "Referral",
  outbound_abm: "Outbound ABM",
  clutch_directory: "Clutch",
  linkedin: "LinkedIn",
  partner: "Partner",
  repeat_client: "Repeat client",
  other: "Other",
};

export const SERVICE_MODEL_LABELS: Record<ServiceModel, string> = {
  custom_build: "Custom build",
  ai_cloud_retainer: "AI / cloud retainer",
  ui_ux_engagement: "UI/UX engagement",
  staff_augmentation: "Staff augmentation",
  discovery_sprint: "Discovery sprint",
};

export const STAKEHOLDER_ROLE_LABELS: Record<StakeholderRole, string> = {
  economic_buyer: "Economic buyer",
  technical_evaluator: "Technical evaluator",
  product_champion: "Product champion",
  procurement_legal: "Procurement / legal",
  executive_sponsor: "Executive sponsor",
  influencer: "Influencer",
};

export const DEAL_STAGE_LABELS: Record<DealStage, string> = {
  discovery: "Discovery",
  technical_scoping: "Technical scoping",
  proposal_sent: "Proposal sent",
  legal_negotiation: "Legal / negotiation",
  closed_won: "Closed won",
  closed_lost: "Closed lost",
};

export const DEAL_STAGE_TONES: Record<DealStage, StatusTone> = {
  discovery: "neutral",
  technical_scoping: "neutral",
  proposal_sent: "info",
  legal_negotiation: "info",
  closed_won: "success",
  closed_lost: "danger",
};

export const PRICING_MODEL_LABELS: Record<PricingModel, string> = {
  fixed_milestone: "Fixed / milestone",
  monthly_retainer: "Monthly retainer",
  time_and_materials: "Time and materials",
  hybrid: "Hybrid",
};

export const ESTIMATE_STATUS_LABELS: Record<EstimateStatus, string> = {
  draft: "Draft",
  internal_review: "Internal review",
  sent: "Sent",
  client_viewed: "Client viewed",
  revision_requested: "Revision requested",
  accepted_signed: "Accepted",
  declined: "Declined",
  expired: "Expired",
  superseded: "Superseded",
};

export const ESTIMATE_STATUS_TONES: Record<EstimateStatus, StatusTone> = {
  draft: "neutral",
  internal_review: "warning",
  sent: "info",
  client_viewed: "info",
  revision_requested: "warning",
  accepted_signed: "success",
  declined: "danger",
  expired: "danger",
  superseded: "neutral",
};

export const BILLING_UNIT_LABELS: Record<BillingUnit, string> = {
  hour: "Hour",
  day: "Day",
  sprint: "Sprint",
  milestone: "Milestone",
  month: "Month",
};

export const SCOPE_CATEGORY_LABELS: Record<ScopeCategory, string> = {
  discovery_architecture: "Discovery and architecture",
  ui_ux_design: "UI/UX design",
  frontend_engineering: "Frontend engineering",
  backend_platform: "Backend and platform",
  ai_data_engineering: "AI and data engineering",
  cloud_devops: "Cloud and DevOps",
  qa_security: "QA and security",
  managed_retainer: "Managed retainer / SLA",
  project_management: "Project management",
};

export const FOLLOW_UP_TYPE_LABELS: Record<FollowUpType, string> = {
  initial_triage: "Initial triage",
  discovery_prep: "Discovery prep",
  proposal_walkthrough: "Proposal walkthrough",
  stale_deal_check: "Stale deal check",
  contract_redline: "Contract redline",
  retainer_renewal: "Retainer renewal",
  general_touchpoint: "Touchpoint",
};

export const WORKSPACE_ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: "Owner",
  sales_lead: "Sales lead",
  architect: "Estimator / architect",
  read_only: "Read-only",
};

export const PRIORITY_LABELS: Record<number, string> = { 1: "High", 2: "Normal", 3: "Low" };

export const ACTIVITY_EVENT_LABELS: Record<ActivityEventType, string> = {
  "lead.created": "Lead captured",
  "lead.assigned": "Lead assigned",
  "lead.status_changed": "Lead status changed",
  "lead.converted": "Lead converted",
  "company.created": "Company created",
  "company.updated": "Company updated",
  "company.archived": "Company archived",
  "contact.created": "Contact added",
  "contact.updated": "Contact updated",
  "deal.created": "Deal created",
  "deal.stage_changed": "Stage changed",
  "deal.value_changed": "Deal value changed",
  "deal.owner_changed": "Owner changed",
  "deal.closed_won": "Deal won",
  "deal.closed_lost": "Deal lost",
  "estimate.created": "Estimate drafted",
  "estimate.version_created": "New estimate version",
  "estimate.submitted_for_review": "Submitted for review",
  "estimate.approved": "Estimate approved",
  "estimate.sent": "Estimate sent",
  "estimate.client_viewed": "Client viewed estimate",
  "estimate.revision_requested": "Client requested revision",
  "estimate.accepted_signed": "Client accepted",
  "estimate.declined": "Client declined",
  "estimate.expired": "Estimate expired",
  "estimate.superseded": "Estimate superseded",
  "follow_up.created": "Follow-up scheduled",
  "follow_up.completed": "Follow-up completed",
  "follow_up.snoozed": "Follow-up snoozed",
  "follow_up.cancelled": "Follow-up cancelled",
  "follow_up.digest_sent": "Daily digest sent",
  "note.added": "Note",
  "call.logged": "Call logged",
  "email.logged": "Email logged",
  "meeting.logged": "Meeting logged",
};
