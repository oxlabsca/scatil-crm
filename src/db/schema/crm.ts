import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  inet,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  accounts,
  invitations,
  members,
  organizations,
  sessions,
  users,
  type workspaceRoleEnum,
} from "./auth";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const leadStatusEnum = pgEnum("lead_status", [
  "unassigned",
  "attempting_contact",
  "discovery_scheduled",
  "qualified_converted",
  "disqualified",
  "nurture",
]);

export const leadSourceEnum = pgEnum("lead_source", [
  "inbound_website",
  "referral",
  "outbound_abm",
  "clutch_directory",
  "linkedin",
  "partner",
  "repeat_client",
  "other",
]);

export const serviceModelEnum = pgEnum("service_model", [
  "custom_build",
  "ai_cloud_retainer",
  "ui_ux_engagement",
  "staff_augmentation",
  "discovery_sprint",
]);

export const stakeholderRoleEnum = pgEnum("stakeholder_role", [
  "economic_buyer",
  "technical_evaluator",
  "product_champion",
  "procurement_legal",
  "executive_sponsor",
  "influencer",
]);

export const dealStageEnum = pgEnum("deal_stage", [
  "discovery",
  "technical_scoping",
  "proposal_sent",
  "legal_negotiation",
  "closed_won",
  "closed_lost",
]);

export const pricingModelEnum = pgEnum("pricing_model", [
  "fixed_milestone",
  "monthly_retainer",
  "time_and_materials",
  "hybrid",
]);

export const estimateStatusEnum = pgEnum("estimate_status", [
  "draft",
  "internal_review",
  "sent",
  "client_viewed",
  "revision_requested",
  "accepted_signed",
  "declined",
  "expired",
  "superseded",
]);

export const billingUnitEnum = pgEnum("billing_unit", [
  "hour",
  "day",
  "sprint",
  "milestone",
  "month",
]);

export const scopeCategoryEnum = pgEnum("scope_category", [
  "discovery_architecture",
  "ui_ux_design",
  "frontend_engineering",
  "backend_platform",
  "ai_data_engineering",
  "cloud_devops",
  "qa_security",
  "managed_retainer",
  "project_management",
]);

export const followUpTypeEnum = pgEnum("follow_up_type", [
  "initial_triage",
  "discovery_prep",
  "proposal_walkthrough",
  "stale_deal_check",
  "contract_redline",
  "retainer_renewal",
  "general_touchpoint",
]);

export const followUpStatusEnum = pgEnum("follow_up_status", [
  "pending",
  "completed",
  "cancelled",
]);

export const activityEntityTypeEnum = pgEnum("activity_entity_type", [
  "lead",
  "company",
  "contact",
  "deal",
  "estimate",
  "follow_up",
]);

export type WorkspaceRole = (typeof workspaceRoleEnum.enumValues)[number];
export type LeadStatus = (typeof leadStatusEnum.enumValues)[number];
export type LeadSource = (typeof leadSourceEnum.enumValues)[number];
export type ServiceModel = (typeof serviceModelEnum.enumValues)[number];
export type StakeholderRole = (typeof stakeholderRoleEnum.enumValues)[number];
export type DealStage = (typeof dealStageEnum.enumValues)[number];
export type PricingModel = (typeof pricingModelEnum.enumValues)[number];
export type EstimateStatus = (typeof estimateStatusEnum.enumValues)[number];
export type BillingUnit = (typeof billingUnitEnum.enumValues)[number];
export type ScopeCategory = (typeof scopeCategoryEnum.enumValues)[number];
export type FollowUpType = (typeof followUpTypeEnum.enumValues)[number];
export type FollowUpStatus = (typeof followUpStatusEnum.enumValues)[number];
export type ActivityEntityType = (typeof activityEntityTypeEnum.enumValues)[number];

// ---------------------------------------------------------------------------
// Closed value sets stored as text + CHECK
//
// These are reporting buckets that will be re-cut as the agency's market
// shifts. A CHECK constraint is replaced in one transactional migration,
// whereas a Postgres enum value can never be removed or reordered.
// ---------------------------------------------------------------------------

export const EMPLOYEE_BANDS = [
  "1_10",
  "11_50",
  "51_200",
  "201_1000",
  "1001_5000",
  "5001_plus",
] as const;
export type EmployeeBand = (typeof EMPLOYEE_BANDS)[number];

export const ANNUAL_REVENUE_BANDS = [
  "under_1m",
  "1m_10m",
  "10m_50m",
  "50m_250m",
  "250m_1b",
  "over_1b",
] as const;
export type AnnualRevenueBand = (typeof ANNUAL_REVENUE_BANDS)[number];

export const ACTIVITY_ACTOR_TYPES = ["user", "system", "client_share"] as const;
export type ActivityActorType = (typeof ACTIVITY_ACTOR_TYPES)[number];

export interface BillingAddress {
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string | null;
  /** ISO 3166-1 alpha-2. */
  countryCode: string;
}

// ---------------------------------------------------------------------------
// Activity metadata
//
// `kind` is stored twice on purpose: once as the indexed `event_type` column
// and once inside the JSONB payload. A CHECK keeps them equal, which lets
// TypeScript narrow the payload from the discriminant with no runtime parsing.
// Timestamps inside payloads are ISO 8601 strings because JSONB has no
// timestamp type; money is integer cents and rates are basis points, exactly
// as in the relational columns.
// ---------------------------------------------------------------------------

export interface DealValueSnapshot {
  oneTimeValueCents: number;
  monthlyRetainerCents: number;
  retainerMonths: number;
}

interface EstimateRef {
  estimateNumber: string;
  versionNumber: number;
}

export type ActivityMetadata =
  | {
      kind: "lead.created";
      source: LeadSource;
      serviceModel: ServiceModel | null;
      capturedVia: "manual" | "web_form" | "import" | "api";
    }
  | { kind: "lead.assigned"; fromUserId: string | null; toUserId: string | null }
  | { kind: "lead.status_changed"; from: LeadStatus; to: LeadStatus; reason: string | null }
  | {
      kind: "lead.converted";
      companyId: string;
      contactId: string;
      dealId: string;
      companyWasCreated: boolean;
      contactWasCreated: boolean;
    }
  | {
      kind: "company.created";
      name: string;
      domain: string | null;
      origin: "manual" | "lead_conversion" | "import";
    }
  | { kind: "company.updated"; changedFields: string[] }
  | { kind: "company.archived"; reason: string | null }
  | {
      kind: "contact.created";
      companyId: string;
      fullName: string;
      stakeholderRole: StakeholderRole | null;
      origin: "manual" | "lead_conversion" | "import";
    }
  | { kind: "contact.updated"; changedFields: string[] }
  | ({
      kind: "deal.created";
      companyId: string;
      serviceModel: ServiceModel;
      pricingModel: PricingModel;
      originLeadId: string | null;
    } & DealValueSnapshot)
  | {
      kind: "deal.stage_changed";
      from: DealStage;
      to: DealStage;
      direction: "forward" | "backward" | "reopened";
      daysInPreviousStage: number;
      probabilityBps: number;
    }
  | {
      kind: "deal.value_changed";
      previous: DealValueSnapshot;
      next: DealValueSnapshot;
      cause: "manual" | "estimate_sent" | "estimate_accepted";
    }
  | { kind: "deal.owner_changed"; fromUserId: string | null; toUserId: string | null }
  | ({
      kind: "deal.closed_won";
      acceptedEstimateId: string | null;
      salesCycleDays: number;
    } & DealValueSnapshot)
  | {
      kind: "deal.closed_lost";
      reason: string;
      competitorName: string | null;
      lostAtStage: DealStage;
    }
  | ({ kind: "estimate.created"; pricingModel: PricingModel } & EstimateRef)
  | ({
      kind: "estimate.version_created";
      previousVersionId: string;
      previousTotalContractValueCents: number;
      reason: string | null;
    } & EstimateRef)
  | ({
      kind: "estimate.submitted_for_review";
      totalContractValueCents: number;
      grossMarginBps: number;
    } & EstimateRef)
  | ({ kind: "estimate.approved"; approvedByUserId: string } & EstimateRef)
  | ({
      kind: "estimate.sent";
      recipientEmail: string;
      totalOneTimeCents: number;
      totalMrrCents: number;
      contractMonths: number;
      totalContractValueCents: number;
      validUntil: string | null;
    } & EstimateRef)
  | ({ kind: "estimate.client_viewed"; viewCount: number; isFirstView: boolean } & EstimateRef)
  | ({ kind: "estimate.revision_requested"; note: string | null } & EstimateRef)
  | ({
      kind: "estimate.accepted_signed";
      signerName: string;
      signerEmail: string;
      totalContractValueCents: number;
    } & EstimateRef)
  | ({ kind: "estimate.declined"; note: string | null } & EstimateRef)
  | ({ kind: "estimate.expired"; validUntil: string } & EstimateRef)
  | ({ kind: "estimate.superseded"; supersededByEstimateId: string } & EstimateRef)
  | {
      kind: "follow_up.created";
      type: FollowUpType;
      dueAt: string;
      assignedToUserId: string;
      origin: "manual" | "system";
    }
  | {
      kind: "follow_up.completed";
      type: FollowUpType;
      outcomeSummary: string | null;
      wasOverdue: boolean;
      nextFollowUpId: string | null;
    }
  | { kind: "follow_up.snoozed"; type: FollowUpType; previousDueAt: string; snoozedUntil: string }
  | { kind: "follow_up.cancelled"; type: FollowUpType; reason: string | null }
  | {
      kind: "follow_up.digest_sent";
      recipientUserId: string;
      itemCount: number;
      digestDate: string;
      emailId: string | null;
    }
  | { kind: "note.added"; body: string }
  | {
      kind: "call.logged";
      outcome: "connected" | "left_voicemail" | "no_answer";
      durationMinutes: number | null;
      summary: string | null;
    }
  | {
      kind: "email.logged";
      direction: "outbound" | "inbound";
      subject: string;
      summary: string | null;
    }
  | {
      kind: "meeting.logged";
      heldAt: string;
      attendeeContactIds: string[];
      summary: string | null;
    };

export type ActivityEventType = ActivityMetadata["kind"];

// ---------------------------------------------------------------------------
// Column and constraint helpers
// ---------------------------------------------------------------------------

// RESTRICT, not CASCADE: one DELETE on organizations must never be able to
// erase a tenant's pipeline, signed estimates and audit trail. Offboarding a
// workspace is an explicit, ordered purge.
const workspaceId = () =>
  text("workspace_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "restrict" });

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// Optimistic concurrency token. Every UPDATE of a mutable business row carries
// `WHERE version = $expected` and sets `version = version + 1`; zero affected
// rows means another writer got there first and the caller receives a conflict.
const version = () => integer("version").notNull().default(1);

// Integer cents. `mode: "number"` keeps arithmetic in plain JS numbers, which
// is exact only up to Number.MAX_SAFE_INTEGER, so every cents column is bounded
// to that range in SQL as well (see `centsInRange`).
const cents = (name: string) => bigint(name, { mode: "number" });

const centsInRange = (column: AnyPgColumn) => sql`${column} between 0 and 9007199254740991`;

const bpsInRange = (column: AnyPgColumn) => sql`${column} between 0 and 10000`;

const sqlStringList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

// ---------------------------------------------------------------------------
// Tenant referential integrity
//
// Every reference between two tenant tables is a COMPOSITE foreign key
// (workspace_id, <id>) -> parent (workspace_id, id). A plain single-column
// reference would let a bug attach workspace A's contact to workspace B's
// company; with the composite key Postgres itself rejects that write. Each
// parent therefore carries a UNIQUE (workspace_id, id) as the FK target.
//
// These keys use RESTRICT or CASCADE only. SET NULL would also null
// workspace_id, which is NOT NULL, so optional references are detached
// explicitly by application code. Business records are archived, not deleted;
// RESTRICT is what makes a hard delete a deliberate, ordered operation.
//
// Trigram GIN indexes (gin_trgm_ops) are single-column: GIN cannot lead with
// workspace_id without btree_gin. Fuzzy search still filters on workspace_id,
// and the planner intersects the trigram match with a workspace btree index.
// ---------------------------------------------------------------------------

// 1. Companies ---------------------------------------------------------------

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    // Normalised before insert: lower-case registrable host, no scheme, path
    // or leading "www.". The CHECKs below reject anything else, so the
    // uniqueness rule cannot be bypassed by formatting.
    domain: text("domain"),
    industry: text("industry"),
    employeeBand: text("employee_band").$type<EmployeeBand>(),
    annualRevenueBand: text("annual_revenue_band").$type<AnnualRevenueBand>(),
    techStackTags: text("tech_stack_tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    websiteUrl: text("website_url"),
    billingEmail: text("billing_email"),
    billingAddress: jsonb("billing_address").$type<BillingAddress>(),
    notes: text("notes"),
    ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("companies_ws_id_uq").on(t.workspaceId, t.id),
    // Duplicate-company guard. Lead conversion inserts with ON CONFLICT against
    // this index, so two reps converting leads from the same domain at the same
    // moment end up attached to one company. Archived rows are excluded so a
    // domain can be re-created after its old record is retired.
    uniqueIndex("companies_ws_domain_active_uq")
      .on(t.workspaceId, sql`lower(${t.domain})`)
      .where(sql`${t.domain} is not null and ${t.archivedAt} is null`),
    index("companies_ws_owner_idx")
      .on(t.workspaceId, t.ownerUserId)
      .where(sql`${t.archivedAt} is null`),
    index("companies_ws_created_idx")
      .on(t.workspaceId, t.createdAt, t.id)
      .where(sql`${t.archivedAt} is null`),
    index("companies_ws_name_idx")
      .on(t.workspaceId, sql`lower(${t.name})`)
      .where(sql`${t.archivedAt} is null`),
    index("companies_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
    index("companies_domain_trgm_idx").using("gin", t.domain.op("gin_trgm_ops")),
    index("companies_tech_stack_tags_gin_idx").using("gin", t.techStackTags),
    check("companies_name_not_blank_ck", sql`length(btrim(${t.name})) > 0`),
    check(
      "companies_domain_normalized_ck",
      sql`${t.domain} is null or (${t.domain} = lower(${t.domain}) and ${t.domain} ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and ${t.domain} !~ '^www\\.')`,
    ),
    check(
      "companies_employee_band_ck",
      sql`${t.employeeBand} is null or ${t.employeeBand} in (${sqlStringList(EMPLOYEE_BANDS)})`,
    ),
    check(
      "companies_annual_revenue_band_ck",
      sql`${t.annualRevenueBand} is null or ${t.annualRevenueBand} in (${sqlStringList(ANNUAL_REVENUE_BANDS)})`,
    ),
    check("companies_version_ck", sql`${t.version} >= 1`),
  ],
);

// 2. Contacts ----------------------------------------------------------------

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    companyId: uuid("company_id").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    email: text("email"),
    phone: text("phone"),
    jobTitle: text("job_title"),
    stakeholderRole: stakeholderRoleEnum("stakeholder_role"),
    isPrimary: boolean("is_primary").notNull().default(false),
    linkedinUrl: text("linkedin_url"),
    /** IANA zone name, e.g. "Europe/Berlin"; drives send-time suggestions. */
    timezone: text("timezone"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("contacts_ws_id_uq").on(t.workspaceId, t.id),
    foreignKey({
      name: "contacts_company_fk",
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }).onDelete("restrict"),
    // One live person per email per workspace. Lead conversion upserts against
    // this index instead of creating a second record for a known stakeholder.
    uniqueIndex("contacts_ws_email_active_uq")
      .on(t.workspaceId, sql`lower(${t.email})`)
      .where(sql`${t.email} is not null and ${t.archivedAt} is null`),
    // At most one primary contact per company, so "who do we email" is never
    // ambiguous when a proposal is addressed.
    uniqueIndex("contacts_ws_company_primary_uq")
      .on(t.workspaceId, t.companyId)
      .where(sql`${t.isPrimary} and ${t.archivedAt} is null`),
    index("contacts_ws_company_idx")
      .on(t.workspaceId, t.companyId)
      .where(sql`${t.archivedAt} is null`),
    index("contacts_ws_created_idx")
      .on(t.workspaceId, t.createdAt, t.id)
      .where(sql`${t.archivedAt} is null`),
    index("contacts_first_name_trgm_idx").using("gin", t.firstName.op("gin_trgm_ops")),
    index("contacts_last_name_trgm_idx").using("gin", t.lastName.op("gin_trgm_ops")),
    index("contacts_email_trgm_idx").using("gin", t.email.op("gin_trgm_ops")),
    check("contacts_first_name_not_blank_ck", sql`length(btrim(${t.firstName})) > 0`),
    check(
      "contacts_email_format_ck",
      sql`${t.email} is null or ${t.email} ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'`,
    ),
    check("contacts_version_ck", sql`${t.version} >= 1`),
  ],
);

// 3. Leads -------------------------------------------------------------------

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactJobTitle: text("contact_job_title"),
    companyName: text("company_name"),
    companyDomain: text("company_domain"),
    source: leadSourceEnum("source").notNull(),
    serviceModel: serviceModelEnum("service_model"),
    status: leadStatusEnum("status").notNull().default("unassigned"),
    // A budget RANGE the prospect stated. It is a qualification signal only
    // and never enters pipeline totals; forecast value begins on the deal.
    estimatedBudgetMinCents: cents("estimated_budget_min_cents"),
    estimatedBudgetMaxCents: cents("estimated_budget_max_cents"),
    targetStartDate: date("target_start_date"),
    problemStatement: text("problem_statement"),
    techRequirementsTags: text("tech_requirements_tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    assignedToUserId: text("assigned_to_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // Written once at capture as created_at + organizations.sla_response_hours.
    // "SLA breached" is evaluated per query as
    //   first_contacted_at IS NULL AND sla_due_at < now()
    // so the badge is correct to the second without a background job, which
    // the once-a-day Hobby cron could not provide.
    slaDueAt: timestamp("sla_due_at", { withTimezone: true }).notNull(),
    firstContactedAt: timestamp("first_contacted_at", { withTimezone: true }),
    disqualifiedReason: text("disqualified_reason"),
    nurtureRevisitAt: timestamp("nurture_revisit_at", { withTimezone: true }),
    convertedAt: timestamp("converted_at", { withTimezone: true }),
    convertedCompanyId: uuid("converted_company_id"),
    convertedContactId: uuid("converted_contact_id"),
    convertedDealId: uuid("converted_deal_id"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("leads_ws_id_uq").on(t.workspaceId, t.id),
    foreignKey({
      name: "leads_converted_company_fk",
      columns: [t.workspaceId, t.convertedCompanyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "leads_converted_contact_fk",
      columns: [t.workspaceId, t.convertedContactId],
      foreignColumns: [contacts.workspaceId, contacts.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "leads_converted_deal_fk",
      columns: [t.workspaceId, t.convertedDealId],
      foreignColumns: [deals.workspaceId, deals.id],
    }).onDelete("restrict"),
    // Conversion integrity, both directions: a converted lead always points at
    // the company, contact and deal it produced, and a lead in any other
    // status points at none. A half-finished conversion cannot be stored.
    check(
      "leads_conversion_integrity_ck",
      sql`(${t.status} = 'qualified_converted' and ${t.convertedAt} is not null and ${t.convertedCompanyId} is not null and ${t.convertedContactId} is not null and ${t.convertedDealId} is not null) or (${t.status} <> 'qualified_converted' and ${t.convertedAt} is null and ${t.convertedCompanyId} is null and ${t.convertedContactId} is null and ${t.convertedDealId} is null)`,
    ),
    // Together with the CHECK above this blocks double conversion: a deal can
    // be the conversion result of one lead only, so a replayed or concurrent
    // conversion fails here even if it slipped past the row lock.
    uniqueIndex("leads_converted_deal_uq")
      .on(t.convertedDealId)
      .where(sql`${t.convertedDealId} is not null`),
    check(
      "leads_identity_ck",
      sql`${t.contactEmail} is not null or ${t.contactName} is not null or ${t.companyName} is not null`,
    ),
    check(
      "leads_contact_email_format_ck",
      sql`${t.contactEmail} is null or ${t.contactEmail} ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'`,
    ),
    check(
      "leads_company_domain_normalized_ck",
      sql`${t.companyDomain} is null or (${t.companyDomain} = lower(${t.companyDomain}) and ${t.companyDomain} !~ '[[:space:]/]')`,
    ),
    check(
      "leads_budget_min_ck",
      sql`${t.estimatedBudgetMinCents} is null or ${centsInRange(t.estimatedBudgetMinCents)}`,
    ),
    check(
      "leads_budget_max_ck",
      sql`${t.estimatedBudgetMaxCents} is null or ${centsInRange(t.estimatedBudgetMaxCents)}`,
    ),
    check(
      "leads_budget_order_ck",
      sql`${t.estimatedBudgetMinCents} is null or ${t.estimatedBudgetMaxCents} is null or ${t.estimatedBudgetMinCents} <= ${t.estimatedBudgetMaxCents}`,
    ),
    check(
      "leads_disqualified_reason_ck",
      sql`${t.status} <> 'disqualified' or length(btrim(coalesce(${t.disqualifiedReason}, ''))) > 0`,
    ),
    check(
      "leads_nurture_revisit_ck",
      sql`${t.status} <> 'nurture' or ${t.nurtureRevisitAt} is not null`,
    ),
    check("leads_version_ck", sql`${t.version} >= 1`),
    // Triage queue: filter by status, order by SLA urgency, keyset on id.
    index("leads_ws_status_sla_idx")
      .on(t.workspaceId, t.status, t.slaDueAt, t.id)
      .where(sql`${t.archivedAt} is null`),
    // Feeds the breach counter and the inbox "Overdue" bucket. Only rows that
    // can still breach are indexed, so it stays small as history accumulates.
    index("leads_ws_sla_open_idx")
      .on(t.workspaceId, t.slaDueAt)
      .where(
        sql`${t.firstContactedAt} is null and ${t.archivedAt} is null and ${t.status} in ('unassigned', 'attempting_contact')`,
      ),
    index("leads_ws_assignee_status_idx")
      .on(t.workspaceId, t.assignedToUserId, t.status)
      .where(sql`${t.archivedAt} is null`),
    index("leads_ws_created_idx")
      .on(t.workspaceId, t.createdAt, t.id)
      .where(sql`${t.archivedAt} is null`),
    index("leads_ws_source_created_idx").on(t.workspaceId, t.source, t.createdAt),
    // Duplicate-enquiry warning at capture and account pre-matching at
    // conversion both look leads up by exact email or domain.
    index("leads_ws_contact_email_idx").on(t.workspaceId, sql`lower(${t.contactEmail})`),
    index("leads_ws_company_domain_idx").on(t.workspaceId, t.companyDomain),
    index("leads_ws_nurture_revisit_idx")
      .on(t.workspaceId, t.nurtureRevisitAt)
      .where(sql`${t.status} = 'nurture' and ${t.archivedAt} is null`),
    index("leads_company_name_trgm_idx").using("gin", t.companyName.op("gin_trgm_ops")),
    index("leads_contact_name_trgm_idx").using("gin", t.contactName.op("gin_trgm_ops")),
    index("leads_contact_email_trgm_idx").using("gin", t.contactEmail.op("gin_trgm_ops")),
    index("leads_tech_requirements_tags_gin_idx").using("gin", t.techRequirementsTags),
  ],
);

// 4. Deals -------------------------------------------------------------------

export const deals = pgTable(
  "deals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    companyId: uuid("company_id").notNull(),
    primaryContactId: uuid("primary_contact_id"),
    ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    serviceModel: serviceModelEnum("service_model").notNull(),
    pricingModel: pricingModelEnum("pricing_model").notNull(),
    stage: dealStageEnum("stage").notNull().default("discovery"),
    // Stored per deal, seeded from the stage default, so a rep's override and
    // the probability that applied at close both survive later changes to the
    // workspace defaults.
    probabilityBps: integer("probability_bps").notNull(),
    // One-time and recurring value are kept apart because they forecast
    // differently: weighted pipeline uses
    //   one_time + monthly_retainer * least(retainer_months, 12)
    // and MRR is reported from monthly_retainer_cents alone.
    oneTimeValueCents: cents("one_time_value_cents").notNull().default(0),
    monthlyRetainerCents: cents("monthly_retainer_cents").notNull().default(0),
    retainerMonths: integer("retainer_months").notNull().default(0),
    expectedCloseDate: date("expected_close_date"),
    // Stage velocity = now() - stage_entered_at; reset on every transition.
    stageEnteredAt: timestamp("stage_entered_at", { withTimezone: true }).notNull().defaultNow(),
    // Stale-deal decay input. Bumped only by human or client activity, never
    // by system events, so automated noise cannot keep a dead deal looking live.
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    winLossReason: text("win_loss_reason"),
    winLossNotes: text("win_loss_notes"),
    competitorName: text("competitor_name"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("deals_ws_id_uq").on(t.workspaceId, t.id),
    // Target of estimates_deal_company_fk: lets an estimate prove, in the
    // database, that its denormalised company_id is its deal's company.
    unique("deals_ws_id_company_uq").on(t.workspaceId, t.id, t.companyId),
    foreignKey({
      name: "deals_company_fk",
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "deals_primary_contact_fk",
      columns: [t.workspaceId, t.primaryContactId],
      foreignColumns: [contacts.workspaceId, contacts.id],
    }).onDelete("restrict"),
    check("deals_title_not_blank_ck", sql`length(btrim(${t.title})) > 0`),
    check("deals_probability_bps_ck", bpsInRange(t.probabilityBps)),
    check("deals_one_time_value_cents_ck", centsInRange(t.oneTimeValueCents)),
    check("deals_monthly_retainer_cents_ck", centsInRange(t.monthlyRetainerCents)),
    // 0..120 months: zero for pure one-time work, capped at ten years so
    // retainer * months can never leave the safe-integer range.
    check("deals_retainer_months_ck", sql`${t.retainerMonths} between 0 and 120`),
    check(
      "deals_closed_at_matches_stage_ck",
      sql`(${t.stage} in ('closed_won', 'closed_lost')) = (${t.closedAt} is not null)`,
    ),
    // A closed deal is a certainty. Pinning probability to 100% / 0% keeps
    // every weighted sum correct even if a query forgets to exclude closed rows.
    check(
      "deals_closed_probability_ck",
      sql`(${t.stage} <> 'closed_won' or ${t.probabilityBps} = 10000) and (${t.stage} <> 'closed_lost' or ${t.probabilityBps} = 0)`,
    ),
    // Win/loss analysis is only as good as its coverage, so a deal cannot be
    // marked lost without a reason.
    check(
      "deals_loss_reason_ck",
      sql`${t.stage} <> 'closed_lost' or length(btrim(coalesce(${t.winLossReason}, ''))) > 0`,
    ),
    check("deals_version_ck", sql`${t.version} >= 1`),
    // Kanban columns and the default table sort.
    index("deals_ws_stage_close_idx")
      .on(t.workspaceId, t.stage, t.expectedCloseDate, t.id)
      .where(sql`${t.archivedAt} is null`),
    index("deals_ws_owner_stage_idx")
      .on(t.workspaceId, t.ownerUserId, t.stage)
      .where(sql`${t.archivedAt} is null`),
    index("deals_ws_company_idx").on(t.workspaceId, t.companyId),
    index("deals_ws_primary_contact_idx")
      .on(t.workspaceId, t.primaryContactId)
      .where(sql`${t.primaryContactId} is not null`),
    // Stale-deal scan: only open deals can go stale, so closed history never
    // enters this index.
    index("deals_ws_open_last_activity_idx")
      .on(t.workspaceId, t.lastActivityAt)
      .where(sql`${t.archivedAt} is null and ${t.stage} not in ('closed_won', 'closed_lost')`),
    // Win-rate, velocity and revenue reports range over closed_at.
    index("deals_ws_closed_at_idx")
      .on(t.workspaceId, t.closedAt, t.stage)
      .where(sql`${t.closedAt} is not null and ${t.archivedAt} is null`),
    index("deals_title_trgm_idx").using("gin", t.title.op("gin_trgm_ops")),
  ],
);

// 5. Estimates ---------------------------------------------------------------
//
// One row is one immutable VERSION of a proposal. All versions of a proposal
// share (workspace_id, estimate_number); exactly one of them is the latest.
// Once a version has been sent its commercial content never changes again: a
// client's change request clones it into version_number + 1 inside one
// transaction, and the earlier row is kept as the record of what was offered.

export const estimates = pgTable(
  "estimates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    dealId: uuid("deal_id").notNull(),
    // Denormalised from the deal so company-level timelines and reports need
    // no join. estimates_deal_company_fk guarantees it cannot drift.
    companyId: uuid("company_id").notNull(),
    // RESTRICT: authorship and approval are part of the commercial record and
    // must not vanish when a user account is removed.
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    approvedByUserId: text("approved_by_user_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    estimateNumber: text("estimate_number").notNull(),
    versionNumber: integer("version_number").notNull().default(1),
    // NULL on version 1 (it is the root); every later version points at v1.
    rootEstimateId: uuid("root_estimate_id"),
    // The version this row was cloned from: v3 -> v2 -> v1.
    previousVersionId: uuid("previous_version_id"),
    isLatestVersion: boolean("is_latest_version").notNull().default(true),
    title: text("title").notNull(),
    executiveSummary: text("executive_summary"),
    assumptionsAndExclusions: text("assumptions_and_exclusions"),
    status: estimateStatusEnum("status").notNull().default("draft"),
    pricingModel: pricingModelEnum("pricing_model").notNull(),
    // Snapshotted from the workspace default at creation so a later change of
    // workspace currency cannot reinterpret an issued proposal.
    currency: text("currency").notNull().default("USD"),
    oneTimeSubtotalCents: cents("one_time_subtotal_cents").notNull().default(0),
    mrrSubtotalCents: cents("mrr_subtotal_cents").notNull().default(0),
    discountBps: integer("discount_bps").notNull().default(0),
    taxBps: integer("tax_bps").notNull().default(0),
    totalOneTimeCents: cents("total_one_time_cents").notNull().default(0),
    totalMrrCents: cents("total_mrr_cents").notNull().default(0),
    contractMonths: integer("contract_months").notNull().default(0),
    totalContractValueCents: cents("total_contract_value_cents").notNull().default(0),
    // Internal only. Gross margin bps = (net - cost) * 10000 / net, computed by
    // the financial engine; this column must never be selected for client views.
    estimatedInternalCostCents: cents("estimated_internal_cost_cents").notNull().default(0),
    validUntil: date("valid_until"),
    // SHA-256 (hex) of the client portal token. The raw token exists only in
    // the emailed link, so a database leak does not expose working share URLs.
    publicTokenHash: text("public_token_hash"),
    /** Last four characters of the raw token, shown so staff can tell links apart. */
    publicTokenHint: text("public_token_hint"),
    idempotencyKey: text("idempotency_key"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    viewCount: integer("view_count").notNull().default(0),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    clientDecisionNote: text("client_decision_note"),
    clientSignerName: text("client_signer_name"),
    clientSignerEmail: text("client_signer_email"),
    clientSignerIp: inet("client_signer_ip"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("estimates_ws_id_uq").on(t.workspaceId, t.id),
    unique("estimates_ws_number_version_uq").on(
      t.workspaceId,
      t.estimateNumber,
      t.versionNumber,
    ),
    // Three-column key: proves the deal is in this workspace AND that
    // company_id is that deal's company.
    foreignKey({
      name: "estimates_deal_company_fk",
      columns: [t.workspaceId, t.dealId, t.companyId],
      foreignColumns: [deals.workspaceId, deals.id, deals.companyId],
    }).onDelete("restrict"),
    foreignKey({
      name: "estimates_company_fk",
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "estimates_root_fk",
      columns: [t.workspaceId, t.rootEstimateId],
      foreignColumns: [t.workspaceId, t.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "estimates_previous_version_fk",
      columns: [t.workspaceId, t.previousVersionId],
      foreignColumns: [t.workspaceId, t.id],
    }).onDelete("restrict"),
    // Exactly one live head per proposal. The clone transaction clears the
    // flag on vN and inserts vN+1 with it set; two concurrent clones collide
    // here, and the loser rolls back instead of forking the lineage.
    uniqueIndex("estimates_ws_number_latest_uq")
      .on(t.workspaceId, t.estimateNumber)
      .where(sql`${t.isLatestVersion}`),
    // A proposal is signed once. Later scope changes are new estimates.
    uniqueIndex("estimates_ws_number_accepted_uq")
      .on(t.workspaceId, t.estimateNumber)
      .where(sql`${t.status} = 'accepted_signed'`),
    // Globally unique: the public portal resolves a link by hash alone, before
    // any workspace is known.
    uniqueIndex("estimates_public_token_hash_uq")
      .on(t.publicTokenHash)
      .where(sql`${t.publicTokenHash} is not null`),
    // A retried create or clone request with the same key resolves to the row
    // the first attempt wrote instead of producing a duplicate proposal.
    uniqueIndex("estimates_ws_idempotency_key_uq")
      .on(t.workspaceId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check("estimates_estimate_number_format_ck", sql`${t.estimateNumber} ~ '^EST-[0-9]{4}-[0-9]{4,}$'`),
    check("estimates_version_number_ck", sql`${t.versionNumber} >= 1`),
    check(
      "estimates_lineage_ck",
      sql`(${t.versionNumber} = 1 and ${t.rootEstimateId} is null and ${t.previousVersionId} is null) or (${t.versionNumber} > 1 and ${t.rootEstimateId} is not null and ${t.previousVersionId} is not null and ${t.rootEstimateId} <> ${t.id} and ${t.previousVersionId} <> ${t.id})`,
    ),
    check("estimates_title_not_blank_ck", sql`length(btrim(${t.title})) > 0`),
    check("estimates_currency_ck", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("estimates_one_time_subtotal_cents_ck", centsInRange(t.oneTimeSubtotalCents)),
    check("estimates_mrr_subtotal_cents_ck", centsInRange(t.mrrSubtotalCents)),
    check("estimates_discount_bps_ck", bpsInRange(t.discountBps)),
    check("estimates_tax_bps_ck", bpsInRange(t.taxBps)),
    check("estimates_total_one_time_cents_ck", centsInRange(t.totalOneTimeCents)),
    check("estimates_total_mrr_cents_ck", centsInRange(t.totalMrrCents)),
    check("estimates_contract_months_ck", sql`${t.contractMonths} between 0 and 120`),
    check("estimates_total_contract_value_cents_ck", centsInRange(t.totalContractValueCents)),
    // The headline figure is derived, never typed in. Enforcing the identity
    // in SQL means a bug in the application's totals code cannot persist a
    // contract value that disagrees with its own components.
    check(
      "estimates_total_contract_value_identity_ck",
      sql`${t.totalContractValueCents} = ${t.totalOneTimeCents} + ${t.totalMrrCents} * ${t.contractMonths}`,
    ),
    check(
      "estimates_internal_cost_cents_ck",
      centsInRange(t.estimatedInternalCostCents),
    ),
    check("estimates_view_count_ck", sql`${t.viewCount} >= 0`),
    check(
      "estimates_public_token_hash_format_ck",
      sql`${t.publicTokenHash} is null or ${t.publicTokenHash} ~ '^[0-9a-f]{64}$'`,
    ),
    // Anything the client can open must carry a send time, a share token and
    // an expiry date.
    check(
      "estimates_sent_fields_ck",
      sql`${t.status} not in ('sent', 'client_viewed', 'revision_requested', 'accepted_signed', 'declined') or (${t.sentAt} is not null and ${t.publicTokenHash} is not null and ${t.validUntil} is not null)`,
    ),
    check(
      "estimates_viewed_fields_ck",
      sql`${t.status} <> 'client_viewed' or (${t.firstViewedAt} is not null and ${t.lastViewedAt} is not null and ${t.viewCount} >= 1)`,
    ),
    // The acceptance record (who, when) must be complete for a signature to
    // exist at all.
    check(
      "estimates_accepted_fields_ck",
      sql`${t.status} <> 'accepted_signed' or (${t.decidedAt} is not null and length(btrim(coalesce(${t.clientSignerName}, ''))) > 0 and ${t.clientSignerEmail} is not null)`,
    ),
    check(
      "estimates_decision_fields_ck",
      sql`${t.status} not in ('declined', 'revision_requested') or ${t.decidedAt} is not null`,
    ),
    check(
      "estimates_superseded_not_latest_ck",
      sql`${t.status} <> 'superseded' or not ${t.isLatestVersion}`,
    ),
    check("estimates_version_ck", sql`${t.version} >= 1`),
    index("estimates_ws_deal_idx").on(t.workspaceId, t.dealId, t.versionNumber),
    index("estimates_ws_company_idx").on(t.workspaceId, t.companyId, t.createdAt),
    // Proposal list and the inbox "Awaiting client" bucket read current heads
    // by status, soonest expiry first.
    index("estimates_ws_latest_status_idx")
      .on(t.workspaceId, t.status, t.validUntil, t.id)
      .where(sql`${t.isLatestVersion}`),
    index("estimates_ws_sent_at_idx")
      .on(t.workspaceId, t.sentAt)
      .where(sql`${t.sentAt} is not null`),
    // The daily cron materialises expiry across all workspaces in one
    // statement; this keeps that statement off a sequential scan.
    index("estimates_open_valid_until_idx")
      .on(t.validUntil)
      .where(sql`${t.status} in ('sent', 'client_viewed', 'revision_requested')`),
    index("estimates_ws_root_idx")
      .on(t.workspaceId, t.rootEstimateId)
      .where(sql`${t.rootEstimateId} is not null`),
    index("estimates_title_trgm_idx").using("gin", t.title.op("gin_trgm_ops")),
  ],
);

// 6. Estimate line items -----------------------------------------------------

export const estimateLineItems = pgTable(
  "estimate_line_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    estimateId: uuid("estimate_id").notNull(),
    category: scopeCategoryEnum("category").notNull(),
    title: text("title").notNull(),
    /** Deliverables and acceptance criteria, as shown to the client. */
    description: text("description"),
    billingUnit: billingUnitEnum("billing_unit").notNull(),
    // Recurring lines roll up into MRR; everything else into the one-time total.
    isRecurring: boolean("is_recurring").notNull().default(false),
    // Hundredths of a unit: 150 = 1.50 sprints, 1225 = 12.25 hours.
    quantityHundredths: integer("quantity_hundredths").notNull(),
    unitPriceCents: cents("unit_price_cents").notNull(),
    // Internal delivery cost per unit; never selected for client views.
    internalUnitCostCents: cents("internal_unit_cost_cents").notNull().default(0),
    lineSubtotalCents: cents("line_subtotal_cents").notNull(),
    // An optional item is an add-on the client may tick on the proposal;
    // is_selected records whether it currently counts toward the totals.
    optionalItem: boolean("optional_item").notNull().default(false),
    isSelected: boolean("is_selected").notNull().default(true),
    sortOrder: integer("sort_order").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // CASCADE: a line item has no meaning without its estimate version, and
    // deleting an unsent draft must take its lines with it.
    foreignKey({
      name: "estimate_line_items_estimate_fk",
      columns: [t.workspaceId, t.estimateId],
      foreignColumns: [estimates.workspaceId, estimates.id],
    }).onDelete("cascade"),
    check("estimate_line_items_title_not_blank_ck", sql`length(btrim(${t.title})) > 0`),
    check("estimate_line_items_quantity_ck", sql`${t.quantityHundredths} > 0`),
    check("estimate_line_items_unit_price_cents_ck", centsInRange(t.unitPriceCents)),
    check(
      "estimate_line_items_internal_unit_cost_cents_ck",
      centsInRange(t.internalUnitCostCents),
    ),
    check("estimate_line_items_line_subtotal_cents_ck", centsInRange(t.lineSubtotalCents)),
    // The one rounding rule for line math, enforced where it cannot be
    // bypassed: quantity (hundredths) x unit price (cents), rounded half up to
    // a whole cent. Operands are non-negative, so integer division floors and
    // "+ 50" yields half-up. The financial engine must produce the same value
    // or the insert is rejected.
    check(
      "estimate_line_items_line_subtotal_identity_ck",
      sql`${t.lineSubtotalCents} = (${t.quantityHundredths}::bigint * ${t.unitPriceCents} + 50) / 100`,
    ),
    // MRR is monthly by definition; a recurring line in any other unit would
    // make total_mrr_cents meaningless.
    check(
      "estimate_line_items_recurring_unit_ck",
      sql`not ${t.isRecurring} or ${t.billingUnit} = 'month'`,
    ),
    // Only optional items can be deselected; core scope always counts.
    check(
      "estimate_line_items_selection_ck",
      sql`${t.optionalItem} or ${t.isSelected}`,
    ),
    check("estimate_line_items_sort_order_ck", sql`${t.sortOrder} >= 0`),
    index("estimate_line_items_ws_estimate_sort_idx").on(
      t.workspaceId,
      t.estimateId,
      t.sortOrder,
      t.id,
    ),
    // Win-rate and margin by scope category aggregate across all estimates.
    index("estimate_line_items_ws_category_idx").on(t.workspaceId, t.category),
  ],
);

// 7. Follow-ups --------------------------------------------------------------

export const followUps = pgTable(
  "follow_ups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    // RESTRICT: removing a user must force their open commitments to be
    // reassigned, not silently orphan them out of every inbox.
    assignedToUserId: text("assigned_to_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    /** NULL when the system scheduled it (e.g. the automatic proposal chase). */
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    leadId: uuid("lead_id"),
    dealId: uuid("deal_id"),
    companyId: uuid("company_id"),
    estimateId: uuid("estimate_id"),
    type: followUpTypeEnum("type").notNull(),
    status: followUpStatusEnum("status").notNull().default("pending"),
    /** 1 = high, 2 = normal, 3 = low. */
    priority: integer("priority").notNull().default(2),
    title: text("title").notNull(),
    contextBrief: text("context_brief"),
    // "Overdue" is evaluated per query as
    //   status = 'pending' AND coalesce(snoozed_until, due_at) < now()
    // which keeps the inbox exact between the once-daily cron runs.
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedByUserId: text("completed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    outcomeSummary: text("outcome_summary"),
    // Daily-digest claim marker. The cron claims rows with one atomic
    //   UPDATE ... SET last_digest_sent_on = $today
    //   WHERE last_digest_sent_on IS DISTINCT FROM $today ... RETURNING
    // so a retried or overlapping invocation on the same UTC date gets zero
    // rows back and the rep is never emailed twice.
    lastDigestSentOn: date("last_digest_sent_on"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("follow_ups_ws_id_uq").on(t.workspaceId, t.id),
    // CASCADE on targets: a follow-up about a record that has been hard-deleted
    // is an instruction nobody can act on.
    foreignKey({
      name: "follow_ups_lead_fk",
      columns: [t.workspaceId, t.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "follow_ups_deal_fk",
      columns: [t.workspaceId, t.dealId],
      foreignColumns: [deals.workspaceId, deals.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "follow_ups_company_fk",
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "follow_ups_estimate_fk",
      columns: [t.workspaceId, t.estimateId],
      foreignColumns: [estimates.workspaceId, estimates.id],
    }).onDelete("cascade"),
    // An action item must be about something. Real foreign keys instead of a
    // polymorphic (type, id) pair keep every target referentially sound.
    check(
      "follow_ups_target_ck",
      sql`num_nonnulls(${t.leadId}, ${t.dealId}, ${t.companyId}, ${t.estimateId}) >= 1`,
    ),
    check("follow_ups_title_not_blank_ck", sql`length(btrim(${t.title})) > 0`),
    check("follow_ups_priority_ck", sql`${t.priority} between 1 and 3`),
    check(
      "follow_ups_completed_at_matches_status_ck",
      sql`(${t.status} = 'completed') = (${t.completedAt} is not null)`,
    ),
    check("follow_ups_version_ck", sql`${t.version} >= 1`),
    // The inbox: one rep's open items in due order. Partial on 'pending' so it
    // holds only live work, however large the completed history grows.
    index("follow_ups_ws_assignee_due_idx")
      .on(t.workspaceId, t.assignedToUserId, t.dueAt, t.id)
      .where(sql`${t.status} = 'pending'`),
    index("follow_ups_ws_due_idx")
      .on(t.workspaceId, t.dueAt, t.priority)
      .where(sql`${t.status} = 'pending'`),
    // The cron's claim scans every workspace at once, so this index is
    // deliberately not workspace-led.
    index("follow_ups_pending_digest_idx")
      .on(t.dueAt, t.lastDigestSentOn)
      .where(sql`${t.status} = 'pending'`),
    index("follow_ups_ws_lead_idx")
      .on(t.workspaceId, t.leadId, t.status)
      .where(sql`${t.leadId} is not null`),
    index("follow_ups_ws_deal_idx")
      .on(t.workspaceId, t.dealId, t.status)
      .where(sql`${t.dealId} is not null`),
    index("follow_ups_ws_company_idx")
      .on(t.workspaceId, t.companyId, t.status)
      .where(sql`${t.companyId} is not null`),
    index("follow_ups_ws_estimate_idx")
      .on(t.workspaceId, t.estimateId, t.status)
      .where(sql`${t.estimateId} is not null`),
  ],
);

// 8. Activities --------------------------------------------------------------
//
// Append-only timeline and audit trail: no updated_at and no version, because
// a row is never rewritten. A correction is a new event.

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    // SET NULL plus the actor_label snapshot: the trail still reads "Maya Chen
    // moved the deal" after Maya's account has been deleted.
    actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorType: text("actor_type").$type<ActivityActorType>().notNull(),
    /** Display name at event time: the user's name, "System", or the client signer's name. */
    actorLabel: text("actor_label").notNull(),
    entityType: activityEntityTypeEnum("entity_type").notNull(),
    // No foreign key: the subject can be any of six tables. Integrity for the
    // two rollups that matter to timelines is carried by the real FKs below.
    entityId: uuid("entity_id").notNull(),
    // Denormalised rollup keys. Whatever the subject is (a contact, an
    // estimate, a follow-up), the row also carries the company and deal it
    // belongs to, so an Account or Deal inspector loads its complete
    // cross-object timeline with one index range scan and no UNION.
    companyId: uuid("company_id"),
    dealId: uuid("deal_id"),
    eventType: text("event_type").$type<ActivityEventType>().notNull(),
    metadata: jsonb("metadata").$type<ActivityMetadata>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // RESTRICT: audit history must be purged explicitly before the record it
    // describes can be hard-deleted.
    foreignKey({
      name: "activities_company_fk",
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "activities_deal_fk",
      columns: [t.workspaceId, t.dealId],
      foreignColumns: [deals.workspaceId, deals.id],
    }).onDelete("restrict"),
    check(
      "activities_actor_type_ck",
      sql`${t.actorType} in (${sqlStringList(ACTIVITY_ACTOR_TYPES)})`,
    ),
    // Only a signed-in user may be attributed by id; system jobs and public
    // share-link visitors never carry one.
    check(
      "activities_actor_user_ck",
      sql`${t.actorType} = 'user' or ${t.actorUserId} is null`,
    ),
    check("activities_actor_label_not_blank_ck", sql`length(btrim(${t.actorLabel})) > 0`),
    check("activities_event_type_format_ck", sql`${t.eventType} ~ '^[a-z_]+[.][a-z_]+$'`),
    // Keeps the indexed discriminant and the payload's own `kind` identical,
    // which is what makes narrowing ActivityMetadata by event_type sound.
    check("activities_metadata_kind_ck", sql`${t.metadata} ->> 'kind' = ${t.eventType}`),
    index("activities_ws_entity_idx").on(t.workspaceId, t.entityType, t.entityId, t.createdAt),
    index("activities_ws_company_idx")
      .on(t.workspaceId, t.companyId, t.createdAt)
      .where(sql`${t.companyId} is not null`),
    index("activities_ws_deal_idx")
      .on(t.workspaceId, t.dealId, t.createdAt)
      .where(sql`${t.dealId} is not null`),
    index("activities_ws_created_idx").on(t.workspaceId, t.createdAt),
    index("activities_ws_event_type_idx").on(t.workspaceId, t.eventType, t.createdAt),
    index("activities_ws_actor_idx")
      .on(t.workspaceId, t.actorUserId, t.createdAt)
      .where(sql`${t.actorUserId} is not null`),
  ],
);

// ---------------------------------------------------------------------------
// Relations
//
// Relations for the auth tables are declared here as well. Drizzle accepts one
// relations() object per table, and `users` and `organizations` relate to CRM
// tables, so declaring theirs in auth.ts would force auth.ts to import this
// module and close an import cycle.
// ---------------------------------------------------------------------------


// --- Public API ---------------------------------------------------------------

export const API_KEY_KINDS = ["secret", "publishable"] as const;
export type ApiKeyKind = (typeof API_KEY_KINDS)[number];

export const API_SCOPES = ["leads:write", "leads:read", "companies:read", "deals:read"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // A secret key is for servers. A publishable key may be embedded in a web
    // page, so it can only ever create leads and is bound to named origins.
    kind: text("kind").$type<ApiKeyKind>().notNull(),
    // What staff see in Settings: the type prefix and the last four characters.
    // Enough to tell two keys apart, useless for authenticating.
    displayPrefix: text("display_prefix").notNull(),
    displaySuffix: text("display_suffix").notNull(),
    // SHA-256 of the full key. The key itself is shown once and never stored.
    keyHash: text("key_hash").notNull(),
    scopes: text("scopes").array().$type<ApiScope[]>().notNull(),
    allowedOrigins: text("allowed_origins")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("api_keys_key_hash_uq").on(t.keyHash),
    index("api_keys_ws_created_idx").on(t.workspaceId, t.createdAt),
    check("api_keys_kind_ck", sql`${t.kind} in (${sqlStringList(API_KEY_KINDS)})`),
    check("api_keys_scopes_ck", sql`cardinality(${t.scopes}) > 0`),
    check(
      "api_keys_publishable_scope_ck",
      sql`${t.kind} <> 'publishable' or ${t.scopes} = array['leads:write']::text[]`,
    ),
  ],
);

// Fixed one-minute windows. One upsert per request both counts and decides,
// which is all a serverless function without shared memory can rely on.
export const apiRateWindows = pgTable(
  "api_rate_windows",
  {
    apiKeyId: uuid("api_key_id")
      .notNull()
      .references(() => apiKeys.id, { onDelete: "cascade" }),
    // "key" for the key as a whole, or "ip:<hash>" for one caller of a publishable key.
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    requestCount: integer("request_count").notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.apiKeyId, t.bucket, t.windowStart] }),
    index("api_rate_windows_window_idx").on(t.windowStart),
  ],
);

// A client that retries a POST with the same Idempotency-Key gets the resource
// the first attempt created instead of a duplicate.
export const apiIdempotencyKeys = pgTable(
  "api_idempotency_keys",
  {
    apiKeyId: uuid("api_key_id")
      .notNull()
      .references(() => apiKeys.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    // SHA-256 of the request body, so reusing a key for a different request is refused.
    requestHash: text("request_hash").notNull(),
    resourceId: uuid("resource_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.apiKeyId, t.idempotencyKey] }),
    index("api_idempotency_keys_created_idx").on(t.createdAt),
  ],
);

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
  memberships: many(members),
  sentInvitations: many(invitations),
  ownedCompanies: many(companies, { relationName: "company_owner" }),
  assignedLeads: many(leads, { relationName: "lead_assignee" }),
  ownedDeals: many(deals, { relationName: "deal_owner" }),
  createdEstimates: many(estimates, { relationName: "estimate_creator" }),
  approvedEstimates: many(estimates, { relationName: "estimate_approver" }),
  assignedFollowUps: many(followUps, { relationName: "follow_up_assignee" }),
  createdFollowUps: many(followUps, { relationName: "follow_up_creator" }),
  completedFollowUps: many(followUps, { relationName: "follow_up_completer" }),
  activities: many(activities, { relationName: "activity_actor" }),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  members: many(members),
  invitations: many(invitations),
  activeSessions: many(sessions),
  companies: many(companies),
  contacts: many(contacts),
  leads: many(leads),
  deals: many(deals),
  estimates: many(estimates),
  estimateLineItems: many(estimateLineItems),
  followUps: many(followUps),
  activities: many(activities),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
  activeOrganization: one(organizations, {
    fields: [sessions.activeOrganizationId],
    references: [organizations.id],
  }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}));

export const membersRelations = relations(members, ({ one }) => ({
  organization: one(organizations, {
    fields: [members.organizationId],
    references: [organizations.id],
  }),
  user: one(users, { fields: [members.userId], references: [users.id] }),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  organization: one(organizations, {
    fields: [invitations.organizationId],
    references: [organizations.id],
  }),
  inviter: one(users, { fields: [invitations.inviterId], references: [users.id] }),
}));

export const companiesRelations = relations(companies, ({ one, many }) => ({
  workspace: one(organizations, {
    fields: [companies.workspaceId],
    references: [organizations.id],
  }),
  owner: one(users, {
    fields: [companies.ownerUserId],
    references: [users.id],
    relationName: "company_owner",
  }),
  contacts: many(contacts),
  deals: many(deals),
  estimates: many(estimates),
  followUps: many(followUps),
  activities: many(activities),
  convertedLeads: many(leads),
}));

export const contactsRelations = relations(contacts, ({ one, many }) => ({
  workspace: one(organizations, {
    fields: [contacts.workspaceId],
    references: [organizations.id],
  }),
  company: one(companies, { fields: [contacts.companyId], references: [companies.id] }),
  primaryForDeals: many(deals),
  convertedLeads: many(leads),
}));

export const leadsRelations = relations(leads, ({ one, many }) => ({
  workspace: one(organizations, {
    fields: [leads.workspaceId],
    references: [organizations.id],
  }),
  assignee: one(users, {
    fields: [leads.assignedToUserId],
    references: [users.id],
    relationName: "lead_assignee",
  }),
  convertedCompany: one(companies, {
    fields: [leads.convertedCompanyId],
    references: [companies.id],
  }),
  convertedContact: one(contacts, {
    fields: [leads.convertedContactId],
    references: [contacts.id],
  }),
  convertedDeal: one(deals, { fields: [leads.convertedDealId], references: [deals.id] }),
  followUps: many(followUps),
}));

export const dealsRelations = relations(deals, ({ one, many }) => ({
  workspace: one(organizations, {
    fields: [deals.workspaceId],
    references: [organizations.id],
  }),
  company: one(companies, { fields: [deals.companyId], references: [companies.id] }),
  primaryContact: one(contacts, {
    fields: [deals.primaryContactId],
    references: [contacts.id],
  }),
  owner: one(users, {
    fields: [deals.ownerUserId],
    references: [users.id],
    relationName: "deal_owner",
  }),
  estimates: many(estimates),
  followUps: many(followUps),
  activities: many(activities),
  originLeads: many(leads),
}));

export const estimatesRelations = relations(estimates, ({ one, many }) => ({
  workspace: one(organizations, {
    fields: [estimates.workspaceId],
    references: [organizations.id],
  }),
  deal: one(deals, { fields: [estimates.dealId], references: [deals.id] }),
  company: one(companies, { fields: [estimates.companyId], references: [companies.id] }),
  createdBy: one(users, {
    fields: [estimates.createdByUserId],
    references: [users.id],
    relationName: "estimate_creator",
  }),
  approvedBy: one(users, {
    fields: [estimates.approvedByUserId],
    references: [users.id],
    relationName: "estimate_approver",
  }),
  rootEstimate: one(estimates, {
    fields: [estimates.rootEstimateId],
    references: [estimates.id],
    relationName: "estimate_root",
  }),
  laterVersions: many(estimates, { relationName: "estimate_root" }),
  previousVersion: one(estimates, {
    fields: [estimates.previousVersionId],
    references: [estimates.id],
    relationName: "estimate_previous",
  }),
  nextVersions: many(estimates, { relationName: "estimate_previous" }),
  lineItems: many(estimateLineItems),
  followUps: many(followUps),
}));

export const estimateLineItemsRelations = relations(estimateLineItems, ({ one }) => ({
  workspace: one(organizations, {
    fields: [estimateLineItems.workspaceId],
    references: [organizations.id],
  }),
  estimate: one(estimates, {
    fields: [estimateLineItems.estimateId],
    references: [estimates.id],
  }),
}));

export const followUpsRelations = relations(followUps, ({ one }) => ({
  workspace: one(organizations, {
    fields: [followUps.workspaceId],
    references: [organizations.id],
  }),
  assignee: one(users, {
    fields: [followUps.assignedToUserId],
    references: [users.id],
    relationName: "follow_up_assignee",
  }),
  createdBy: one(users, {
    fields: [followUps.createdByUserId],
    references: [users.id],
    relationName: "follow_up_creator",
  }),
  completedBy: one(users, {
    fields: [followUps.completedByUserId],
    references: [users.id],
    relationName: "follow_up_completer",
  }),
  lead: one(leads, { fields: [followUps.leadId], references: [leads.id] }),
  deal: one(deals, { fields: [followUps.dealId], references: [deals.id] }),
  company: one(companies, { fields: [followUps.companyId], references: [companies.id] }),
  estimate: one(estimates, { fields: [followUps.estimateId], references: [estimates.id] }),
}));

export const activitiesRelations = relations(activities, ({ one }) => ({
  workspace: one(organizations, {
    fields: [activities.workspaceId],
    references: [organizations.id],
  }),
  actor: one(users, {
    fields: [activities.actorUserId],
    references: [users.id],
    relationName: "activity_actor",
  }),
  company: one(companies, { fields: [activities.companyId], references: [companies.id] }),
  deal: one(deals, { fields: [activities.dealId], references: [deals.id] }),
}));
