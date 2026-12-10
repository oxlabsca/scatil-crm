/**
 * Seeds one demo workspace for a software engineering agency.
 *
 *   pnpm db:seed
 *
 * Idempotent: the demo workspace has a fixed id. A second run removes that
 * workspace's rows in foreign-key order and writes them again; nothing outside
 * the demo workspace is touched. Share links for the sent proposals are
 * printed at the end, because only their hashes are stored.
 */
import "./load-env";

import { hashPassword } from "better-auth/crypto";
import { desc, eq } from "drizzle-orm";

import { withTransaction, type DbTransaction } from "@/db";
import {
  accounts,
  activities,
  companies,
  contacts,
  deals,
  estimateLineItems,
  estimates,
  followUps,
  leads,
  members,
  organizations,
  sessions,
  users,
  type ActivityEntityType,
  type ActivityMetadata,
  type BillingUnit,
  type DealStage,
  type EstimateStatus,
  type FollowUpType,
  type LeadSource,
  type LeadStatus,
  type PricingModel,
  type ScopeCategory,
  type ServiceModel,
  type StakeholderRole,
  type WorkspaceRole,
} from "@/db/schema";
import { computeEstimateTotals, lineSubtotalCents } from "@/domain/money";
import { DEFAULT_STAGE_PROBABILITY_BPS } from "@/domain/state-machines";
import { env } from "@/env";
import { generateShareToken } from "@/lib/tokens";

const WORKSPACE_ID = "demo-ws-northlight";
const DEMO_PASSWORD = "northlight-demo-2026";
const NOW = new Date();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const ago = (days: number, hours = 0): Date => new Date(NOW.getTime() - days * DAY - hours * HOUR);
const ahead = (days: number, hours = 0): Date => new Date(NOW.getTime() + days * DAY + hours * HOUR);
const isoDate = (date: Date): string => date.toISOString().slice(0, 10);
const dollars = (amount: number): number => amount * 100;

const TEAM = [
  { id: "demo-user-maya", name: "Maya Chen", email: "maya@northlight.dev", role: "owner" },
  { id: "demo-user-daniel", name: "Daniel Okafor", email: "daniel@northlight.dev", role: "sales_lead" },
  { id: "demo-user-priya", name: "Priya Raman", email: "priya@northlight.dev", role: "architect" },
  { id: "demo-user-tomas", name: "Tomás Silva", email: "tomas@northlight.dev", role: "read_only" },
] as const satisfies readonly { id: string; name: string; email: string; role: WorkspaceRole }[];

const [MAYA, DANIEL, PRIYA] = TEAM;
type Person = (typeof TEAM)[number];

async function purgeDemoWorkspace(tx: DbTransaction): Promise<void> {
  const scoped = { ws: WORKSPACE_ID };
  await tx.delete(activities).where(eq(activities.workspaceId, scoped.ws));
  await tx.delete(followUps).where(eq(followUps.workspaceId, scoped.ws));
  // Later versions reference earlier ones with ON DELETE RESTRICT, which is
  // checked row by row: delete from the newest version down.
  const versions = await tx
    .select({ id: estimates.id })
    .from(estimates)
    .where(eq(estimates.workspaceId, scoped.ws))
    .orderBy(desc(estimates.versionNumber));
  for (const version of versions) await tx.delete(estimates).where(eq(estimates.id, version.id));
  await tx.delete(leads).where(eq(leads.workspaceId, scoped.ws));
  await tx.delete(deals).where(eq(deals.workspaceId, scoped.ws));
  await tx.delete(contacts).where(eq(contacts.workspaceId, scoped.ws));
  await tx.delete(companies).where(eq(companies.workspaceId, scoped.ws));
  await tx.update(sessions).set({ activeOrganizationId: null }).where(eq(sessions.activeOrganizationId, scoped.ws));
  await tx.delete(members).where(eq(members.organizationId, scoped.ws));
  await tx.delete(organizations).where(eq(organizations.id, scoped.ws));
}

async function seed(tx: DbTransaction): Promise<string[]> {
  const shareLinks: string[] = [];
  await purgeDemoWorkspace(tx);

  // --- Team ------------------------------------------------------------------
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  // Upserts, not delete-and-insert: demo users keep their sessions across
  // re-seeds, and the password is reset to the documented one each time.
  for (const person of TEAM) {
    await tx
      .insert(users)
      .values({ id: person.id, name: person.name, email: person.email, emailVerified: true })
      .onConflictDoUpdate({ target: users.id, set: { name: person.name, email: person.email } });
    await tx
      .insert(accounts)
      .values({
        id: `demo-account-${person.id}`,
        userId: person.id,
        accountId: person.id,
        providerId: "credential",
        password: passwordHash,
      })
      .onConflictDoUpdate({ target: accounts.id, set: { password: passwordHash } });
  }
  await tx.insert(organizations).values({
    id: WORKSPACE_ID,
    name: "Northlight Labs",
    slug: "northlight-labs",
    defaultCurrency: "USD",
    defaultTaxBps: 0,
    slaResponseHours: 24,
    staleDealThresholdDays: 14,
    createdAt: ago(240),
  });
  await tx.insert(members).values(
    TEAM.map((person) => ({
      id: `demo-member-${person.id}`,
      organizationId: WORKSPACE_ID,
      userId: person.id,
      role: person.role,
      createdAt: ago(240),
    })),
  );

  // --- Helpers ---------------------------------------------------------------
  const log = async (
    at: Date,
    actor: Person | "system" | { client: string },
    entityType: ActivityEntityType,
    entityId: string,
    rollup: { companyId?: string | null; dealId?: string | null },
    metadata: ActivityMetadata,
  ) => {
    const isPerson = typeof actor === "object" && "id" in actor;
    await tx.insert(activities).values({
      workspaceId: WORKSPACE_ID,
      actorUserId: isPerson ? actor.id : null,
      actorType: isPerson ? "user" : actor === "system" ? "system" : "client_share",
      actorLabel: isPerson ? actor.name : actor === "system" ? "System" : actor.client,
      entityType,
      entityId,
      companyId: rollup.companyId ?? null,
      dealId: rollup.dealId ?? null,
      eventType: metadata.kind,
      metadata,
      createdAt: at,
    });
  };

  const addCompany = async (input: {
    name: string;
    domain: string;
    industry: string;
    employeeBand: "11_50" | "51_200" | "201_1000" | "1001_5000";
    annualRevenueBand: "1m_10m" | "10m_50m" | "50m_250m" | "250m_1b";
    techStackTags: string[];
    owner: Person;
    createdDaysAgo: number;
    notes?: string;
    people: { first: string; last: string; title: string; role: StakeholderRole; primary?: boolean }[];
  }) => {
    const created = ago(input.createdDaysAgo);
    const [company] = await tx
      .insert(companies)
      .values({
        workspaceId: WORKSPACE_ID,
        name: input.name,
        domain: input.domain,
        industry: input.industry,
        employeeBand: input.employeeBand,
        annualRevenueBand: input.annualRevenueBand,
        techStackTags: input.techStackTags,
        websiteUrl: `https://${input.domain}`,
        billingEmail: `ap@${input.domain}`,
        notes: input.notes ?? null,
        ownerUserId: input.owner.id,
        createdAt: created,
        updatedAt: created,
      })
      .returning({ id: companies.id });
    if (!company) throw new Error(`failed to insert ${input.name}`);
    await log(created, input.owner, "company", company.id, { companyId: company.id }, {
      kind: "company.created",
      name: input.name,
      domain: input.domain,
      origin: "manual",
    });

    const people: Record<string, string> = {};
    for (const person of input.people) {
      const [contact] = await tx
        .insert(contacts)
        .values({
          workspaceId: WORKSPACE_ID,
          companyId: company.id,
          firstName: person.first,
          lastName: person.last,
          email: `${person.first.toLowerCase()}.${person.last.toLowerCase()}@${input.domain}`,
          jobTitle: person.title,
          stakeholderRole: person.role,
          isPrimary: person.primary ?? false,
          createdAt: created,
          updatedAt: created,
        })
        .returning({ id: contacts.id });
      if (!contact) throw new Error(`failed to insert contact ${person.first}`);
      people[person.first] = contact.id;
      await log(created, input.owner, "contact", contact.id, { companyId: company.id }, {
        kind: "contact.created",
        companyId: company.id,
        fullName: `${person.first} ${person.last}`,
        stakeholderRole: person.role,
        origin: "manual",
      });
    }
    return { id: company.id, people };
  };

  const STAGE_PATH: DealStage[] = ["discovery", "technical_scoping", "proposal_sent", "legal_negotiation"];

  const addDeal = async (input: {
    companyId: string;
    contactId: string;
    owner: Person;
    title: string;
    serviceModel: ServiceModel;
    pricingModel: PricingModel;
    stage: DealStage;
    oneTime: number;
    mrr: number;
    months: number;
    createdDaysAgo: number;
    stageEnteredDaysAgo: number;
    lastActivityDaysAgo: number;
    expectedCloseInDays: number | null;
    lostAtStage?: DealStage;
    winLossReason?: string;
    competitorName?: string;
  }) => {
    const created = ago(input.createdDaysAgo);
    const closed = input.stage === "closed_won" || input.stage === "closed_lost";
    const stageEntered = ago(input.stageEnteredDaysAgo);
    const [deal] = await tx
      .insert(deals)
      .values({
        workspaceId: WORKSPACE_ID,
        companyId: input.companyId,
        primaryContactId: input.contactId,
        ownerUserId: input.owner.id,
        title: input.title,
        serviceModel: input.serviceModel,
        pricingModel: input.pricingModel,
        stage: input.stage,
        probabilityBps: DEFAULT_STAGE_PROBABILITY_BPS[input.stage],
        oneTimeValueCents: dollars(input.oneTime),
        monthlyRetainerCents: dollars(input.mrr),
        retainerMonths: input.months,
        expectedCloseDate: input.expectedCloseInDays === null ? null : isoDate(ahead(input.expectedCloseInDays)),
        stageEnteredAt: stageEntered,
        lastActivityAt: ago(input.lastActivityDaysAgo),
        closedAt: closed ? stageEntered : null,
        winLossReason: closed ? (input.winLossReason ?? null) : null,
        competitorName: input.competitorName ?? null,
        createdAt: created,
        updatedAt: ago(input.lastActivityDaysAgo),
      })
      .returning({ id: deals.id });
    if (!deal) throw new Error(`failed to insert deal ${input.title}`);
    const rollup = { companyId: input.companyId, dealId: deal.id };
    const value = {
      oneTimeValueCents: dollars(input.oneTime),
      monthlyRetainerCents: dollars(input.mrr),
      retainerMonths: input.months,
    };
    await log(created, input.owner, "deal", deal.id, rollup, {
      kind: "deal.created",
      companyId: input.companyId,
      serviceModel: input.serviceModel,
      pricingModel: input.pricingModel,
      originLeadId: null,
      ...value,
    });

    // Reconstruct the stage history the reports read: evenly spaced forward
    // moves from creation to the moment the current stage was entered.
    const furthest = input.stage === "closed_lost" ? (input.lostAtStage ?? "discovery") : input.stage;
    const reachedIndex = input.stage === "closed_won" ? STAGE_PATH.length - 1 : STAGE_PATH.indexOf(furthest);
    const span = input.createdDaysAgo - input.stageEnteredDaysAgo;
    const hops = reachedIndex + (closed ? 1 : 0);
    const step = hops > 0 ? Math.max(1, Math.floor(span / hops)) : 0;
    for (let index = 0; index < reachedIndex; index += 1) {
      const from = STAGE_PATH[index];
      const to = STAGE_PATH[index + 1];
      if (!from || !to) continue;
      await log(ago(input.createdDaysAgo - step * (index + 1)), input.owner, "deal", deal.id, rollup, {
        kind: "deal.stage_changed",
        from,
        to,
        direction: "forward",
        daysInPreviousStage: step,
        probabilityBps: DEFAULT_STAGE_PROBABILITY_BPS[to],
      });
    }
    if (closed) {
      const from = STAGE_PATH[reachedIndex] ?? "discovery";
      await log(stageEntered, input.owner, "deal", deal.id, rollup, {
        kind: "deal.stage_changed",
        from,
        to: input.stage,
        direction: "forward",
        daysInPreviousStage: step,
        probabilityBps: DEFAULT_STAGE_PROBABILITY_BPS[input.stage],
      });
      await log(
        stageEntered,
        input.owner,
        "deal",
        deal.id,
        rollup,
        input.stage === "closed_won"
          ? { kind: "deal.closed_won", acceptedEstimateId: null, salesCycleDays: span, ...value }
          : {
              kind: "deal.closed_lost",
              reason: input.winLossReason ?? "Not recorded",
              competitorName: input.competitorName ?? null,
              lostAtStage: from,
            },
      );
    }
    return { id: deal.id, companyId: input.companyId, owner: input.owner };
  };

  interface SeedLine {
    category: ScopeCategory;
    title: string;
    description: string;
    unit: BillingUnit;
    quantity: number;
    rate: number;
    cost: number;
    recurring?: boolean;
    optional?: boolean;
  }

  const addEstimate = async (input: {
    deal: { id: string; companyId: string; owner: Person };
    author: Person;
    estimateNumber: string;
    versionNumber: number;
    previous?: { id: string; rootId: string; totalContractValueCents: number };
    title: string;
    status: EstimateStatus;
    isLatest: boolean;
    pricingModel: PricingModel;
    discountBps: number;
    contractMonths: number;
    createdDaysAgo: number;
    sentDaysAgo?: number;
    viewCount?: number;
    validForDays: number;
    decision?: { daysAgo: number; note?: string; signer?: { name: string; email: string } };
    summary: string;
    assumptions: string;
    lines: SeedLine[];
  }) => {
    const lines = input.lines.map((line) => ({
      category: line.category,
      title: line.title,
      description: line.description,
      billingUnit: line.unit,
      isRecurring: line.recurring ?? false,
      quantityHundredths: Math.round(line.quantity * 100),
      unitPriceCents: dollars(line.rate),
      internalUnitCostCents: dollars(line.cost),
      optionalItem: line.optional ?? false,
      isSelected: !(line.optional ?? false),
    }));
    const terms = { discountBps: input.discountBps, taxBps: 0, contractMonths: input.contractMonths };
    const totals = computeEstimateTotals(lines, terms);
    const sentAt = input.sentDaysAgo === undefined ? null : ago(input.sentDaysAgo);
    const share = sentAt ? generateShareToken() : null;
    const viewed = (input.viewCount ?? 0) > 0;
    const created = ago(input.createdDaysAgo);
    const validUntil = isoDate(sentAt ? new Date(sentAt.getTime() + input.validForDays * DAY) : ahead(input.validForDays));

    const [estimate] = await tx
      .insert(estimates)
      .values({
        workspaceId: WORKSPACE_ID,
        dealId: input.deal.id,
        companyId: input.deal.companyId,
        createdByUserId: input.author.id,
        approvedByUserId: sentAt ? MAYA.id : null,
        estimateNumber: input.estimateNumber,
        versionNumber: input.versionNumber,
        rootEstimateId: input.previous?.rootId ?? null,
        previousVersionId: input.previous?.id ?? null,
        isLatestVersion: input.isLatest,
        title: input.title,
        executiveSummary: input.summary,
        assumptionsAndExclusions: input.assumptions,
        // Written as a draft first: the guard trigger only accepts line items
        // while the parent is editable. The real status is applied below.
        status: "draft",
        pricingModel: input.pricingModel,
        currency: "USD",
        discountBps: input.discountBps,
        taxBps: 0,
        contractMonths: input.contractMonths,
        oneTimeSubtotalCents: totals.oneTimeSubtotalCents,
        mrrSubtotalCents: totals.mrrSubtotalCents,
        totalOneTimeCents: totals.totalOneTimeCents,
        totalMrrCents: totals.totalMrrCents,
        totalContractValueCents: totals.totalContractValueCents,
        estimatedInternalCostCents: totals.estimatedInternalCostCents,
        validUntil,
        publicTokenHash: share?.hash ?? null,
        publicTokenHint: share?.hint ?? null,
        sentAt,
        firstViewedAt: viewed && sentAt ? new Date(sentAt.getTime() + 3 * HOUR) : null,
        lastViewedAt: viewed && sentAt ? new Date(sentAt.getTime() + 20 * HOUR) : null,
        viewCount: input.viewCount ?? 0,
        decidedAt: input.decision ? ago(input.decision.daysAgo) : null,
        clientDecisionNote: input.decision?.note ?? null,
        clientSignerName: input.decision?.signer?.name ?? null,
        clientSignerEmail: input.decision?.signer?.email ?? null,
        createdAt: created,
        updatedAt: sentAt ?? created,
      })
      .returning({ id: estimates.id });
    if (!estimate) throw new Error(`failed to insert ${input.estimateNumber}`);

    await tx.insert(estimateLineItems).values(
      lines.map((line, index) => ({
        workspaceId: WORKSPACE_ID,
        estimateId: estimate.id,
        ...line,
        lineSubtotalCents: lineSubtotalCents(line.quantityHundredths, line.unitPriceCents),
        sortOrder: index,
      })),
    );
    if (input.status !== "draft") {
      await tx.update(estimates).set({ status: input.status }).where(eq(estimates.id, estimate.id));
    }

    const rollup = { companyId: input.deal.companyId, dealId: input.deal.id };
    const ref = { estimateNumber: input.estimateNumber, versionNumber: input.versionNumber };
    await log(
      created,
      input.author,
      "estimate",
      estimate.id,
      rollup,
      input.previous
        ? {
            kind: "estimate.version_created",
            previousVersionId: input.previous.id,
            previousTotalContractValueCents: input.previous.totalContractValueCents,
            reason: "Client asked to phase the data platform work",
            ...ref,
          }
        : { kind: "estimate.created", pricingModel: input.pricingModel, ...ref },
    );
    if (sentAt) {
      await log(sentAt, MAYA, "estimate", estimate.id, rollup, {
        kind: "estimate.sent",
        recipientEmail: "primary contact",
        totalOneTimeCents: totals.totalOneTimeCents,
        totalMrrCents: totals.totalMrrCents,
        contractMonths: input.contractMonths,
        totalContractValueCents: totals.totalContractValueCents,
        validUntil,
        ...ref,
      });
      if (share && input.isLatest) {
        shareLinks.push(`${input.estimateNumber} v${input.versionNumber} (${input.status}): ${env.BETTER_AUTH_URL}/p/${share.token}`);
      }
    }
    if (viewed && sentAt) {
      await log(new Date(sentAt.getTime() + 3 * HOUR), { client: "Client" }, "estimate", estimate.id, rollup, {
        kind: "estimate.client_viewed",
        viewCount: 1,
        isFirstView: true,
        ...ref,
      });
    }
    if (input.decision?.signer) {
      await log(ago(input.decision.daysAgo), { client: input.decision.signer.name }, "estimate", estimate.id, rollup, {
        kind: "estimate.accepted_signed",
        signerName: input.decision.signer.name,
        signerEmail: input.decision.signer.email,
        totalContractValueCents: totals.totalContractValueCents,
        ...ref,
      });
    } else if (input.decision) {
      await log(ago(input.decision.daysAgo), { client: "Client" }, "estimate", estimate.id, rollup, {
        kind: "estimate.revision_requested",
        note: input.decision.note ?? null,
        ...ref,
      });
    }
    return {
      id: estimate.id,
      rootId: input.previous?.rootId ?? estimate.id,
      totalContractValueCents: totals.totalContractValueCents,
    };
  };

  const addFollowUp = async (input: {
    assignee: Person;
    type: FollowUpType;
    title: string;
    brief?: string;
    priority?: number;
    dueAt: Date;
    leadId?: string;
    dealId?: string;
    companyId?: string;
    estimateId?: string;
  }) => {
    const created = new Date(Math.min(input.dueAt.getTime(), NOW.getTime()) - 2 * DAY);
    const [row] = await tx
      .insert(followUps)
      .values({
        workspaceId: WORKSPACE_ID,
        assignedToUserId: input.assignee.id,
        createdByUserId: input.assignee.id,
        leadId: input.leadId ?? null,
        dealId: input.dealId ?? null,
        companyId: input.companyId ?? null,
        estimateId: input.estimateId ?? null,
        type: input.type,
        priority: input.priority ?? 2,
        title: input.title,
        contextBrief: input.brief ?? null,
        dueAt: input.dueAt,
        createdAt: created,
        updatedAt: created,
      })
      .returning({ id: followUps.id });
    if (!row) throw new Error(`failed to insert follow-up ${input.title}`);
    await log(created, input.assignee, "follow_up", row.id, { companyId: input.companyId ?? null, dealId: input.dealId ?? null }, {
      kind: "follow_up.created",
      type: input.type,
      dueAt: input.dueAt.toISOString(),
      assignedToUserId: input.assignee.id,
      origin: "manual",
    });
  };

  // --- Accounts and stakeholders ---------------------------------------------
  const meridian = await addCompany({
    name: "Meridian Freight Systems",
    domain: "meridianfreight.io",
    industry: "Logistics software",
    employeeBand: "201_1000",
    annualRevenueBand: "50m_250m",
    techStackTags: ["typescript", "postgres", "aws", "kafka"],
    owner: DANIEL,
    createdDaysAgo: 96,
    notes: "Replacing a 12-year-old dispatch system. Board has approved budget for FY27.",
    people: [
      { first: "Helena", last: "Brandt", title: "VP Engineering", role: "economic_buyer", primary: true },
      { first: "Arjun", last: "Mehta", title: "Principal Architect", role: "technical_evaluator" },
      { first: "Sofia", last: "Lindqvist", title: "Head of Procurement", role: "procurement_legal" },
    ],
  });
  const halcyon = await addCompany({
    name: "Halcyon Health",
    domain: "halcyonhealth.com",
    industry: "Digital health",
    employeeBand: "51_200",
    annualRevenueBand: "10m_50m",
    techStackTags: ["python", "gcp", "bigquery", "llm"],
    owner: MAYA,
    createdDaysAgo: 140,
    people: [
      { first: "Naomi", last: "Feld", title: "Chief Product Officer", role: "executive_sponsor", primary: true },
      { first: "Lucas", last: "Oyelaran", title: "Director of Data", role: "technical_evaluator" },
    ],
  });
  const kestrel = await addCompany({
    name: "Kestrel Pay",
    domain: "kestrelpay.com",
    industry: "Fintech",
    employeeBand: "51_200",
    annualRevenueBand: "10m_50m",
    techStackTags: ["react", "node", "kubernetes"],
    owner: DANIEL,
    createdDaysAgo: 61,
    people: [
      { first: "Imogen", last: "Clarke", title: "Head of Product Design", role: "product_champion", primary: true },
      { first: "Rafael", last: "Souza", title: "CTO", role: "economic_buyer" },
    ],
  });
  const tessera = await addCompany({
    name: "Tessera Robotics",
    domain: "tessera-robotics.com",
    industry: "Industrial automation",
    employeeBand: "1001_5000",
    annualRevenueBand: "250m_1b",
    techStackTags: ["rust", "ros", "azure", "computer-vision"],
    owner: MAYA,
    createdDaysAgo: 45,
    people: [
      { first: "Yuki", last: "Tanabe", title: "Director of Platform", role: "economic_buyer", primary: true },
      { first: "Elias", last: "Novak", title: "Staff Engineer", role: "influencer" },
    ],
  });
  const orchard = await addCompany({
    name: "Orchard Learning",
    domain: "orchardlearning.org",
    industry: "Education technology",
    employeeBand: "11_50",
    annualRevenueBand: "1m_10m",
    techStackTags: ["nextjs", "supabase"],
    owner: DANIEL,
    createdDaysAgo: 120,
    people: [{ first: "Grace", last: "Adeyemi", title: "Founder and CEO", role: "economic_buyer", primary: true }],
  });
  const vantage = await addCompany({
    name: "Vantage Underwriting",
    domain: "vantageuw.com",
    industry: "Insurance",
    employeeBand: "201_1000",
    annualRevenueBand: "50m_250m",
    techStackTags: ["java", "oracle", "aws"],
    owner: DANIEL,
    createdDaysAgo: 80,
    people: [
      { first: "Marcus", last: "Hale", title: "SVP Technology", role: "economic_buyer", primary: true },
      { first: "Deepa", last: "Iyer", title: "Enterprise Architect", role: "technical_evaluator" },
    ],
  });

  // --- Deals across the pipeline ---------------------------------------------
  const meridianBuild = await addDeal({
    companyId: meridian.id, contactId: meridian.people.Helena ?? "", owner: DANIEL,
    title: "Dispatch platform rebuild", serviceModel: "custom_build", pricingModel: "fixed_milestone",
    stage: "proposal_sent", oneTime: 412_000, mrr: 0, months: 0,
    createdDaysAgo: 52, stageEnteredDaysAgo: 6, lastActivityDaysAgo: 1, expectedCloseInDays: 18,
  });
  const halcyonRetainer = await addDeal({
    companyId: halcyon.id, contactId: halcyon.people.Naomi ?? "", owner: MAYA,
    title: "Clinical summarisation: AI platform retainer", serviceModel: "ai_cloud_retainer", pricingModel: "hybrid",
    stage: "legal_negotiation", oneTime: 48_000, mrr: 26_000, months: 12,
    createdDaysAgo: 70, stageEnteredDaysAgo: 9, lastActivityDaysAgo: 2, expectedCloseInDays: 9,
  });
  const kestrelDesign = await addDeal({
    companyId: kestrel.id, contactId: kestrel.people.Imogen ?? "", owner: DANIEL,
    title: "Merchant dashboard redesign", serviceModel: "ui_ux_engagement", pricingModel: "fixed_milestone",
    stage: "technical_scoping", oneTime: 86_000, mrr: 0, months: 0,
    createdDaysAgo: 24, stageEnteredDaysAgo: 8, lastActivityDaysAgo: 3, expectedCloseInDays: 30,
  });
  await addDeal({
    companyId: tessera.id, contactId: tessera.people.Yuki ?? "", owner: MAYA,
    title: "Vision pipeline: staff augmentation", serviceModel: "staff_augmentation", pricingModel: "time_and_materials",
    stage: "discovery", oneTime: 0, mrr: 54_000, months: 6,
    createdDaysAgo: 31, stageEnteredDaysAgo: 31, lastActivityDaysAgo: 23, expectedCloseInDays: 40,
  });
  await addDeal({
    companyId: vantage.id, contactId: vantage.people.Marcus ?? "", owner: DANIEL,
    title: "Underwriting workbench discovery sprint", serviceModel: "discovery_sprint", pricingModel: "fixed_milestone",
    stage: "discovery", oneTime: 32_000, mrr: 0, months: 0,
    createdDaysAgo: 9, stageEnteredDaysAgo: 9, lastActivityDaysAgo: 2, expectedCloseInDays: 21,
  });
  await addDeal({
    companyId: kestrel.id, contactId: kestrel.people.Rafael ?? "", owner: DANIEL,
    title: "Ledger service hardening", serviceModel: "custom_build", pricingModel: "time_and_materials",
    stage: "technical_scoping", oneTime: 140_000, mrr: 0, months: 0,
    createdDaysAgo: 40, stageEnteredDaysAgo: 22, lastActivityDaysAgo: 19, expectedCloseInDays: -4,
  });
  const orchardWon = await addDeal({
    companyId: orchard.id, contactId: orchard.people.Grace ?? "", owner: DANIEL,
    title: "Learner progress app: MVP build", serviceModel: "custom_build", pricingModel: "fixed_milestone",
    stage: "closed_won", oneTime: 118_000, mrr: 0, months: 0,
    createdDaysAgo: 88, stageEnteredDaysAgo: 17, lastActivityDaysAgo: 17, expectedCloseInDays: null,
    winLossReason: "Proposal accepted by client",
  });
  await addDeal({
    companyId: halcyon.id, contactId: halcyon.people.Lucas ?? "", owner: MAYA,
    title: "Data platform managed operations", serviceModel: "ai_cloud_retainer", pricingModel: "monthly_retainer",
    stage: "closed_won", oneTime: 0, mrr: 14_500, months: 12,
    createdDaysAgo: 130, stageEnteredDaysAgo: 48, lastActivityDaysAgo: 48, expectedCloseInDays: null,
    winLossReason: "Incumbent on the analytics work; trusted team",
  });
  await addDeal({
    companyId: vantage.id, contactId: vantage.people.Deepa ?? "", owner: DANIEL,
    title: "Claims portal modernisation", serviceModel: "custom_build", pricingModel: "fixed_milestone",
    stage: "closed_lost", oneTime: 260_000, mrr: 0, months: 0,
    createdDaysAgo: 75, stageEnteredDaysAgo: 12, lastActivityDaysAgo: 12, expectedCloseInDays: null,
    lostAtStage: "proposal_sent", winLossReason: "Price", competitorName: "Larger offshore integrator",
  });
  await addDeal({
    companyId: tessera.id, contactId: tessera.people.Elias ?? "", owner: MAYA,
    title: "Operator console UX audit", serviceModel: "ui_ux_engagement", pricingModel: "fixed_milestone",
    stage: "closed_lost", oneTime: 38_000, mrr: 0, months: 0,
    createdDaysAgo: 58, stageEnteredDaysAgo: 30, lastActivityDaysAgo: 30, expectedCloseInDays: null,
    lostAtStage: "technical_scoping", winLossReason: "No decision", 
  });

  // --- Estimates: a v1 -> v2 lineage, a signed SOW, and work in progress -----
  const ASSUMPTIONS =
    "- Client provides a product owner with decision authority, available 6 hours a week.\n- Third-party licences and cloud consumption are billed at cost and are not included.\n- Two rounds of revisions per milestone. Further rounds are billed at the day rate.\n- Out of scope: data migration from systems not listed, penetration testing by an external firm.";

  const meridianV1 = await addEstimate({
    deal: meridianBuild, author: PRIYA, estimateNumber: "EST-2026-0001", versionNumber: 1,
    title: "Dispatch platform rebuild: statement of work", status: "superseded", isLatest: false,
    pricingModel: "fixed_milestone", discountBps: 0, contractMonths: 0,
    createdDaysAgo: 20, sentDaysAgo: 16, viewCount: 4, validForDays: 30,
    decision: { daysAgo: 12, note: "Please phase the data platform work so we can go live with dispatch first." },
    summary: "A ground-up rebuild of the dispatch platform on an event-driven architecture, delivered in four milestones over 28 weeks.",
    assumptions: ASSUMPTIONS,
    lines: [
      { category: "discovery_architecture", title: "Architecture and domain discovery", description: "Event storming, target architecture, delivery plan.", unit: "sprint", quantity: 2, rate: 24_000, cost: 13_500 },
      { category: "backend_platform", title: "Dispatch core services", description: "Order, routing and assignment services with an event backbone.", unit: "sprint", quantity: 8, rate: 26_000, cost: 15_000 },
      { category: "frontend_engineering", title: "Dispatcher console", description: "Real-time board, map view, exception handling.", unit: "sprint", quantity: 5, rate: 22_000, cost: 12_500 },
      { category: "ai_data_engineering", title: "Analytics data platform", description: "Warehouse, ingestion pipelines, operational dashboards.", unit: "sprint", quantity: 3, rate: 25_000, cost: 15_000 },
      { category: "qa_security", title: "QA automation and security review", description: "End-to-end suite, threat model, hardening.", unit: "sprint", quantity: 1.5, rate: 20_000, cost: 11_000 },
    ],
  });
  const meridianV2 = await addEstimate({
    deal: meridianBuild, author: PRIYA, estimateNumber: "EST-2026-0001", versionNumber: 2,
    previous: meridianV1, title: "Dispatch platform rebuild: statement of work", status: "client_viewed", isLatest: true,
    pricingModel: "fixed_milestone", discountBps: 300, contractMonths: 0,
    createdDaysAgo: 10, sentDaysAgo: 6, viewCount: 3, validForDays: 30,
    summary: "A ground-up rebuild of the dispatch platform, phased so dispatch goes live first. The analytics data platform is offered as an optional second phase.",
    assumptions: ASSUMPTIONS,
    lines: [
      { category: "discovery_architecture", title: "Architecture and domain discovery", description: "Event storming, target architecture, delivery plan.", unit: "sprint", quantity: 2, rate: 24_000, cost: 13_500 },
      { category: "backend_platform", title: "Dispatch core services", description: "Order, routing and assignment services with an event backbone.", unit: "sprint", quantity: 8, rate: 26_000, cost: 15_000 },
      { category: "frontend_engineering", title: "Dispatcher console", description: "Real-time board, map view, exception handling.", unit: "sprint", quantity: 5, rate: 22_000, cost: 12_500 },
      { category: "qa_security", title: "QA automation and security review", description: "End-to-end suite, threat model, hardening.", unit: "sprint", quantity: 1.5, rate: 20_000, cost: 11_000 },
      { category: "project_management", title: "Delivery management", description: "Weekly steering, risk log, release coordination.", unit: "month", quantity: 6.5, rate: 6_000, cost: 3_800 },
      { category: "ai_data_engineering", title: "Phase 2: analytics data platform", description: "Warehouse, ingestion pipelines, operational dashboards.", unit: "sprint", quantity: 3, rate: 25_000, cost: 15_000, optional: true },
    ],
  });
  const halcyonSow = await addEstimate({
    deal: halcyonRetainer, author: PRIYA, estimateNumber: "EST-2026-0002", versionNumber: 1,
    title: "Clinical summarisation platform: build and run", status: "sent", isLatest: true,
    pricingModel: "hybrid", discountBps: 0, contractMonths: 12,
    createdDaysAgo: 13, sentDaysAgo: 2, viewCount: 0, validForDays: 21,
    summary: "A six-week build of the summarisation pipeline followed by a twelve-month managed retainer covering model operations, evaluation and on-call.",
    assumptions: ASSUMPTIONS,
    lines: [
      { category: "discovery_architecture", title: "Discovery sprint", description: "Clinical workflow mapping, evaluation set design, risk review.", unit: "sprint", quantity: 1, rate: 18_000, cost: 9_500 },
      { category: "ai_data_engineering", title: "Summarisation pipeline build", description: "Retrieval, prompt orchestration, evaluation harness, guardrails.", unit: "sprint", quantity: 1.5, rate: 20_000, cost: 12_000 },
      { category: "managed_retainer", title: "Model operations and evaluation", description: "Weekly eval runs, drift monitoring, prompt and model updates.", unit: "month", quantity: 1, rate: 17_500, cost: 9_800, recurring: true },
      { category: "cloud_devops", title: "Platform SRE and on-call", description: "99.9% availability target, incident response within 30 minutes.", unit: "month", quantity: 1, rate: 8_500, cost: 4_600, recurring: true },
    ],
  });
  await addEstimate({
    deal: orchardWon, author: PRIYA, estimateNumber: "EST-2026-0003", versionNumber: 1,
    title: "Learner progress app: MVP statement of work", status: "accepted_signed", isLatest: true,
    pricingModel: "fixed_milestone", discountBps: 0, contractMonths: 0,
    createdDaysAgo: 30, sentDaysAgo: 24, viewCount: 5, validForDays: 30,
    decision: { daysAgo: 17, signer: { name: "Grace Adeyemi", email: "grace.adeyemi@orchardlearning.org" } },
    summary: "A twelve-week MVP of the learner progress app for web and mobile web.",
    assumptions: ASSUMPTIONS,
    lines: [
      { category: "ui_ux_design", title: "Product design", description: "Flows, design system, usability test round.", unit: "sprint", quantity: 2, rate: 16_000, cost: 9_000 },
      { category: "frontend_engineering", title: "Web application", description: "Learner and teacher experiences.", unit: "sprint", quantity: 3, rate: 18_000, cost: 10_500 },
      { category: "backend_platform", title: "API and data model", description: "Progress tracking, cohorts, reporting.", unit: "sprint", quantity: 2, rate: 16_000, cost: 9_500 },
    ],
  });
  await addEstimate({
    deal: kestrelDesign, author: PRIYA, estimateNumber: "EST-2026-0004", versionNumber: 1,
    title: "Merchant dashboard redesign", status: "internal_review", isLatest: true,
    pricingModel: "fixed_milestone", discountBps: 0, contractMonths: 0,
    createdDaysAgo: 3, validForDays: 30,
    summary: "Research, redesign and front-end delivery of the merchant dashboard.",
    assumptions: ASSUMPTIONS,
    lines: [
      { category: "ui_ux_design", title: "Research and redesign", description: "Merchant interviews, IA, high-fidelity designs.", unit: "sprint", quantity: 2.5, rate: 17_000, cost: 9_200 },
      { category: "frontend_engineering", title: "Dashboard implementation", description: "Component library and core views.", unit: "sprint", quantity: 2, rate: 20_000, cost: 11_500 },
      { category: "qa_security", title: "Accessibility audit", description: "WCAG 2.2 AA review and remediation.", unit: "day", quantity: 4.5, rate: 1_400, cost: 800 },
    ],
  });

  // --- Leads in every triage state -------------------------------------------
  const addLead = async (input: {
    contactName: string; email: string; title: string; company: string; domain: string;
    source: LeadSource; serviceModel: ServiceModel; status: LeadStatus;
    budget: [number, number] | null; problem: string; tags: string[];
    assignee: Person | null; createdHoursAgo: number; contactedHoursAgo?: number;
    disqualifiedReason?: string; nurtureInDays?: number;
  }) => {
    const created = new Date(NOW.getTime() - input.createdHoursAgo * HOUR);
    const [lead] = await tx
      .insert(leads)
      .values({
        workspaceId: WORKSPACE_ID,
        contactName: input.contactName,
        contactEmail: input.email,
        contactJobTitle: input.title,
        companyName: input.company,
        companyDomain: input.domain,
        source: input.source,
        serviceModel: input.serviceModel,
        status: input.status,
        estimatedBudgetMinCents: input.budget ? dollars(input.budget[0]) : null,
        estimatedBudgetMaxCents: input.budget ? dollars(input.budget[1]) : null,
        targetStartDate: isoDate(ahead(45)),
        problemStatement: input.problem,
        techRequirementsTags: input.tags,
        assignedToUserId: input.assignee?.id ?? null,
        slaDueAt: new Date(created.getTime() + 24 * HOUR),
        firstContactedAt:
          input.contactedHoursAgo === undefined ? null : new Date(NOW.getTime() - input.contactedHoursAgo * HOUR),
        disqualifiedReason: input.disqualifiedReason ?? null,
        nurtureRevisitAt: input.nurtureInDays === undefined ? null : ahead(input.nurtureInDays),
        createdAt: created,
        updatedAt: created,
      })
      .returning({ id: leads.id });
    if (!lead) throw new Error(`failed to insert lead ${input.company}`);
    await log(created, input.assignee ?? "system", "lead", lead.id, {}, {
      kind: "lead.created",
      source: input.source,
      serviceModel: input.serviceModel,
      capturedVia: input.source === "inbound_website" ? "web_form" : "manual",
    });
    if (input.status !== "unassigned" && input.assignee) {
      await log(new Date(created.getTime() + 2 * HOUR), input.assignee, "lead", lead.id, {}, {
        kind: "lead.status_changed",
        from: "unassigned",
        to: input.status,
        reason: input.disqualifiedReason ?? null,
      });
    }
    return lead.id;
  };

  const brightwell = await addLead({
    contactName: "Owen Fitzgerald", email: "owen@brightwellenergy.com", title: "Head of Digital", company: "Brightwell Energy", domain: "brightwellenergy.com",
    source: "inbound_website", serviceModel: "custom_build", status: "unassigned", budget: [150_000, 300_000],
    problem: "We need a customer portal for commercial solar customers: usage, billing and outage reporting. Our current vendor missed two deadlines.",
    tags: ["react", "aws", "sso"], assignee: null, createdHoursAgo: 31,
  });
  const lumen = await addLead({
    contactName: "Anika Rao", email: "anika.rao@lumenbio.ai", title: "VP Data Science", company: "Lumen Bio", domain: "lumenbio.ai",
    source: "referral", serviceModel: "ai_cloud_retainer", status: "unassigned", budget: [20_000, 35_000],
    problem: "Looking for a partner to run and evaluate our literature-mining models in production. Referred by Naomi at Halcyon.",
    tags: ["llm", "gcp", "evaluation"], assignee: null, createdHoursAgo: 5,
  });
  const fathom = await addLead({
    contactName: "Caleb Stone", email: "caleb@fathomanalytics.co", title: "CTO", company: "Fathom Analytics", domain: "fathomanalytics.co",
    source: "linkedin", serviceModel: "staff_augmentation", status: "attempting_contact", budget: [40_000, 60_000],
    problem: "Need two senior backend engineers for six months while we hire.", tags: ["go", "postgres"],
    assignee: DANIEL, createdHoursAgo: 70, contactedHoursAgo: 60,
  });
  const quill = await addLead({
    contactName: "Beatrice Lang", email: "b.lang@quillpublishing.com", title: "Director of Product", company: "Quill Publishing", domain: "quillpublishing.com",
    source: "clutch_directory", serviceModel: "ui_ux_engagement", status: "discovery_scheduled", budget: [60_000, 90_000],
    problem: "Redesign of our author submission workflow. Discovery call booked for Thursday.", tags: ["design-system", "accessibility"],
    assignee: DANIEL, createdHoursAgo: 120, contactedHoursAgo: 110,
  });
  await addLead({
    contactName: "Henrik Dahl", email: "henrik@nordvikmarine.no", title: "IT Manager", company: "Nordvik Marine", domain: "nordvikmarine.no",
    source: "outbound_abm", serviceModel: "discovery_sprint", status: "nurture", budget: null,
    problem: "Interested in a fleet maintenance platform but budget is not released until Q2.", tags: ["iot"],
    assignee: MAYA, createdHoursAgo: 400, contactedHoursAgo: 380, nurtureInDays: 60,
  });
  await addLead({
    contactName: "Sam Whitlock", email: "sam@pixelpony.games", title: "Founder", company: "Pixel Pony Games", domain: "pixelpony.games",
    source: "inbound_website", serviceModel: "custom_build", status: "disqualified", budget: [5_000, 8_000],
    problem: "Want a full multiplayer game backend.", tags: ["unity"],
    assignee: DANIEL, createdHoursAgo: 200, contactedHoursAgo: 190, disqualifiedReason: "Budget an order of magnitude below scope",
  });
  await addLead({
    contactName: "Rosa Benitez", email: "rosa.benitez@civicledger.gov", title: "Program Manager", company: "Civic Ledger Office", domain: "civicledger.gov",
    source: "partner", serviceModel: "custom_build", status: "attempting_contact", budget: [200_000, 450_000],
    problem: "Grant management system replacement. Procurement requires a fixed-price response.", tags: ["dotnet", "azure", "fedramp"],
    assignee: MAYA, createdHoursAgo: 52, contactedHoursAgo: 40,
  });

  // --- Follow-ups: overdue, due today, upcoming ------------------------------
  await addFollowUp({ assignee: DANIEL, type: "initial_triage", priority: 1, title: "First response: Brightwell Energy", dueAt: ago(0, 7), leadId: brightwell });
  await addFollowUp({ assignee: DANIEL, type: "initial_triage", priority: 1, title: "First response: Lumen Bio", dueAt: ahead(0, 19), leadId: lumen });
  await addFollowUp({ assignee: DANIEL, type: "general_touchpoint", title: "Second call attempt: Fathom Analytics", brief: "Left a voicemail on Tuesday. Try Caleb's mobile.", dueAt: ago(1, 3), leadId: fathom });
  await addFollowUp({ assignee: DANIEL, type: "discovery_prep", title: "Prepare discovery agenda for Quill Publishing", brief: "Bring the submission-flow teardown and two comparable case studies.", dueAt: ahead(0, 4), leadId: quill });
  await addFollowUp({ assignee: DANIEL, type: "proposal_walkthrough", priority: 1, title: "Walk Helena through EST-2026-0001 v2", brief: "She has opened v2 three times. Confirm phase 2 is understood as optional.", dueAt: ago(2), dealId: meridianBuild.id, companyId: meridian.id, estimateId: meridianV2.id });
  await addFollowUp({ assignee: MAYA, type: "contract_redline", priority: 1, title: "Return MSA redlines to Halcyon legal", brief: "Liability cap and data-processing addendum are the open points.", dueAt: ahead(0, 2), dealId: halcyonRetainer.id, companyId: halcyon.id });
  await addFollowUp({ assignee: MAYA, type: "proposal_walkthrough", title: "Confirm Halcyon received EST-2026-0002", dueAt: ahead(1), dealId: halcyonRetainer.id, companyId: halcyon.id, estimateId: halcyonSow.id });
  await addFollowUp({ assignee: MAYA, type: "stale_deal_check", title: "Tessera has gone quiet: re-engage Yuki", brief: "No reply since the capability deck. Offer a 30-minute technical session.", dueAt: ago(4), companyId: tessera.id });
  await addFollowUp({ assignee: PRIYA, type: "general_touchpoint", title: "Finish scope notes for Kestrel ledger hardening", dueAt: ahead(3), companyId: kestrel.id });
  await addFollowUp({ assignee: MAYA, type: "retainer_renewal", priority: 3, title: "Plan renewal conversation: Halcyon data platform", dueAt: ahead(12), companyId: halcyon.id });

  // --- Conversation history on the flagship account --------------------------
  const meridianRollup = { companyId: meridian.id, dealId: meridianBuild.id };
  await log(ago(44), DANIEL, "deal", meridianBuild.id, meridianRollup, {
    kind: "meeting.logged",
    heldAt: ago(44).toISOString(),
    attendeeContactIds: [meridian.people.Helena ?? "", meridian.people.Arjun ?? ""],
    summary: "Discovery workshop. Pain is dispatcher context-switching across four tools. Go-live target is before peak season.",
  });
  await log(ago(30), PRIYA, "deal", meridianBuild.id, meridianRollup, {
    kind: "note.added",
    body: "Arjun wants an event backbone they can run themselves. Kafka is already in place; no appetite for a managed bus.",
  });
  await log(ago(11), DANIEL, "deal", meridianBuild.id, meridianRollup, {
    kind: "call.logged",
    outcome: "connected",
    durationMinutes: 25,
    summary: "Helena confirmed budget for phase 1 this fiscal year. Phase 2 depends on the January board meeting.",
  });
  await log(ago(1), DANIEL, "deal", meridianBuild.id, meridianRollup, {
    kind: "email.logged",
    direction: "outbound",
    subject: "Phase 1 timeline and team",
    summary: "Sent the staffing plan and named leads for each milestone.",
  });

  return shareLinks;
}

async function main(): Promise<void> {
  const shareLinks = await withTransaction(seed);
  console.log("Seeded workspace: Northlight Labs");
  console.log(`Sign in at ${env.BETTER_AUTH_URL}/sign-in with any of:`);
  for (const person of TEAM) console.log(`  ${person.email}  (${person.role})`);
  console.log(`Password for all demo users: ${DEMO_PASSWORD}`);
  console.log("Client portal links (shown once; only hashes are stored):");
  for (const link of shareLinks) console.log(`  ${link}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
