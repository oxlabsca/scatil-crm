import { z } from "zod";

import {
  API_KEY_KINDS,
  API_SCOPES,
  activityEntityTypeEnum,
  billingUnitEnum,
  dealStageEnum,
  followUpTypeEnum,
  leadSourceEnum,
  leadStatusEnum,
  pricingModelEnum,
  scopeCategoryEnum,
  serviceModelEnum,
  stakeholderRoleEnum,
  workspaceRoleEnum,
} from "@/db/schema";

import { MAX_SAFE_CENTS } from "./money";

// Input contracts shared by Server Actions (runtime validation) and client
// forms (types only: import with `import type` from client components so the
// schema objects stay out of the browser bundle).

const id = z.uuid();
const version = z.number().int().min(1);
const cents = z.number().int().min(0).max(MAX_SAFE_CENTS);
const bps = z.number().int().min(0).max(10_000);
const months = z.number().int().min(0).max(120);
const isoDate = z.iso.date();
const requiredText = (max: number) => z.string().trim().min(1, "Required").max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === null || value === "" ? null : value));
const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .nullable()
  .transform((value) => (value === null || value === "" ? null : value))
  .refine((value) => value === null || z.email().safeParse(value).success, "Enter a valid email address");
const tags = z
  .array(z.string().trim().toLowerCase().min(1).max(40))
  .max(20)
  .transform((values) => [...new Set(values)]);

// --- Leads -------------------------------------------------------------------

export const createLeadInput = z
  .object({
    contactName: optionalText(160),
    contactEmail: optionalEmail,
    contactJobTitle: optionalText(160),
    companyName: optionalText(200),
    companyDomain: optionalText(253),
    source: z.enum(leadSourceEnum.enumValues),
    serviceModel: z.enum(serviceModelEnum.enumValues).nullable(),
    estimatedBudgetMinCents: cents.nullable(),
    estimatedBudgetMaxCents: cents.nullable(),
    targetStartDate: isoDate.nullable(),
    problemStatement: optionalText(4000),
    techRequirementsTags: tags,
    assignToMe: z.boolean(),
  })
  .refine((v) => v.contactEmail !== null || v.contactName !== null || v.companyName !== null, {
    message: "Enter at least a contact name, an email or a company",
    path: ["contactName"],
  })
  .refine(
    (v) =>
      v.estimatedBudgetMinCents === null ||
      v.estimatedBudgetMaxCents === null ||
      v.estimatedBudgetMinCents <= v.estimatedBudgetMaxCents,
    { message: "Maximum budget must be at least the minimum", path: ["estimatedBudgetMaxCents"] },
  );
export type CreateLeadInput = z.input<typeof createLeadInput>;

export const transitionLeadInput = z.object({
  id,
  version,
  to: z.enum(leadStatusEnum.enumValues),
  disqualifiedReason: optionalText(500),
  nurtureRevisitAt: isoDate.nullable(),
});
export type TransitionLeadInput = z.input<typeof transitionLeadInput>;

export const assignLeadInput = z.object({ id, version, assigneeUserId: z.string().min(1).nullable() });

export const convertLeadInput = z.object({
  leadId: id,
  version,
  companyName: requiredText(200),
  companyDomain: optionalText(253),
  contactFirstName: requiredText(80),
  contactLastName: optionalText(80),
  contactEmail: optionalEmail,
  contactJobTitle: optionalText(160),
  stakeholderRole: z.enum(stakeholderRoleEnum.enumValues).nullable(),
  dealTitle: requiredText(200),
  serviceModel: z.enum(serviceModelEnum.enumValues),
  pricingModel: z.enum(pricingModelEnum.enumValues),
  oneTimeValueCents: cents,
  monthlyRetainerCents: cents,
  retainerMonths: months,
  expectedCloseDate: isoDate.nullable(),
});
export type ConvertLeadInput = z.input<typeof convertLeadInput>;

// --- Companies and contacts --------------------------------------------------

const companyFields = {
  name: requiredText(200),
  domain: optionalText(253),
  industry: optionalText(120),
  employeeBand: z.enum(["1_10", "11_50", "51_200", "201_1000", "1001_5000", "5001_plus"]).nullable(),
  annualRevenueBand: z
    .enum(["under_1m", "1m_10m", "10m_50m", "50m_250m", "250m_1b", "over_1b"])
    .nullable(),
  techStackTags: tags,
  websiteUrl: optionalText(500),
  billingEmail: optionalEmail,
  notes: optionalText(4000),
};

export const createCompanyInput = z.object(companyFields);
export type CreateCompanyInput = z.input<typeof createCompanyInput>;

export const updateCompanyInput = z.object({ id, version, ...companyFields });
export type UpdateCompanyInput = z.input<typeof updateCompanyInput>;

export const createContactInput = z.object({
  companyId: id,
  firstName: requiredText(80),
  lastName: optionalText(80),
  email: optionalEmail,
  phone: optionalText(40),
  jobTitle: optionalText(160),
  stakeholderRole: z.enum(stakeholderRoleEnum.enumValues).nullable(),
  isPrimary: z.boolean(),
});
export type CreateContactInput = z.input<typeof createContactInput>;

// --- Deals -------------------------------------------------------------------

export const createDealInput = z.object({
  companyId: id,
  primaryContactId: id.nullable(),
  title: requiredText(200),
  serviceModel: z.enum(serviceModelEnum.enumValues),
  pricingModel: z.enum(pricingModelEnum.enumValues),
  oneTimeValueCents: cents,
  monthlyRetainerCents: cents,
  retainerMonths: months,
  expectedCloseDate: isoDate.nullable(),
});
export type CreateDealInput = z.input<typeof createDealInput>;

export const moveDealStageInput = z.object({
  id,
  version,
  to: z.enum(dealStageEnum.enumValues),
  winLossReason: optionalText(200),
  winLossNotes: optionalText(2000),
  competitorName: optionalText(160),
});
export type MoveDealStageInput = z.input<typeof moveDealStageInput>;

export const updateDealInput = z.object({
  id,
  version,
  title: requiredText(200),
  oneTimeValueCents: cents,
  monthlyRetainerCents: cents,
  retainerMonths: months,
  probabilityBps: bps,
  expectedCloseDate: isoDate.nullable(),
});
export type UpdateDealInput = z.input<typeof updateDealInput>;

// --- Estimates ---------------------------------------------------------------

export const estimateLineInput = z
  .object({
    category: z.enum(scopeCategoryEnum.enumValues),
    title: requiredText(200),
    description: optionalText(4000),
    billingUnit: z.enum(billingUnitEnum.enumValues),
    isRecurring: z.boolean(),
    quantityHundredths: z.number().int().min(1, "Quantity must be above zero").max(100_000_000),
    unitPriceCents: cents,
    internalUnitCostCents: cents,
    optionalItem: z.boolean(),
    isSelected: z.boolean(),
  })
  .refine((line) => !line.isRecurring || line.billingUnit === "month", {
    message: "Recurring lines are billed per month",
    path: ["billingUnit"],
  })
  .refine((line) => line.optionalItem || line.isSelected, {
    message: "Only optional items can be deselected",
    path: ["isSelected"],
  });
export type EstimateLinePayload = z.input<typeof estimateLineInput>;

export const estimatePayload = z.object({
  title: requiredText(200),
  executiveSummary: optionalText(8000),
  assumptionsAndExclusions: optionalText(8000),
  pricingModel: z.enum(pricingModelEnum.enumValues),
  discountBps: bps,
  taxBps: bps,
  contractMonths: months,
  validUntil: isoDate.nullable(),
  lines: z.array(estimateLineInput).min(1, "Add at least one line item").max(100),
});
export type EstimatePayload = z.input<typeof estimatePayload>;

export const createEstimateInput = z.object({
  dealId: id,
  idempotencyKey: z.uuid(),
  payload: estimatePayload,
});
export const saveEstimateInput = z.object({ id, version, payload: estimatePayload });
export const estimateRefInput = z.object({ id, version });
export const returnEstimateInput = z.object({ id, version, comment: optionalText(1000) });
export const sendEstimateInput = z.object({
  id,
  version,
  recipientEmail: optionalEmail,
  message: optionalText(2000),
});
export const reviseEstimateInput = z.object({
  id,
  version,
  reason: optionalText(500),
  idempotencyKey: z.uuid(),
});

// --- Follow-ups --------------------------------------------------------------

export const createFollowUpInput = z
  .object({
    leadId: id.nullable(),
    dealId: id.nullable(),
    companyId: id.nullable(),
    estimateId: id.nullable(),
    type: z.enum(followUpTypeEnum.enumValues),
    priority: z.number().int().min(1).max(3),
    title: requiredText(200),
    contextBrief: optionalText(2000),
    dueAt: z.iso.datetime({ offset: true }),
    assignedToUserId: z.string().min(1).nullable(),
  })
  .refine((v) => [v.leadId, v.dealId, v.companyId, v.estimateId].some((target) => target !== null), {
    message: "A follow-up must be linked to a record",
    path: ["title"],
  });
export type CreateFollowUpInput = z.input<typeof createFollowUpInput>;

export const SNOOZE_PRESETS = ["1d", "3d", "next_monday"] as const;
export type SnoozePreset = (typeof SNOOZE_PRESETS)[number];

export const snoozeFollowUpInput = z.object({ id, version, preset: z.enum(SNOOZE_PRESETS) });

export const completeFollowUpInput = z.object({
  id,
  version,
  outcomeSummary: optionalText(2000),
  nextInDays: z.number().int().min(1).max(365).nullable(),
  nextTitle: optionalText(200),
});
export type CompleteFollowUpInput = z.input<typeof completeFollowUpInput>;

export const followUpRefInput = z.object({ id, version });

// --- Notes -------------------------------------------------------------------

export const addNoteInput = z.object({
  entityType: z.enum(activityEntityTypeEnum.enumValues),
  entityId: id,
  body: requiredText(4000),
});

// --- Workspace ---------------------------------------------------------------

export const createWorkspaceInput = z.object({ name: requiredText(80) });
export const switchWorkspaceInput = z.object({ workspaceId: z.string().min(1) });
export const updateWorkspaceInput = z.object({
  name: requiredText(80),
  defaultCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter ISO code"),
  defaultTaxBps: bps,
  slaResponseHours: z.number().int().min(1).max(720),
  staleDealThresholdDays: z.number().int().min(1).max(365),
});
export const addMemberInput = z.object({
  email: z.email().trim().toLowerCase(),
  role: z.enum(workspaceRoleEnum.enumValues),
});
export const revokeInvitationInput = z.object({ invitationId: z.string().min(1) });
export const changeMemberRoleInput = z.object({
  memberId: z.string().min(1),
  role: z.enum(workspaceRoleEnum.enumValues),
});
export const removeMemberInput = z.object({ memberId: z.string().min(1) });

// --- Public client portal ----------------------------------------------------

// 32 random bytes, base64url: 43 characters. Rejecting other shapes up front
// keeps malformed probes from reaching the database.
const shareToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid link");

export const portalTokenInput = z.object({ token: shareToken });
export const acceptEstimateInput = z.object({
  token: shareToken,
  signerName: requiredText(160),
  signerEmail: z.email("Enter a valid email address").trim().toLowerCase(),
  agreed: z.literal(true, "Confirm that you are authorised to accept"),
});
export const requestRevisionInput = z.object({
  token: shareToken,
  note: requiredText(2000),
  decline: z.boolean(),
});

export const searchInput = z.object({ query: z.string().trim().max(80) });

// --- API keys -----------------------------------------------------------------

const webOrigin = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .transform((value, context) => {
    // Browsers send an origin as scheme://host[:port] with no path, so that is
    // the only form worth storing; anything else could never match.
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      // A real site has a dotted host; "localhost" is allowed for development.
      const plausibleHost = url.hostname === "localhost" || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname);
      if ((url.protocol === "https:" || url.protocol === "http:") && plausibleHost) return url.origin;
    } catch {
      // Reported below.
    }
    context.addIssue({ code: "custom", message: `"${value}" is not a web origin such as https://www.example.com` });
    return z.NEVER;
  });

export const createApiKeyInput = z
  .object({
    name: requiredText(80),
    kind: z.enum(API_KEY_KINDS),
    scopes: z.array(z.enum(API_SCOPES)).max(API_SCOPES.length),
    allowedOrigins: z.array(webOrigin).max(20).transform((values) => [...new Set(values)]),
  })
  .refine((value) => value.kind !== "secret" || value.scopes.length > 0, {
    message: "Choose at least one permission",
    path: ["scopes"],
  })
  .refine((value) => value.kind !== "publishable" || value.allowedOrigins.length > 0, {
    message: "Add at least one website this key may be used from",
    path: ["allowedOrigins"],
  });
export type CreateApiKeyInput = z.input<typeof createApiKeyInput>;

export const revokeApiKeyInput = z.object({ id });
