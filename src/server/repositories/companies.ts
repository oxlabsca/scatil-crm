import "server-only";

import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";

import { db, withTransaction } from "@/db";
import {
  companies,
  contacts,
  deals,
  estimates,
  users,
  type Company,
  type Contact,
  type DealStage,
  type EstimateStatus,
  type PricingModel,
  type ServiceModel,
} from "@/db/schema";
import { DomainException, notFound, staleVersion } from "@/domain/result";
import type { createCompanyInput, createContactInput, updateCompanyInput } from "@/domain/schemas";
import { escapeLike, normalizeDomain } from "@/lib/normalize";
import type { WorkspaceContext } from "@/lib/tenant-guard";

import { listTimeline, recordActivity, userActor, type TimelineItem } from "./activities";
import { listPendingFollowUps, type InboxItem } from "./follow-ups";

export const COMPANIES_PAGE_SIZE = 50;

export interface CompanyRow {
  id: string;
  name: string;
  domain: string | null;
  industry: string | null;
  employeeBand: string | null;
  techStackTags: string[];
  ownerName: string | null;
  contactCount: number;
  openDealCount: number;
  openPipelineCents: number;
  wonValueCents: number;
  updatedAt: Date;
}

// First-year value, the same definition as firstYearValueCents() in the domain.
const firstYearValueSql = sql`d.one_time_value_cents + d.monthly_retainer_cents * least(d.retainer_months, 12)`;

export async function listCompanies(
  context: WorkspaceContext,
  filters: { query: string; page: number },
): Promise<{ rows: CompanyRow[]; total: number }> {
  const pattern = `%${escapeLike(filters.query)}%`;
  const where = and(
    eq(companies.workspaceId, context.workspaceId),
    isNull(companies.archivedAt),
    filters.query !== ""
      ? or(
          ilike(companies.name, pattern),
          ilike(companies.domain, pattern),
          sql`${companies.techStackTags} @> array[${filters.query.toLowerCase()}]::text[]`,
        )
      : undefined,
  );

  const [rows, totals] = await Promise.all([
    db
      .select({
        id: companies.id,
        name: companies.name,
        domain: companies.domain,
        industry: companies.industry,
        employeeBand: companies.employeeBand,
        techStackTags: companies.techStackTags,
        ownerName: users.name,
        contactCount: sql<number>`(select count(*)::int from contacts c where c.company_id = ${companies.id} and c.archived_at is null)`,
        openDealCount: sql<number>`(select count(*)::int from deals d where d.company_id = ${companies.id} and d.archived_at is null and d.stage not in ('closed_won', 'closed_lost'))`,
        openPipelineCents: sql<number>`(select coalesce(sum(${firstYearValueSql}), 0)::bigint from deals d where d.company_id = ${companies.id} and d.archived_at is null and d.stage not in ('closed_won', 'closed_lost'))`.mapWith(Number),
        wonValueCents: sql<number>`(select coalesce(sum(d.one_time_value_cents + d.monthly_retainer_cents * d.retainer_months), 0)::bigint from deals d where d.company_id = ${companies.id} and d.archived_at is null and d.stage = 'closed_won')`.mapWith(Number),
        updatedAt: companies.updatedAt,
      })
      .from(companies)
      .leftJoin(users, eq(users.id, companies.ownerUserId))
      .where(where)
      .orderBy(asc(sql`lower(${companies.name})`), asc(companies.id))
      .limit(COMPANIES_PAGE_SIZE)
      .offset((filters.page - 1) * COMPANIES_PAGE_SIZE),
    db.select({ value: sql<number>`count(*)::int` }).from(companies).where(where),
  ]);
  return { rows, total: totals[0]?.value ?? 0 };
}

export interface CompanyDealSummary {
  id: string;
  title: string;
  stage: DealStage;
  serviceModel: ServiceModel;
  pricingModel: PricingModel;
  oneTimeValueCents: number;
  monthlyRetainerCents: number;
  retainerMonths: number;
  probabilityBps: number;
  expectedCloseDate: string | null;
  ownerName: string | null;
}

export interface CompanyEstimateSummary {
  id: string;
  estimateNumber: string;
  versionNumber: number;
  title: string;
  status: EstimateStatus;
  totalContractValueCents: number;
  currency: string;
  validUntil: string | null;
  sentAt: Date | null;
}

export interface Company360 {
  company: Company;
  ownerName: string | null;
  contacts: Contact[];
  deals: CompanyDealSummary[];
  estimates: CompanyEstimateSummary[];
  followUps: InboxItem[];
  timeline: TimelineItem[];
}

/**
 * Everything the account inspector shows, fetched concurrently. The timeline
 * is one query: activities carry a denormalised company_id whatever their
 * subject, so contacts, deals, estimates and follow-ups need no UNION.
 */
export async function getCompany360(context: WorkspaceContext, id: string): Promise<Company360 | null> {
  const [row] = await db
    .select({ company: companies, ownerName: users.name })
    .from(companies)
    .leftJoin(users, eq(users.id, companies.ownerUserId))
    .where(and(eq(companies.workspaceId, context.workspaceId), eq(companies.id, id)))
    .limit(1);
  if (!row) return null;

  const scope = { workspaceId: context.workspaceId, companyId: id };
  const [contactRows, dealRows, estimateRows, followUps, timeline] = await Promise.all([
    db
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, scope.workspaceId), eq(contacts.companyId, id), isNull(contacts.archivedAt)))
      .orderBy(desc(contacts.isPrimary), asc(contacts.firstName)),
    db
      .select({
        id: deals.id,
        title: deals.title,
        stage: deals.stage,
        serviceModel: deals.serviceModel,
        pricingModel: deals.pricingModel,
        oneTimeValueCents: deals.oneTimeValueCents,
        monthlyRetainerCents: deals.monthlyRetainerCents,
        retainerMonths: deals.retainerMonths,
        probabilityBps: deals.probabilityBps,
        expectedCloseDate: deals.expectedCloseDate,
        ownerName: users.name,
      })
      .from(deals)
      .leftJoin(users, eq(users.id, deals.ownerUserId))
      .where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.companyId, id), isNull(deals.archivedAt)))
      .orderBy(desc(deals.createdAt)),
    db
      .select({
        id: estimates.id,
        estimateNumber: estimates.estimateNumber,
        versionNumber: estimates.versionNumber,
        title: estimates.title,
        status: estimates.status,
        totalContractValueCents: estimates.totalContractValueCents,
        currency: estimates.currency,
        validUntil: estimates.validUntil,
        sentAt: estimates.sentAt,
      })
      .from(estimates)
      .where(
        and(
          eq(estimates.workspaceId, scope.workspaceId),
          eq(estimates.companyId, id),
          eq(estimates.isLatestVersion, true),
        ),
      )
      .orderBy(desc(estimates.createdAt)),
    listPendingFollowUps(db, context.workspaceId, { companyId: id, limit: 50 }),
    listTimeline(db, context.workspaceId, { companyId: id }, 100),
  ]);

  return { ...row, contacts: contactRows, deals: dealRows, estimates: estimateRows, followUps, timeline };
}

export async function listCompanyOptions(
  context: WorkspaceContext,
): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(and(eq(companies.workspaceId, context.workspaceId), isNull(companies.archivedAt)))
    .orderBy(asc(sql`lower(${companies.name})`))
    .limit(1000);
}

function requireDomain(input: string | null): string | null {
  if (input === null) return null;
  const domain = normalizeDomain(input);
  if (domain === null) {
    throw new DomainException("VALIDATION_ERROR", "Enter a domain such as acme.com.", {
      domain: ["Enter a domain such as acme.com"],
    });
  }
  return domain;
}

export async function createCompany(
  context: WorkspaceContext,
  input: z.output<typeof createCompanyInput>,
): Promise<{ id: string }> {
  return withTransaction(async (tx) => {
    const domain = requireDomain(input.domain);
    const [company] = await tx
      .insert(companies)
      .values({
        workspaceId: context.workspaceId,
        name: input.name,
        domain,
        industry: input.industry,
        employeeBand: input.employeeBand,
        annualRevenueBand: input.annualRevenueBand,
        techStackTags: input.techStackTags,
        websiteUrl: input.websiteUrl,
        billingEmail: input.billingEmail,
        notes: input.notes,
        ownerUserId: context.userId,
      })
      .returning({ id: companies.id });
    if (!company) throw new Error("company insert returned no row");
    await recordActivity(tx, userActor(context), {
      entityType: "company",
      entityId: company.id,
      companyId: company.id,
      dealId: null,
      metadata: { kind: "company.created", name: input.name, domain, origin: "manual" },
    });
    return company;
  });
}

const COMPANY_TRACKED_FIELDS = [
  "name",
  "domain",
  "industry",
  "employeeBand",
  "annualRevenueBand",
  "websiteUrl",
  "billingEmail",
  "notes",
] as const;

export async function updateCompany(
  context: WorkspaceContext,
  input: z.output<typeof updateCompanyInput>,
): Promise<void> {
  await withTransaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(companies)
      .where(and(eq(companies.workspaceId, context.workspaceId), eq(companies.id, input.id)))
      .for("update");
    if (!current) throw notFound("Company");
    if (current.version !== input.version) throw staleVersion("This company");

    const next = { ...input, domain: requireDomain(input.domain) };
    const changedFields: string[] = COMPANY_TRACKED_FIELDS.filter((field) => current[field] !== next[field]);
    if (current.techStackTags.join("|") !== next.techStackTags.join("|")) changedFields.push("techStackTags");
    if (changedFields.length === 0) return;

    await tx
      .update(companies)
      .set({
        name: next.name,
        domain: next.domain,
        industry: next.industry,
        employeeBand: next.employeeBand,
        annualRevenueBand: next.annualRevenueBand,
        techStackTags: next.techStackTags,
        websiteUrl: next.websiteUrl,
        billingEmail: next.billingEmail,
        notes: next.notes,
        version: current.version + 1,
      })
      .where(eq(companies.id, current.id));
    await recordActivity(tx, userActor(context), {
      entityType: "company",
      entityId: current.id,
      companyId: current.id,
      dealId: null,
      metadata: { kind: "company.updated", changedFields },
    });
  });
}

export async function createContact(
  context: WorkspaceContext,
  input: z.output<typeof createContactInput>,
): Promise<{ id: string }> {
  return withTransaction(async (tx) => {
    const [company] = await tx
      .select({ id: companies.id })
      .from(companies)
      .where(and(eq(companies.workspaceId, context.workspaceId), eq(companies.id, input.companyId)))
      .for("update");
    if (!company) throw notFound("Company");

    // Promoting a new primary demotes the old one in the same transaction, so
    // the one-primary-per-company index is never violated mid-way.
    if (input.isPrimary) {
      await tx
        .update(contacts)
        .set({ isPrimary: false, version: sql`${contacts.version} + 1` })
        .where(
          and(
            eq(contacts.workspaceId, context.workspaceId),
            eq(contacts.companyId, company.id),
            eq(contacts.isPrimary, true),
          ),
        );
    }
    const [contact] = await tx
      .insert(contacts)
      .values({
        workspaceId: context.workspaceId,
        companyId: company.id,
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        phone: input.phone,
        jobTitle: input.jobTitle,
        stakeholderRole: input.stakeholderRole,
        isPrimary: input.isPrimary,
      })
      .returning({ id: contacts.id });
    if (!contact) throw new Error("contact insert returned no row");
    await recordActivity(tx, userActor(context), {
      entityType: "contact",
      entityId: contact.id,
      companyId: company.id,
      dealId: null,
      metadata: {
        kind: "contact.created",
        companyId: company.id,
        fullName: [input.firstName, input.lastName].filter(Boolean).join(" "),
        stakeholderRole: input.stakeholderRole,
        origin: "manual",
      },
    });
    return contact;
  });
}

export async function listContactOptions(
  context: WorkspaceContext,
  companyId: string,
): Promise<{ id: string; name: string; email: string | null }[]> {
  const rows = await db
    .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email })
    .from(contacts)
    .where(
      and(
        eq(contacts.workspaceId, context.workspaceId),
        eq(contacts.companyId, companyId),
        isNull(contacts.archivedAt),
      ),
    )
    .orderBy(desc(contacts.isPrimary), asc(contacts.firstName));
  return rows.map((row) => ({
    id: row.id,
    name: [row.firstName, row.lastName].filter(Boolean).join(" "),
    email: row.email,
  }));
}
