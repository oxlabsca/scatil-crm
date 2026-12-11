import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, gt, isNull, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";

import { db, withTransaction } from "@/db";
import {
  apiIdempotencyKeys,
  companies,
  deals,
  leads,
  users,
  type DealStage,
  type LeadSource,
  type LeadStatus,
} from "@/db/schema";
import { firstYearValueCents } from "@/domain/pipeline-math";
import { DomainException } from "@/domain/result";
import { escapeLike, normalizeDomain } from "@/lib/normalize";
import type { CompanyResource, CreateLeadBody, DealResource, LeadResource } from "@/server/api/schemas";
import type { createLeadInput } from "@/domain/schemas";
import { findPostgresError } from "@/server/pg-errors";

import { findTriageOwner, type ApiPrincipal } from "./api-keys";
import { systemActor } from "./activities";
import { insertLeadWithTriage } from "./leads";

// Queries behind the public API. Every one is scoped by the workspace of the
// authenticating key; nothing here accepts a workspace id from the request.

export interface Page<Row> {
  rows: Row[];
  nextCursor: string | null;
}

interface CursorPosition {
  createdAt: string;
  id: string;
}

// Pages are keyed on (created_at, id), newest first. The timestamp travels as
// the database's own text so its microseconds survive the round trip; a
// JavaScript Date would truncate them and could skip or repeat a row.
const encodeCursor = (position: CursorPosition): string =>
  Buffer.from(JSON.stringify([position.createdAt, position.id])).toString("base64url");

export function decodeCursor(cursor: string | undefined): CursorPosition | null {
  if (cursor === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (Array.isArray(parsed) && typeof parsed[0] === "string" && typeof parsed[1] === "string" && /^[0-9a-f-]{36}$/i.test(parsed[1])) {
      return { createdAt: parsed[0], id: parsed[1] };
    }
  } catch {
    // Falls through to the validation error below.
  }
  throw new DomainException("VALIDATION_ERROR", "The cursor is not valid. Use next_cursor from a previous response.", {
    cursor: ["Not a valid cursor"],
  });
}

function paginate<Row extends { id: string; cursorCreatedAt: string }>(rows: Row[], limit: number): Page<Row> {
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    rows: page,
    nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.cursorCreatedAt, id: last.id }) : null,
  };
}

const iso = (value: Date): string => value.toISOString();
const isoOrNull = (value: Date | null): string | null => (value === null ? null : value.toISOString());

// --- Leads --------------------------------------------------------------------

const leadColumns = {
  id: leads.id,
  status: leads.status,
  source: leads.source,
  serviceModel: leads.serviceModel,
  contactName: leads.contactName,
  contactEmail: leads.contactEmail,
  contactJobTitle: leads.contactJobTitle,
  companyName: leads.companyName,
  companyDomain: leads.companyDomain,
  estimatedBudgetMinCents: leads.estimatedBudgetMinCents,
  estimatedBudgetMaxCents: leads.estimatedBudgetMaxCents,
  targetStartDate: leads.targetStartDate,
  problemStatement: leads.problemStatement,
  techRequirementsTags: leads.techRequirementsTags,
  assigneeName: users.name,
  slaDueAt: leads.slaDueAt,
  firstContactedAt: leads.firstContactedAt,
  convertedDealId: leads.convertedDealId,
  createdAt: leads.createdAt,
  updatedAt: leads.updatedAt,
  cursorCreatedAt: sql<string>`${leads.createdAt}::text`,
};

type LeadRecord = Awaited<ReturnType<typeof selectLeads>>[number];

const selectLeads = (where: SQL | undefined, limit: number) =>
  db
    .select(leadColumns)
    .from(leads)
    .leftJoin(users, eq(users.id, leads.assignedToUserId))
    .where(where)
    .orderBy(desc(leads.createdAt), desc(leads.id))
    .limit(limit);

const toLead = (row: LeadRecord, currency: string): LeadResource => ({
  id: row.id,
  object: "lead",
  status: row.status,
  source: row.source,
  service_model: row.serviceModel,
  contact: { name: row.contactName, email: row.contactEmail, job_title: row.contactJobTitle },
  company: { name: row.companyName, domain: row.companyDomain },
  budget: { min_cents: row.estimatedBudgetMinCents, max_cents: row.estimatedBudgetMaxCents, currency },
  target_start_date: row.targetStartDate,
  message: row.problemStatement,
  tags: row.techRequirementsTags,
  assigned_to: row.assigneeName,
  sla_due_at: iso(row.slaDueAt),
  first_contacted_at: isoOrNull(row.firstContactedAt),
  converted_deal_id: row.convertedDealId,
  created_at: iso(row.createdAt),
  updated_at: iso(row.updatedAt),
});

export async function apiListLeads(
  principal: ApiPrincipal,
  filters: {
    limit: number;
    cursor?: string | undefined;
    status?: LeadStatus | undefined;
    source?: LeadSource | undefined;
    email?: string | undefined;
    created_after?: string | undefined;
  },
): Promise<Page<LeadResource>> {
  const position = decodeCursor(filters.cursor);
  const rows = await selectLeads(
    and(
      eq(leads.workspaceId, principal.workspaceId),
      isNull(leads.archivedAt),
      filters.status ? eq(leads.status, filters.status) : undefined,
      filters.source ? eq(leads.source, filters.source) : undefined,
      filters.email ? eq(sql`lower(${leads.contactEmail})`, filters.email.trim().toLowerCase()) : undefined,
      filters.created_after ? gt(leads.createdAt, new Date(filters.created_after)) : undefined,
      position ? sql`(${leads.createdAt}, ${leads.id}) < (${position.createdAt}::timestamptz, ${position.id}::uuid)` : undefined,
    ),
    filters.limit + 1,
  );
  const page = paginate(rows, filters.limit);
  return { rows: page.rows.map((row) => toLead(row, principal.currency)), nextCursor: page.nextCursor };
}

export async function apiGetLead(principal: ApiPrincipal, id: string): Promise<LeadResource | null> {
  const [row] = await selectLeads(and(eq(leads.workspaceId, principal.workspaceId), eq(leads.id, id), isNull(leads.archivedAt)), 1);
  return row ? toLead(row, principal.currency) : null;
}

const IDEMPOTENCY_PK = "api_idempotency_keys_api_key_id_idempotency_key_pk";

async function findReplay(principal: ApiPrincipal, idempotencyKey: string, requestHash: string): Promise<string | null> {
  const [existing] = await db
    .select({ requestHash: apiIdempotencyKeys.requestHash, resourceId: apiIdempotencyKeys.resourceId })
    .from(apiIdempotencyKeys)
    .where(and(eq(apiIdempotencyKeys.apiKeyId, principal.keyId), eq(apiIdempotencyKeys.idempotencyKey, idempotencyKey)))
    .limit(1);
  if (!existing) return null;
  if (existing.requestHash !== requestHash) {
    throw new DomainException(
      "CONFLICT_STALE_VERSION",
      "This Idempotency-Key was already used with a different request body. Use a new key for a new request.",
    );
  }
  return existing.resourceId;
}

/**
 * Creates a lead on behalf of an API key. With an Idempotency-Key, a retry of
 * the same request returns the lead the first attempt created.
 */
export async function apiCreateLead(
  principal: ApiPrincipal,
  body: CreateLeadBody,
  idempotencyKey: string | null,
): Promise<{ lead: LeadResource; replayed: boolean }> {
  const requestHash = createHash("sha256").update(JSON.stringify(body)).digest("hex");

  const load = async (id: string, replayed: boolean) => {
    const lead = await apiGetLead(principal, id);
    if (!lead) throw new DomainException("NOT_FOUND", "The lead created by this request no longer exists.");
    return { lead, replayed };
  };

  if (idempotencyKey !== null) {
    const replayedId = await findReplay(principal, idempotencyKey, requestHash);
    if (replayedId !== null) return load(replayedId, true);
  }

  const triageOwnerUserId = await findTriageOwner(principal.workspaceId);
  if (triageOwnerUserId === null) {
    throw new DomainException("INVALID_STATE_TRANSITION", "This workspace has no owner to receive new leads.");
  }

  const values: z.output<typeof createLeadInput> = {
    contactName: body.contact_name,
    contactEmail: body.contact_email,
    contactJobTitle: body.contact_job_title,
    companyName: body.company_name,
    companyDomain: normalizeDomain(body.company_domain),
    source: body.source,
    serviceModel: body.service_model,
    estimatedBudgetMinCents: body.budget_min_cents,
    estimatedBudgetMaxCents: body.budget_max_cents,
    targetStartDate: body.target_start_date,
    problemStatement: body.message,
    techRequirementsTags: body.tags,
    assignToMe: false,
  };

  try {
    const created = await withTransaction(async (tx) => {
      const lead = await insertLeadWithTriage(tx, {
        workspaceId: principal.workspaceId,
        slaResponseHours: principal.slaResponseHours,
        actor: { ...systemActor(principal.workspaceId), actorLabel: `API key: ${principal.keyName}` },
        values,
        assigneeUserId: null,
        triageOwnerUserId,
        capturedVia: principal.kind === "publishable" ? "web_form" : "api",
      });
      if (idempotencyKey !== null) {
        // Same transaction as the lead: if a concurrent retry already claimed
        // the key, this insert fails and the duplicate lead is rolled back.
        await tx.insert(apiIdempotencyKeys).values({ apiKeyId: principal.keyId, idempotencyKey, requestHash, resourceId: lead.id });
      }
      return lead;
    });
    return load(created.id, false);
  } catch (error) {
    const pg = findPostgresError(error);
    if (idempotencyKey !== null && pg?.code === "23505" && pg.constraint === IDEMPOTENCY_PK) {
      const replayedId = await findReplay(principal, idempotencyKey, requestHash);
      if (replayedId !== null) return load(replayedId, true);
    }
    throw error;
  }
}

// --- Companies ----------------------------------------------------------------

const companyColumns = {
  id: companies.id,
  name: companies.name,
  domain: companies.domain,
  industry: companies.industry,
  employeeBand: companies.employeeBand,
  annualRevenueBand: companies.annualRevenueBand,
  websiteUrl: companies.websiteUrl,
  techStackTags: companies.techStackTags,
  ownerName: users.name,
  createdAt: companies.createdAt,
  updatedAt: companies.updatedAt,
  cursorCreatedAt: sql<string>`${companies.createdAt}::text`,
};

type CompanyRecord = Awaited<ReturnType<typeof selectCompanies>>[number];

const selectCompanies = (where: SQL | undefined, limit: number) =>
  db
    .select(companyColumns)
    .from(companies)
    .leftJoin(users, eq(users.id, companies.ownerUserId))
    .where(where)
    .orderBy(desc(companies.createdAt), desc(companies.id))
    .limit(limit);

const toCompany = (row: CompanyRecord): CompanyResource => ({
  id: row.id,
  object: "company",
  name: row.name,
  domain: row.domain,
  industry: row.industry,
  employee_band: row.employeeBand,
  annual_revenue_band: row.annualRevenueBand,
  website_url: row.websiteUrl,
  tags: row.techStackTags,
  owner: row.ownerName,
  created_at: iso(row.createdAt),
  updated_at: iso(row.updatedAt),
});

export async function apiListCompanies(
  principal: ApiPrincipal,
  filters: { limit: number; cursor?: string | undefined; domain?: string | undefined; q?: string | undefined },
): Promise<Page<CompanyResource>> {
  const position = decodeCursor(filters.cursor);
  const domain = filters.domain ? (normalizeDomain(filters.domain) ?? filters.domain.trim().toLowerCase()) : undefined;
  const rows = await selectCompanies(
    and(
      eq(companies.workspaceId, principal.workspaceId),
      isNull(companies.archivedAt),
      domain ? eq(sql`lower(${companies.domain})`, domain) : undefined,
      filters.q ? sql`${companies.name} ilike ${`%${escapeLike(filters.q.trim())}%`}` : undefined,
      position ? sql`(${companies.createdAt}, ${companies.id}) < (${position.createdAt}::timestamptz, ${position.id}::uuid)` : undefined,
    ),
    filters.limit + 1,
  );
  const page = paginate(rows, filters.limit);
  return { rows: page.rows.map(toCompany), nextCursor: page.nextCursor };
}

export async function apiGetCompany(principal: ApiPrincipal, id: string): Promise<CompanyResource | null> {
  const [row] = await selectCompanies(
    and(eq(companies.workspaceId, principal.workspaceId), eq(companies.id, id), isNull(companies.archivedAt)),
    1,
  );
  return row ? toCompany(row) : null;
}

// --- Deals --------------------------------------------------------------------

const dealColumns = {
  id: deals.id,
  title: deals.title,
  stage: deals.stage,
  serviceModel: deals.serviceModel,
  pricingModel: deals.pricingModel,
  probabilityBps: deals.probabilityBps,
  oneTimeValueCents: deals.oneTimeValueCents,
  monthlyRetainerCents: deals.monthlyRetainerCents,
  retainerMonths: deals.retainerMonths,
  expectedCloseDate: deals.expectedCloseDate,
  companyId: companies.id,
  companyName: companies.name,
  ownerName: users.name,
  stageEnteredAt: deals.stageEnteredAt,
  closedAt: deals.closedAt,
  createdAt: deals.createdAt,
  updatedAt: deals.updatedAt,
  cursorCreatedAt: sql<string>`${deals.createdAt}::text`,
};

type DealRecord = Awaited<ReturnType<typeof selectDeals>>[number];

const selectDeals = (where: SQL | undefined, limit: number) =>
  db
    .select(dealColumns)
    .from(deals)
    .innerJoin(companies, and(eq(companies.workspaceId, deals.workspaceId), eq(companies.id, deals.companyId)))
    .leftJoin(users, eq(users.id, deals.ownerUserId))
    .where(where)
    .orderBy(desc(deals.createdAt), desc(deals.id))
    .limit(limit);

const toDeal = (row: DealRecord, currency: string): DealResource => ({
  id: row.id,
  object: "deal",
  title: row.title,
  stage: row.stage,
  service_model: row.serviceModel,
  pricing_model: row.pricingModel,
  probability_bps: row.probabilityBps,
  value: {
    one_time_cents: row.oneTimeValueCents,
    monthly_retainer_cents: row.monthlyRetainerCents,
    retainer_months: row.retainerMonths,
    first_year_cents: firstYearValueCents(row),
    currency,
  },
  expected_close_date: row.expectedCloseDate,
  company: { id: row.companyId, name: row.companyName },
  owner: row.ownerName,
  stage_entered_at: iso(row.stageEnteredAt),
  closed_at: isoOrNull(row.closedAt),
  created_at: iso(row.createdAt),
  updated_at: iso(row.updatedAt),
});

export async function apiListDeals(
  principal: ApiPrincipal,
  filters: { limit: number; cursor?: string | undefined; stage?: DealStage | undefined; company_id?: string | undefined },
): Promise<Page<DealResource>> {
  const position = decodeCursor(filters.cursor);
  const rows = await selectDeals(
    and(
      eq(deals.workspaceId, principal.workspaceId),
      isNull(deals.archivedAt),
      filters.stage ? eq(deals.stage, filters.stage) : undefined,
      filters.company_id ? eq(deals.companyId, filters.company_id) : undefined,
      position ? sql`(${deals.createdAt}, ${deals.id}) < (${position.createdAt}::timestamptz, ${position.id}::uuid)` : undefined,
    ),
    filters.limit + 1,
  );
  const page = paginate(rows, filters.limit);
  return { rows: page.rows.map((row) => toDeal(row, principal.currency)), nextCursor: page.nextCursor };
}

export async function apiGetDeal(principal: ApiPrincipal, id: string): Promise<DealResource | null> {
  const [row] = await selectDeals(and(eq(deals.workspaceId, principal.workspaceId), eq(deals.id, id), isNull(deals.archivedAt)), 1);
  return row ? toDeal(row, principal.currency) : null;
}
