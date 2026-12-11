import "server-only";

import { z } from "zod";

import {
  dealStageEnum,
  leadSourceEnum,
  leadStatusEnum,
  pricingModelEnum,
  serviceModelEnum,
} from "@/db/schema";
import { MAX_SAFE_CENTS } from "@/domain/money";

// The wire contract of the public API. These schemas validate requests, type
// the serialisers, and are the source the OpenAPI document and the reference
// page are generated from, so the three cannot disagree.
//
// Conventions: snake_case fields, ISO 8601 UTC timestamps, money as integer
// minor units (cents) beside an ISO 4217 currency code, and `null` for "no
// value" on every optional response field so clients never test for absence.

const timestamp = z.iso.datetime().describe("ISO 8601 timestamp in UTC.");
const cents = z.number().int().min(0).max(MAX_SAFE_CENTS);
const currency = z.string().length(3).describe("ISO 4217 currency code of the workspace.");

const blankToNull = (value: string | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

const optionalString = (max: number, description: string) =>
  z.string().max(max).nullish().transform(blankToNull).describe(description);

// --- Lead ---------------------------------------------------------------------

export const leadSchema = z
  .object({
    id: z.uuid(),
    object: z.literal("lead"),
    status: z.enum(leadStatusEnum.enumValues).describe("Where the lead is in triage."),
    source: z.enum(leadSourceEnum.enumValues),
    service_model: z.enum(serviceModelEnum.enumValues).nullable(),
    contact: z.object({
      name: z.string().nullable(),
      email: z.string().nullable(),
      job_title: z.string().nullable(),
    }),
    company: z.object({
      name: z.string().nullable(),
      domain: z.string().nullable().describe("Bare registrable domain, for example `acme.com`."),
    }),
    budget: z.object({
      min_cents: cents.nullable(),
      max_cents: cents.nullable(),
      currency,
    }),
    target_start_date: z.iso.date().nullable(),
    message: z.string().nullable().describe("The problem statement the prospect wrote."),
    tags: z.array(z.string()),
    assigned_to: z.string().nullable().describe("Name of the team member the lead is assigned to."),
    sla_due_at: timestamp.describe("When the first response is due."),
    first_contacted_at: timestamp.nullable(),
    converted_deal_id: z.uuid().nullable().describe("Set once the lead has been converted into a deal."),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "Lead", description: "An unqualified enquiry awaiting triage." });
export type LeadResource = z.infer<typeof leadSchema>;

export const createLeadBody = z
  .object({
    contact_name: optionalString(160, "Full name of the person enquiring."),
    contact_email: z
      .string()
      .max(254)
      .nullish()
      .transform((value) => blankToNull(value)?.toLowerCase() ?? null)
      .refine((value) => value === null || z.email().safeParse(value).success, "Must be a valid email address")
      .describe("Email address of the person enquiring."),
    contact_job_title: optionalString(160, "Their role, for example `CTO`."),
    company_name: optionalString(200, "Organisation the enquiry is from."),
    company_domain: optionalString(253, "Company website or domain. Derived from the email address when omitted."),
    source: z
      .enum(leadSourceEnum.enumValues)
      .default("inbound_website")
      .describe("How the lead reached you. Defaults to `inbound_website`."),
    service_model: z.enum(serviceModelEnum.enumValues).nullish().transform((value) => value ?? null).describe("The service the prospect asked about."),
    budget_min_cents: cents.nullish().transform((value) => value ?? null).describe("Lower bound of the stated budget, in minor units."),
    budget_max_cents: cents.nullish().transform((value) => value ?? null).describe("Upper bound of the stated budget, in minor units."),
    target_start_date: z.iso.date().nullish().transform((value) => value ?? null).describe("Desired start date, `YYYY-MM-DD`."),
    message: optionalString(4000, "Free text from the form: what they need built or solved."),
    tags: z
      .array(z.string().trim().toLowerCase().min(1).max(40))
      .max(20)
      .default([])
      .transform((values) => [...new Set(values)])
      .describe("Up to 20 lower-case labels, for example technologies mentioned."),
    hp: z
      .string()
      .max(500)
      .nullish()
      .describe(
        "Honeypot. Bind it to a form field hidden from people. If it arrives non-empty the request is accepted and discarded, so bots get no signal.",
      ),
  })
  .strict()
  .refine((body) => body.contact_email !== null || body.contact_name !== null || body.company_name !== null, {
    message: "Provide at least one of contact_name, contact_email or company_name",
    path: ["contact_email"],
  })
  .refine(
    (body) => body.budget_min_cents === null || body.budget_max_cents === null || body.budget_min_cents <= body.budget_max_cents,
    { message: "Must be greater than or equal to budget_min_cents", path: ["budget_max_cents"] },
  )
  .meta({ id: "CreateLeadRequest" });
export type CreateLeadBody = z.output<typeof createLeadBody>;

// --- Company ------------------------------------------------------------------

export const companySchema = z
  .object({
    id: z.uuid(),
    object: z.literal("company"),
    name: z.string(),
    domain: z.string().nullable(),
    industry: z.string().nullable(),
    employee_band: z.string().nullable().describe("Head-count range, for example `51_200`."),
    annual_revenue_band: z.string().nullable(),
    website_url: z.string().nullable(),
    tags: z.array(z.string()).describe("Technology stack labels."),
    owner: z.string().nullable().describe("Name of the account owner."),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "Company", description: "An organisation you sell to." });
export type CompanyResource = z.infer<typeof companySchema>;

// --- Deal ---------------------------------------------------------------------

export const dealSchema = z
  .object({
    id: z.uuid(),
    object: z.literal("deal"),
    title: z.string(),
    stage: z.enum(dealStageEnum.enumValues),
    service_model: z.enum(serviceModelEnum.enumValues),
    pricing_model: z.enum(pricingModelEnum.enumValues),
    probability_bps: z.number().int().min(0).max(10_000).describe("Win probability in basis points. 6000 is 60%."),
    value: z.object({
      one_time_cents: cents,
      monthly_retainer_cents: cents,
      retainer_months: z.number().int().min(0),
      first_year_cents: cents.describe("One-time value plus up to twelve months of retainer."),
      currency,
    }),
    expected_close_date: z.iso.date().nullable(),
    company: z.object({ id: z.uuid(), name: z.string() }),
    owner: z.string().nullable().describe("Name of the deal owner."),
    stage_entered_at: timestamp,
    closed_at: timestamp.nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: "Deal", description: "A qualified opportunity moving through the pipeline." });
export type DealResource = z.infer<typeof dealSchema>;

// --- Envelopes ----------------------------------------------------------------

export const listOf = <Item extends z.ZodType>(item: Item) =>
  z.object({
    object: z.literal("list"),
    data: z.array(item),
    has_more: z.boolean().describe("Whether another page exists after this one."),
    next_cursor: z.string().nullable().describe("Pass as `cursor` to fetch the next page. `null` on the last page."),
  });

export const ERROR_TYPES = [
  "invalid_request_error",
  "authentication_error",
  "permission_error",
  "not_found_error",
  "idempotency_error",
  "rate_limit_error",
  "api_error",
] as const;
export type ApiErrorType = (typeof ERROR_TYPES)[number];

export const errorSchema = z
  .object({
    error: z.object({
      type: z.enum(ERROR_TYPES).describe("The category of failure. Branch on this."),
      code: z.string().describe("A stable machine-readable reason, for example `validation_failed`."),
      message: z.string().describe("A sentence for developers. Do not show it to end users or parse it."),
      fields: z
        .record(z.string(), z.array(z.string()))
        .optional()
        .describe("Present on validation errors: messages keyed by request field."),
      request_id: z.string().describe("Quote this when reporting a problem."),
    }),
  })
  .meta({ id: "Error" });

export const principalSchema = z
  .object({
    object: z.literal("api_key"),
    name: z.string(),
    kind: z.enum(["secret", "publishable"]),
    scopes: z.array(z.string()),
    workspace: z.object({ name: z.string(), currency }),
  })
  .meta({ id: "ApiKey" });

// --- Query parameters ---------------------------------------------------------

const limit = z.coerce.number().int().min(1).max(100).default(25).describe("Page size, 1 to 100. Defaults to 25.");
const cursor = z.string().max(400).optional().describe("The `next_cursor` from the previous page.");

export const listLeadsQuery = z.object({
  limit,
  cursor,
  status: z.enum(leadStatusEnum.enumValues).optional().describe("Only leads in this status."),
  source: z.enum(leadSourceEnum.enumValues).optional().describe("Only leads from this source."),
  email: z.string().max(254).optional().describe("Only leads whose contact email matches exactly, ignoring case."),
  created_after: z.iso.datetime().optional().describe("Only leads created after this instant."),
});

export const listCompaniesQuery = z.object({
  limit,
  cursor,
  domain: z.string().max(253).optional().describe("Only the company with exactly this domain."),
  q: z.string().max(120).optional().describe("Case-insensitive match on the company name."),
});

export const listDealsQuery = z.object({
  limit,
  cursor,
  stage: z.enum(dealStageEnum.enumValues).optional().describe("Only deals in this stage."),
  company_id: z.uuid().optional().describe("Only deals for this company."),
});
