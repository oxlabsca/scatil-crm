"use client";

import Link from "next/link";
import { useQueryStates } from "nuqs";
import { useState, type FormEvent } from "react";

import { AddFollowUpButton, NoteComposer } from "@/components/follow-ups/record-tools";
import { LeadStatusBadge, Money, SlaBadge } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { Tag } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, SlideOverDrawer } from "@/components/ui/dialog";
import { Field, FormError, Input, Select } from "@/components/ui/form";
import { Facts, MicroLabel } from "@/components/ui/panel";
import type { LeadStatus, PricingModel, ServiceModel, StakeholderRole } from "@/db/schema";
import {
  LEAD_SOURCE_LABELS,
  PRICING_MODEL_LABELS,
  SERVICE_MODEL_LABELS,
  STAKEHOLDER_ROLE_LABELS,
} from "@/domain/labels";
import { parseMoneyToCents } from "@/domain/money";
import { LEAD_TRANSITIONS } from "@/domain/state-machines";
import { formatDate } from "@/lib/dates";
import { splitName } from "@/lib/normalize";
import { entriesOf, isKey } from "@/lib/options";
import { INSPECT_OPTIONS, leadsParams } from "@/lib/search-params";
import { useAction } from "@/lib/use-action";
import { assignLeadAction, convertLeadToDealAction, transitionLeadAction } from "@/server/actions/leads";
import type { LeadDetail } from "@/server/repositories/leads";

const TRANSITION_LABELS: Record<LeadStatus, string> = {
  unassigned: "Reopen",
  attempting_contact: "Start outreach",
  discovery_scheduled: "Discovery scheduled",
  nurture: "Move to nurture",
  disqualified: "Disqualify",
  qualified_converted: "Convert",
};

export function LeadInspector({
  detail,
  slaWindowHours,
  now,
  currentUserId,
  canWrite,
  canNote,
}: {
  detail: LeadDetail;
  slaWindowHours: number;
  now: Date;
  currentUserId: string;
  canWrite: boolean;
  canNote: boolean;
}) {
  const { lead } = detail;
  const [, setParams] = useQueryStates(leadsParams, INSPECT_OPTIONS);
  const [prompt, setPrompt] = useState<"nurture" | "disqualified" | null>(null);
  const [converting, setConverting] = useState(false);
  const close = () => void setParams({ inspect: null });

  const transition = useAction(transitionLeadAction, { onSuccess: () => setPrompt(null) });
  const assign = useAction(assignLeadAction, { successMessage: "Assigned to you" });

  const move = (to: LeadStatus) => {
    if (to === "nurture" || to === "disqualified") {
      setPrompt(to);
      return;
    }
    void transition.run({ id: lead.id, version: lead.version, to, disqualifiedReason: null, nurtureRevisitAt: null });
  };

  // The buttons offered are exactly the transitions the state machine allows
  // from the current status. Conversion has its own flow.
  const nextStatuses = LEAD_TRANSITIONS[lead.status].filter((status) => status !== "qualified_converted");
  const canConvert = LEAD_TRANSITIONS[lead.status].includes("qualified_converted");
  const title = lead.companyName ?? lead.contactName ?? lead.contactEmail ?? "Lead";

  return (
    <SlideOverDrawer open onClose={close} title={title} description={lead.contactName && lead.companyName ? lead.contactName : undefined}>
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <LeadStatusBadge status={lead.status} />
          {lead.status === "unassigned" || lead.status === "attempting_contact" || lead.status === "discovery_scheduled" ? (
            <SlaBadge slaDueAt={lead.slaDueAt} firstContactedAt={lead.firstContactedAt} slaWindowHours={slaWindowHours} now={now} />
          ) : null}
          <span className="text-caption text-fg-3">{detail.assigneeName ? `Assigned to ${detail.assigneeName}` : "Unassigned"}</span>
        </div>

        {lead.status === "qualified_converted" && lead.convertedDealId ? (
          <p className="rounded-sm border border-success-border bg-success-bg px-3 py-2 text-dense text-success-fg">
            Converted {lead.convertedAt ? formatDate(lead.convertedAt, now) : ""} into{" "}
            <Link href={`/deals?inspect=${lead.convertedDealId}`} className="font-medium underline underline-offset-2">
              {detail.convertedDealTitle ?? "a deal"}
            </Link>
            .
          </p>
        ) : null}

        {canWrite && lead.status !== "qualified_converted" ? (
          <div className="flex flex-wrap items-center gap-2">
            {canConvert ? (
              <Button variant="primary" onClick={() => setConverting(true)}>
                Convert to deal
              </Button>
            ) : null}
            {nextStatuses.map((status) => (
              <Button key={status} pending={transition.pending} variant={status === "disqualified" ? "ghost" : "secondary"} onClick={() => move(status)}>
                {TRANSITION_LABELS[status]}
              </Button>
            ))}
            {lead.assignedToUserId !== currentUserId ? (
              <Button
                variant="ghost"
                pending={assign.pending}
                onClick={() => assign.run({ id: lead.id, version: lead.version, assigneeUserId: currentUserId })}
              >
                Assign to me
              </Button>
            ) : null}
            <AddFollowUpButton target={{ leadId: lead.id }} defaultTitle={`Follow up with ${title}`} />
          </div>
        ) : null}

        {detail.matchedCompany && lead.status !== "qualified_converted" ? (
          <p className="rounded-sm border border-info-border bg-info-bg px-3 py-2 text-dense text-info-fg">
            This domain belongs to an existing account,{" "}
            <Link href={`/companies/${detail.matchedCompany.id}`} className="font-medium underline underline-offset-2">
              {detail.matchedCompany.name}
            </Link>
            . Converting will attach the new deal to it.
          </p>
        ) : null}

        <Facts
          items={[
            { label: "Contact", value: lead.contactName ?? "–" },
            { label: "Job title", value: lead.contactJobTitle ?? "–" },
            { label: "Email", value: lead.contactEmail ?? "–" },
            { label: "Domain", value: lead.companyDomain ?? "–" },
            { label: "Source", value: LEAD_SOURCE_LABELS[lead.source] },
            { label: "Service model", value: lead.serviceModel ? SERVICE_MODEL_LABELS[lead.serviceModel] : "–" },
            {
              label: "Stated budget",
              value:
                lead.estimatedBudgetMaxCents !== null ? (
                  <>
                    {lead.estimatedBudgetMinCents !== null ? (
                      <>
                        <Money cents={lead.estimatedBudgetMinCents} /> –{" "}
                      </>
                    ) : null}
                    <Money cents={lead.estimatedBudgetMaxCents} />
                  </>
                ) : (
                  "–"
                ),
            },
            { label: "Target start", value: lead.targetStartDate ? formatDate(lead.targetStartDate, now) : "–" },
          ]}
        />

        {lead.problemStatement ? (
          <div>
            <MicroLabel>Problem statement</MicroLabel>
            <p className="mt-1 text-dense whitespace-pre-line text-fg">{lead.problemStatement}</p>
          </div>
        ) : null}
        {lead.techRequirementsTags.length > 0 ? (
          <div>
            <MicroLabel>Tech requirements</MicroLabel>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {lead.techRequirementsTags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </div>
          </div>
        ) : null}
        {lead.disqualifiedReason ? (
          <div>
            <MicroLabel>Disqualified because</MicroLabel>
            <p className="mt-1 text-dense text-fg">{lead.disqualifiedReason}</p>
          </div>
        ) : null}

        <div className="border-t border-hairline pt-4">
          <MicroLabel className="mb-3">Timeline</MicroLabel>
          {canNote ? (
            <div className="mb-4">
              <NoteComposer entityType="lead" entityId={lead.id} />
            </div>
          ) : null}
          <Timeline items={detail.timeline} now={now} />
        </div>
      </div>

      <TransitionPrompt
        kind={prompt}
        pending={transition.pending}
        error={transition.fieldError("disqualifiedReason") ?? transition.fieldError("nurtureRevisitAt")}
        onClose={() => setPrompt(null)}
        onSubmit={(value) =>
          prompt &&
          transition.run({
            id: lead.id,
            version: lead.version,
            to: prompt,
            disqualifiedReason: prompt === "disqualified" ? value : null,
            nurtureRevisitAt: prompt === "nurture" ? value : null,
          })
        }
      />
      {converting ? <ConvertDialog detail={detail} onClose={() => setConverting(false)} /> : null}
    </SlideOverDrawer>
  );
}

function TransitionPrompt({
  kind,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  kind: "nurture" | "disqualified" | null;
  pending: boolean;
  error: string | undefined;
  onClose: () => void;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <Dialog
      open={kind !== null}
      onClose={onClose}
      title={kind === "nurture" ? "Move to nurture" : "Disqualify lead"}
      description={
        kind === "nurture"
          ? "The SLA clock stops. A follow-up is scheduled for the date you choose."
          : "Open follow-ups on this lead are cancelled. The reason feeds win/loss reporting."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" pending={pending} disabled={value.trim() === ""} onClick={() => onSubmit(value)}>
            Confirm
          </Button>
        </>
      }
    >
      {kind === "nurture" ? (
        <Field label="Revisit on" htmlFor="nurture-date" error={error}>
          <Input id="nurture-date" type="date" value={value} onChange={(event) => setValue(event.target.value)} className="num" autoFocus />
        </Field>
      ) : (
        <Field label="Reason" htmlFor="disqualify-reason" error={error}>
          <Input
            id="disqualify-reason"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Budget below scope, not a fit, duplicate"
            maxLength={500}
            autoFocus
          />
        </Field>
      )}
    </Dialog>
  );
}

/**
 * Collects what conversion needs on one screen. Submitting runs a single
 * database transaction that creates or matches the company, creates or reuses
 * the contact, creates the deal, and marks the lead converted.
 */
function ConvertDialog({ detail, onClose }: { detail: LeadDetail; onClose: () => void }) {
  const { lead, matchedCompany } = detail;
  const [, setParams] = useQueryStates(leadsParams, INSPECT_OPTIONS);
  const name = splitName(lead.contactName ?? "");
  const [serviceModel, setServiceModel] = useState<ServiceModel>(lead.serviceModel ?? "custom_build");
  const [pricingModel, setPricingModel] = useState<PricingModel>("fixed_milestone");
  const [role, setRole] = useState<StakeholderRole | "">("");
  const [moneyError, setMoneyError] = useState<string | undefined>();
  const convert = useAction(convertLeadToDealAction, {
    toastErrors: false,
    successMessage: (result) => (result.companyWasCreated ? "Converted. New company created." : "Converted. Attached to the existing company."),
    onSuccess: () => void setParams({ inspect: null }),
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (field: string) => String(form.get(field) ?? "");
    const oneTime = parseMoneyToCents(text("oneTime") || "0");
    const mrr = parseMoneyToCents(text("mrr") || "0");
    if (oneTime === null || mrr === null) {
      setMoneyError("Enter amounts as numbers, for example 120000");
      return;
    }
    setMoneyError(undefined);
    void convert.run({
      leadId: lead.id,
      version: lead.version,
      companyName: text("companyName"),
      companyDomain: text("companyDomain"),
      contactFirstName: text("contactFirstName"),
      contactLastName: text("contactLastName"),
      contactEmail: text("contactEmail"),
      contactJobTitle: text("contactJobTitle"),
      stakeholderRole: role === "" ? null : role,
      dealTitle: text("dealTitle"),
      serviceModel,
      pricingModel,
      oneTimeValueCents: oneTime,
      monthlyRetainerCents: mrr,
      retainerMonths: Number(text("months") || "0"),
      expectedCloseDate: text("expectedCloseDate") || null,
    });
  };

  const company = matchedCompany?.name ?? lead.companyName ?? "";
  return (
    <Dialog
      open
      onClose={onClose}
      title="Convert lead"
      description="Creates the company, contact and deal together, or attaches to the ones that already exist."
      className="max-w-2xl"
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-micro font-medium text-fg-3 uppercase">Company</legend>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name" htmlFor="convert-company" error={convert.fieldError("companyName")}>
              <Input id="convert-company" name="companyName" defaultValue={company} required readOnly={matchedCompany !== null} />
            </Field>
            <Field
              label="Domain"
              htmlFor="convert-domain"
              hint={matchedCompany ? "Matches an existing account." : "A matching domain attaches to that account."}
            >
              <Input id="convert-domain" name="companyDomain" defaultValue={matchedCompany?.domain ?? lead.companyDomain ?? ""} readOnly={matchedCompany !== null} />
            </Field>
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-micro font-medium text-fg-3 uppercase">Contact</legend>
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name" htmlFor="convert-first" error={convert.fieldError("contactFirstName")}>
              <Input id="convert-first" name="contactFirstName" defaultValue={name.firstName} required />
            </Field>
            <Field label="Last name" htmlFor="convert-last">
              <Input id="convert-last" name="contactLastName" defaultValue={name.lastName ?? ""} />
            </Field>
            <Field label="Email" htmlFor="convert-email" error={convert.fieldError("contactEmail")}>
              <Input id="convert-email" name="contactEmail" type="email" defaultValue={lead.contactEmail ?? ""} />
            </Field>
            <Field label="Job title" htmlFor="convert-title">
              <Input id="convert-title" name="contactJobTitle" defaultValue={lead.contactJobTitle ?? ""} />
            </Field>
            <Field label="Buying role" htmlFor="convert-role">
              <Select id="convert-role" value={role} onChange={(event) => setRole(isKey(STAKEHOLDER_ROLE_LABELS, event.target.value) ? event.target.value : "")}>
                <option value="">Not known yet</option>
                {entriesOf(STAKEHOLDER_ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-micro font-medium text-fg-3 uppercase">Deal</legend>
          <Field label="Title" htmlFor="convert-deal" error={convert.fieldError("dealTitle")}>
            <Input
              id="convert-deal"
              name="dealTitle"
              defaultValue={`${company || "New"}: ${SERVICE_MODEL_LABELS[serviceModel].toLowerCase()}`}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Service model" htmlFor="convert-service">
              <Select
                id="convert-service"
                value={serviceModel}
                onChange={(event) => {
                  if (isKey(SERVICE_MODEL_LABELS, event.target.value)) setServiceModel(event.target.value);
                }}
              >
                {entriesOf(SERVICE_MODEL_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Pricing model" htmlFor="convert-pricing">
              <Select
                id="convert-pricing"
                value={pricingModel}
                onChange={(event) => {
                  if (isKey(PRICING_MODEL_LABELS, event.target.value)) setPricingModel(event.target.value);
                }}
              >
                {entriesOf(PRICING_MODEL_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-4 gap-3">
            <Field label="One-time value" htmlFor="convert-one-time" error={moneyError}>
              <Input id="convert-one-time" name="oneTime" inputMode="decimal" placeholder="0" className="num" />
            </Field>
            <Field label="Monthly retainer" htmlFor="convert-mrr">
              <Input id="convert-mrr" name="mrr" inputMode="decimal" placeholder="0" className="num" />
            </Field>
            <Field label="Retainer months" htmlFor="convert-months" error={convert.fieldError("retainerMonths")}>
              <Input id="convert-months" name="months" type="number" min={0} max={120} defaultValue={0} className="num" />
            </Field>
            <Field label="Expected close" htmlFor="convert-close">
              <Input id="convert-close" name="expectedCloseDate" type="date" className="num" />
            </Field>
          </div>
        </fieldset>
        <FormError message={convert.error ? convert.error.message : null} />
        <div className="flex justify-end gap-2 border-t border-hairline pt-4">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" pending={convert.pending}>
            Convert lead
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
