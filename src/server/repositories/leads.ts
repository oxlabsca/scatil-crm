import "server-only";

import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";

import { db, withTransaction, type DbExecutor } from "@/db";
import {
  companies,
  contacts,
  deals,
  followUps as followUpsTable,
  leads,
  members,
  users,
  type Lead,
  type LeadSource,
  type LeadStatus,
  type ServiceModel,
} from "@/db/schema";
import { slaDueAt } from "@/domain/pipeline-math";
import { DomainException, notFound, staleVersion } from "@/domain/result";
import type { convertLeadInput, createLeadInput, transitionLeadInput } from "@/domain/schemas";
import {
  assertLeadTransition,
  DEFAULT_STAGE_PROBABILITY_BPS,
  OPEN_LEAD_STATUSES,
} from "@/domain/state-machines";
import { atWorkdayStart } from "@/lib/dates";
import { companyDomainFromEmail, escapeLike, normalizeDomain } from "@/lib/normalize";
import type { WorkspaceContext } from "@/lib/tenant-guard";

import { listTimeline, recordActivity, userActor, type Actor, type TimelineItem } from "./activities";
import { resolvePendingFollowUps, scheduleFollowUp } from "./follow-ups";

export interface LeadFilters {
  statuses: readonly LeadStatus[];
  sources: readonly LeadSource[];
  serviceModels: readonly ServiceModel[];
  query: string;
  mine: boolean;
  page: number;
}

export const LEADS_PAGE_SIZE = 50;

export interface LeadRow {
  id: string;
  version: number;
  contactName: string | null;
  contactEmail: string | null;
  companyName: string | null;
  source: LeadSource;
  serviceModel: ServiceModel | null;
  status: LeadStatus;
  estimatedBudgetMinCents: number | null;
  estimatedBudgetMaxCents: number | null;
  assignedToUserId: string | null;
  assigneeName: string | null;
  slaDueAt: Date;
  firstContactedAt: Date | null;
  createdAt: Date;
}

export interface LeadList {
  rows: LeadRow[];
  total: number;
  statusCounts: Record<LeadStatus, number>;
}

export async function listLeads(context: WorkspaceContext, filters: LeadFilters): Promise<LeadList> {
  const statuses = filters.statuses.length > 0 ? filters.statuses : OPEN_LEAD_STATUSES;
  const pattern = `%${escapeLike(filters.query)}%`;
  const scope = and(eq(leads.workspaceId, context.workspaceId), isNull(leads.archivedAt));
  const where = and(
    scope,
    inArray(leads.status, [...statuses]),
    filters.sources.length > 0 ? inArray(leads.source, [...filters.sources]) : undefined,
    filters.serviceModels.length > 0 ? inArray(leads.serviceModel, [...filters.serviceModels]) : undefined,
    filters.mine ? eq(leads.assignedToUserId, context.userId) : undefined,
    filters.query !== ""
      ? or(
          ilike(leads.companyName, pattern),
          ilike(leads.contactName, pattern),
          ilike(leads.contactEmail, pattern),
        )
      : undefined,
  );

  const [rows, totals, counts] = await Promise.all([
    db
      .select({
        id: leads.id,
        version: leads.version,
        contactName: leads.contactName,
        contactEmail: leads.contactEmail,
        companyName: leads.companyName,
        source: leads.source,
        serviceModel: leads.serviceModel,
        status: leads.status,
        estimatedBudgetMinCents: leads.estimatedBudgetMinCents,
        estimatedBudgetMaxCents: leads.estimatedBudgetMaxCents,
        assignedToUserId: leads.assignedToUserId,
        assigneeName: users.name,
        slaDueAt: leads.slaDueAt,
        firstContactedAt: leads.firstContactedAt,
        createdAt: leads.createdAt,
      })
      .from(leads)
      .leftJoin(users, eq(users.id, leads.assignedToUserId))
      .where(where)
      // Untouched leads first, most urgent SLA at the top; worked leads after.
      .orderBy(
        sql`(${leads.firstContactedAt} is not null)`,
        asc(leads.slaDueAt),
        desc(leads.createdAt),
        asc(leads.id),
      )
      .limit(LEADS_PAGE_SIZE)
      .offset((filters.page - 1) * LEADS_PAGE_SIZE),
    db.select({ value: sql<number>`count(*)::int` }).from(leads).where(where),
    db
      .select({ status: leads.status, value: sql<number>`count(*)::int` })
      .from(leads)
      .where(scope)
      .groupBy(leads.status),
  ]);

  const statusCounts: Record<LeadStatus, number> = {
    unassigned: 0,
    attempting_contact: 0,
    discovery_scheduled: 0,
    qualified_converted: 0,
    disqualified: 0,
    nurture: 0,
  };
  for (const count of counts) statusCounts[count.status] = count.value;
  return { rows, total: totals[0]?.value ?? 0, statusCounts };
}

export interface LeadDetail {
  lead: Lead;
  assigneeName: string | null;
  /** An existing company this lead's domain already belongs to, if any. */
  matchedCompany: { id: string; name: string; domain: string | null } | null;
  convertedDealTitle: string | null;
  timeline: TimelineItem[];
}

/** The domain a lead would be matched on: its stated domain, else a non-personal email domain. */
export function leadMatchDomain(lead: Pick<Lead, "companyDomain" | "contactEmail">): string | null {
  return normalizeDomain(lead.companyDomain) ?? companyDomainFromEmail(lead.contactEmail);
}

async function findCompanyByDomain(executor: DbExecutor, workspaceId: string, domain: string) {
  const [company] = await executor
    .select({ id: companies.id, name: companies.name, domain: companies.domain })
    .from(companies)
    .where(
      and(
        eq(companies.workspaceId, workspaceId),
        eq(sql`lower(${companies.domain})`, domain),
        isNull(companies.archivedAt),
      ),
    )
    .limit(1);
  return company ?? null;
}

export async function getLeadDetail(context: WorkspaceContext, id: string): Promise<LeadDetail | null> {
  const [row] = await db
    .select({ lead: leads, assigneeName: users.name, convertedDealTitle: deals.title })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.assignedToUserId))
    .leftJoin(deals, eq(deals.id, leads.convertedDealId))
    .where(and(eq(leads.workspaceId, context.workspaceId), eq(leads.id, id)))
    .limit(1);
  if (!row) return null;

  const domain = leadMatchDomain(row.lead);
  const [matchedCompany, timeline] = await Promise.all([
    domain === null ? null : findCompanyByDomain(db, context.workspaceId, domain),
    listTimeline(db, context.workspaceId, { entityType: "lead", entityId: id }, 40),
  ]);
  return { ...row, matchedCompany, timeline };
}

type LeadValues = z.output<typeof createLeadInput>;

/**
 * The one way a lead comes into existence, whoever captured it: the row, its
 * timeline entry, and a triage follow-up due at the SLA deadline so an
 * unanswered lead shows up as overdue work for a named person.
 */
export async function insertLeadWithTriage(
  tx: DbExecutor,
  params: {
    workspaceId: string;
    slaResponseHours: number;
    actor: Actor;
    values: LeadValues;
    assigneeUserId: string | null;
    /** Who gets the triage follow-up when the lead itself is unassigned. */
    triageOwnerUserId: string;
    capturedVia: "manual" | "web_form" | "api";
  },
): Promise<{ id: string }> {
  const { values } = params;
  const due = slaDueAt(new Date(), params.slaResponseHours);

  const [lead] = await tx
    .insert(leads)
    .values({
      workspaceId: params.workspaceId,
      contactName: values.contactName,
      contactEmail: values.contactEmail,
      contactJobTitle: values.contactJobTitle,
      companyName: values.companyName,
      companyDomain: normalizeDomain(values.companyDomain) ?? companyDomainFromEmail(values.contactEmail),
      source: values.source,
      serviceModel: values.serviceModel,
      estimatedBudgetMinCents: values.estimatedBudgetMinCents,
      estimatedBudgetMaxCents: values.estimatedBudgetMaxCents,
      targetStartDate: values.targetStartDate,
      problemStatement: values.problemStatement,
      techRequirementsTags: values.techRequirementsTags,
      assignedToUserId: params.assigneeUserId,
      slaDueAt: due,
    })
    .returning({ id: leads.id });
  if (!lead) throw new Error("lead insert returned no row");

  await recordActivity(tx, params.actor, {
    entityType: "lead",
    entityId: lead.id,
    companyId: null,
    dealId: null,
    metadata: {
      kind: "lead.created",
      source: values.source,
      serviceModel: values.serviceModel,
      capturedVia: params.capturedVia,
    },
  });

  await scheduleFollowUp(tx, params.actor, {
    assignedToUserId: params.assigneeUserId ?? params.triageOwnerUserId,
    leadId: lead.id,
    type: "initial_triage",
    priority: 1,
    title: `First response: ${values.companyName ?? values.contactName ?? values.contactEmail ?? "new lead"}`,
    dueAt: due,
  });
  return lead;
}

export async function createLead(context: WorkspaceContext, input: LeadValues): Promise<{ id: string }> {
  return withTransaction((tx) =>
    insertLeadWithTriage(tx, {
      workspaceId: context.workspaceId,
      slaResponseHours: context.workspace.slaResponseHours,
      actor: userActor(context),
      values: input,
      assigneeUserId: input.assignToMe ? context.userId : null,
      triageOwnerUserId: context.userId,
      capturedVia: "manual",
    }),
  );
}

async function lockLead(tx: DbExecutor, workspaceId: string, id: string, expectedVersion: number) {
  const [lead] = await tx
    .select()
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, id)))
    .for("update");
  if (!lead) throw notFound("Lead");
  if (lead.version !== expectedVersion) throw staleVersion("This lead");
  return lead;
}

async function assertWorkspaceMember(tx: DbExecutor, workspaceId: string, userId: string) {
  const [member] = await tx
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.organizationId, workspaceId), eq(members.userId, userId)))
    .limit(1);
  if (!member) {
    throw new DomainException("VALIDATION_ERROR", "That person is not a member of this workspace.");
  }
}

export async function assignLead(
  context: WorkspaceContext,
  input: { id: string; version: number; assigneeUserId: string | null },
): Promise<void> {
  await withTransaction(async (tx) => {
    const lead = await lockLead(tx, context.workspaceId, input.id, input.version);
    if (lead.status === "qualified_converted") {
      throw new DomainException("INVALID_STATE_TRANSITION", "A converted lead cannot be reassigned.");
    }
    if (input.assigneeUserId !== null) {
      await assertWorkspaceMember(tx, context.workspaceId, input.assigneeUserId);
    }
    await tx
      .update(leads)
      .set({ assignedToUserId: input.assigneeUserId, version: lead.version + 1 })
      .where(eq(leads.id, lead.id));
    // Open follow-ups travel with the lead so they land in the new owner's inbox.
    if (input.assigneeUserId !== null) {
      await tx
        .update(followUpsTable)
        .set({ assignedToUserId: input.assigneeUserId, version: sql`${followUpsTable.version} + 1` })
        .where(
          and(
            eq(followUpsTable.workspaceId, context.workspaceId),
            eq(followUpsTable.leadId, lead.id),
            eq(followUpsTable.status, "pending"),
          ),
        );
    }
    await recordActivity(tx, userActor(context), {
      entityType: "lead",
      entityId: lead.id,
      companyId: null,
      dealId: null,
      metadata: { kind: "lead.assigned", fromUserId: lead.assignedToUserId, toUserId: input.assigneeUserId },
    });
  });
}

export async function transitionLead(
  context: WorkspaceContext,
  input: z.output<typeof transitionLeadInput>,
): Promise<void> {
  await withTransaction(async (tx) => {
    const lead = await lockLead(tx, context.workspaceId, input.id, input.version);
    const actor = userActor(context);
    const startsOutreach = input.to === "attempting_contact" || input.to === "discovery_scheduled";
    // Picking a lead up to work it is an implicit claim when nobody owns it yet.
    const assignee = lead.assignedToUserId ?? (startsOutreach ? context.userId : null);
    const revisitAt = input.nurtureRevisitAt ? atWorkdayStart(new Date(`${input.nurtureRevisitAt}T00:00:00Z`)) : null;

    assertLeadTransition(lead.status, input.to, {
      hasAssignee: assignee !== null,
      disqualifiedReason: input.disqualifiedReason,
      nurtureRevisitAt: revisitAt,
      viaConversion: false,
    });

    const now = new Date();
    await tx
      .update(leads)
      .set({
        status: input.to,
        assignedToUserId: assignee,
        // Stamped once: the SLA measures the FIRST response, and later status
        // changes must not move it.
        firstContactedAt: lead.firstContactedAt ?? (startsOutreach ? now : null),
        disqualifiedReason: input.to === "disqualified" ? input.disqualifiedReason : null,
        nurtureRevisitAt: input.to === "nurture" ? revisitAt : null,
        version: lead.version + 1,
      })
      .where(eq(leads.id, lead.id));

    await recordActivity(tx, actor, {
      entityType: "lead",
      entityId: lead.id,
      companyId: null,
      dealId: null,
      metadata: {
        kind: "lead.status_changed",
        from: lead.status,
        to: input.to,
        reason: input.to === "disqualified" ? input.disqualifiedReason : null,
      },
    });

    if (startsOutreach) {
      await resolvePendingFollowUps(tx, actor, { leadId: lead.id }, {
        status: "completed",
        summary: "First contact made.",
        types: ["initial_triage"],
      });
    }
    if (input.to === "disqualified") {
      await resolvePendingFollowUps(tx, actor, { leadId: lead.id }, {
        status: "cancelled",
        summary: "Lead disqualified.",
      });
    }
    if (input.to === "nurture" && revisitAt !== null) {
      await resolvePendingFollowUps(tx, actor, { leadId: lead.id }, {
        status: "cancelled",
        summary: "Lead moved to nurture.",
      });
      await scheduleFollowUp(tx, actor, {
        assignedToUserId: assignee ?? context.userId,
        leadId: lead.id,
        type: "general_touchpoint",
        priority: 3,
        title: `Revisit nurtured lead: ${lead.companyName ?? lead.contactName ?? "lead"}`,
        dueAt: revisitAt,
      });
    }
  });
}

export interface ConversionResult {
  companyId: string;
  contactId: string;
  dealId: string;
  companyWasCreated: boolean;
  contactWasCreated: boolean;
}

/**
 * Lead -> Company + Contact + Deal, atomically.
 *
 * Runs on the WebSocket driver because every step depends on what the
 * previous one found. The lead row is locked first, so a double click or two
 * reps converting the same lead serialise: the second sees `version` changed
 * and is rejected. Two DIFFERENT leads from the same new domain race on the
 * companies unique index instead, and ON CONFLICT DO NOTHING plus a re-select
 * makes both attach to the single company that won.
 */
export async function convertLead(
  context: WorkspaceContext,
  input: z.output<typeof convertLeadInput>,
): Promise<ConversionResult> {
  return withTransaction(async (tx) => {
    const lead = await lockLead(tx, context.workspaceId, input.leadId, input.version);
    assertLeadTransition(lead.status, "qualified_converted", {
      hasAssignee: true,
      disqualifiedReason: null,
      nurtureRevisitAt: null,
      viaConversion: true,
    });

    const actor = userActor(context);
    const now = new Date();
    const owner = lead.assignedToUserId ?? context.userId;
    const domain = normalizeDomain(input.companyDomain) ?? companyDomainFromEmail(input.contactEmail);

    // 1. Company: match on normalised domain, otherwise create.
    let company = domain === null ? null : await findCompanyByDomain(tx, context.workspaceId, domain);
    let companyWasCreated = false;
    if (company === null) {
      const [inserted] = await tx
        .insert(companies)
        .values({
          workspaceId: context.workspaceId,
          name: input.companyName,
          domain,
          techStackTags: lead.techRequirementsTags,
          ownerUserId: owner,
        })
        .onConflictDoNothing()
        .returning({ id: companies.id, name: companies.name, domain: companies.domain });
      if (inserted) {
        company = inserted;
        companyWasCreated = true;
      } else if (domain !== null) {
        company = await findCompanyByDomain(tx, context.workspaceId, domain);
      }
    }
    if (company === null) throw new Error("company could not be resolved during conversion");

    // 2. Contact: reuse a known person; never silently move one between companies.
    let contactId: string | null = null;
    let contactWasCreated = false;
    if (input.contactEmail !== null) {
      const [existing] = await tx
        .select({ id: contacts.id, companyId: contacts.companyId })
        .from(contacts)
        .where(
          and(
            eq(contacts.workspaceId, context.workspaceId),
            eq(sql`lower(${contacts.email})`, input.contactEmail),
            isNull(contacts.archivedAt),
          ),
        )
        .limit(1);
      if (existing) {
        if (existing.companyId !== company.id) {
          throw new DomainException(
            "VALIDATION_ERROR",
            "A contact with this email already belongs to a different company. Open that company, or use another email.",
            { contactEmail: ["Already belongs to another company"] },
          );
        }
        contactId = existing.id;
      }
    }
    if (contactId === null) {
      const [primary] = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            eq(contacts.workspaceId, context.workspaceId),
            eq(contacts.companyId, company.id),
            eq(contacts.isPrimary, true),
            isNull(contacts.archivedAt),
          ),
        )
        .limit(1);
      const [inserted] = await tx
        .insert(contacts)
        .values({
          workspaceId: context.workspaceId,
          companyId: company.id,
          firstName: input.contactFirstName,
          lastName: input.contactLastName,
          email: input.contactEmail,
          jobTitle: input.contactJobTitle,
          stakeholderRole: input.stakeholderRole,
          isPrimary: !primary,
        })
        .returning({ id: contacts.id });
      if (!inserted) throw new Error("contact insert returned no row");
      contactId = inserted.id;
      contactWasCreated = true;
    }

    // 3. Deal: forecast value starts here, never on the lead.
    const [deal] = await tx
      .insert(deals)
      .values({
        workspaceId: context.workspaceId,
        companyId: company.id,
        primaryContactId: contactId,
        ownerUserId: owner,
        title: input.dealTitle,
        serviceModel: input.serviceModel,
        pricingModel: input.pricingModel,
        stage: "discovery",
        probabilityBps: DEFAULT_STAGE_PROBABILITY_BPS.discovery,
        oneTimeValueCents: input.oneTimeValueCents,
        monthlyRetainerCents: input.monthlyRetainerCents,
        retainerMonths: input.retainerMonths,
        expectedCloseDate: input.expectedCloseDate,
        stageEnteredAt: now,
        lastActivityAt: now,
      })
      .returning({ id: deals.id });
    if (!deal) throw new Error("deal insert returned no row");

    // 4. Lead: terminal state, pointing at everything it produced.
    await tx
      .update(leads)
      .set({
        status: "qualified_converted",
        firstContactedAt: lead.firstContactedAt ?? now,
        convertedAt: now,
        convertedCompanyId: company.id,
        convertedContactId: contactId,
        convertedDealId: deal.id,
        version: lead.version + 1,
      })
      .where(eq(leads.id, lead.id));

    // 5. Open work follows the opportunity; the triage item is done.
    await resolvePendingFollowUps(tx, actor, { leadId: lead.id }, {
      status: "completed",
      summary: "Lead converted.",
      types: ["initial_triage"],
    });
    await tx
      .update(followUpsTable)
      .set({ dealId: deal.id, companyId: company.id, version: sql`${followUpsTable.version} + 1` })
      .where(
        and(
          eq(followUpsTable.workspaceId, context.workspaceId),
          eq(followUpsTable.leadId, lead.id),
          eq(followUpsTable.status, "pending"),
        ),
      );

    // 6. Audit trail, on the lead and on the new records' own timelines.
    if (companyWasCreated) {
      await recordActivity(tx, actor, {
        entityType: "company",
        entityId: company.id,
        companyId: company.id,
        dealId: null,
        metadata: { kind: "company.created", name: company.name, domain: company.domain, origin: "lead_conversion" },
      });
    }
    if (contactWasCreated) {
      await recordActivity(tx, actor, {
        entityType: "contact",
        entityId: contactId,
        companyId: company.id,
        dealId: null,
        metadata: {
          kind: "contact.created",
          companyId: company.id,
          fullName: [input.contactFirstName, input.contactLastName].filter(Boolean).join(" "),
          stakeholderRole: input.stakeholderRole,
          origin: "lead_conversion",
        },
      });
    }
    await recordActivity(tx, actor, {
      entityType: "deal",
      entityId: deal.id,
      companyId: company.id,
      dealId: deal.id,
      metadata: {
        kind: "deal.created",
        companyId: company.id,
        serviceModel: input.serviceModel,
        pricingModel: input.pricingModel,
        originLeadId: lead.id,
        oneTimeValueCents: input.oneTimeValueCents,
        monthlyRetainerCents: input.monthlyRetainerCents,
        retainerMonths: input.retainerMonths,
      },
    });
    await recordActivity(tx, actor, {
      entityType: "lead",
      entityId: lead.id,
      companyId: company.id,
      dealId: deal.id,
      metadata: {
        kind: "lead.converted",
        companyId: company.id,
        contactId,
        dealId: deal.id,
        companyWasCreated,
        contactWasCreated,
      },
    });

    return { companyId: company.id, contactId, dealId: deal.id, companyWasCreated, contactWasCreated };
  });
}
