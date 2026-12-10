"use client";

import { useQueryStates } from "nuqs";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { SlideOverDrawer } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import type { LeadSource, ServiceModel } from "@/db/schema";
import { LEAD_SOURCE_LABELS, SERVICE_MODEL_LABELS } from "@/domain/labels";
import { parseMoneyToCents } from "@/domain/money";
import { entriesOf, isKey, parseTags } from "@/lib/options";
import { INSPECT_OPTIONS, leadsParams } from "@/lib/search-params";
import { useAction } from "@/lib/use-action";
import { createLeadAction } from "@/server/actions/leads";

/** Capture an enquiry in one pass. Only one of name, email or company is required. */
export function QuickCaptureDrawer() {
  const [params, setParams] = useQueryStates(leadsParams, INSPECT_OPTIONS);
  const [source, setSource] = useState<LeadSource>("inbound_website");
  const [service, setService] = useState<ServiceModel | "">("");
  const [budgetError, setBudgetError] = useState<string | undefined>();
  const close = () => void setParams({ capture: false });
  const create = useAction(createLeadAction, {
    toastErrors: false,
    successMessage: "Lead captured",
    // Land on the new lead's inspector: the next action is almost always triage.
    onSuccess: (lead) => void setParams({ capture: false, inspect: lead.id }),
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const money = (name: string): number | null | undefined => {
      const raw = text(name).trim();
      if (raw === "") return null;
      return parseMoneyToCents(raw) ?? undefined;
    };
    const min = money("budgetMin");
    const max = money("budgetMax");
    if (min === undefined || max === undefined) {
      setBudgetError("Enter amounts as numbers, for example 150000");
      return;
    }
    setBudgetError(undefined);
    void create.run({
      contactName: text("contactName"),
      contactEmail: text("contactEmail"),
      contactJobTitle: text("contactJobTitle"),
      companyName: text("companyName"),
      companyDomain: text("companyDomain"),
      source,
      serviceModel: service === "" ? null : service,
      estimatedBudgetMinCents: min,
      estimatedBudgetMaxCents: max,
      targetStartDate: text("targetStartDate") || null,
      problemStatement: text("problemStatement"),
      techRequirementsTags: parseTags(text("tags")),
      assignToMe: form.get("assignToMe") === "on",
    });
  };

  return (
    <SlideOverDrawer open={params.capture} onClose={close} title="New lead" description="The first-response SLA clock starts when you save.">
      <form onSubmit={onSubmit} className="flex flex-col gap-4 p-5">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Contact name" htmlFor="lead-contact-name" error={create.fieldError("contactName")}>
            <Input id="lead-contact-name" name="contactName" autoFocus maxLength={160} />
          </Field>
          <Field label="Job title" htmlFor="lead-job-title">
            <Input id="lead-job-title" name="contactJobTitle" maxLength={160} />
          </Field>
        </div>
        <Field label="Email" htmlFor="lead-email" error={create.fieldError("contactEmail")}>
          <Input id="lead-email" name="contactEmail" type="email" inputMode="email" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Company" htmlFor="lead-company">
            <Input id="lead-company" name="companyName" maxLength={200} />
          </Field>
          <Field label="Company domain" htmlFor="lead-domain" hint="Used to match an existing account.">
            <Input id="lead-domain" name="companyDomain" placeholder="acme.com" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Source" htmlFor="lead-source">
            <Select
              id="lead-source"
              value={source}
              onChange={(event) => {
                if (isKey(LEAD_SOURCE_LABELS, event.target.value)) setSource(event.target.value);
              }}
            >
              {entriesOf(LEAD_SOURCE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Service model" htmlFor="lead-service">
            <Select
              id="lead-service"
              value={service}
              onChange={(event) => setService(isKey(SERVICE_MODEL_LABELS, event.target.value) ? event.target.value : "")}
            >
              <option value="">Not sure yet</option>
              {entriesOf(SERVICE_MODEL_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Budget from" htmlFor="lead-budget-min" error={budgetError}>
            <Input id="lead-budget-min" name="budgetMin" inputMode="decimal" placeholder="150000" className="num" />
          </Field>
          <Field label="Budget to" htmlFor="lead-budget-max" error={create.fieldError("estimatedBudgetMaxCents")}>
            <Input id="lead-budget-max" name="budgetMax" inputMode="decimal" placeholder="300000" className="num" />
          </Field>
          <Field label="Target start" htmlFor="lead-start">
            <Input id="lead-start" name="targetStartDate" type="date" className="num" />
          </Field>
        </div>
        <Field label="Problem statement" htmlFor="lead-problem">
          <Textarea id="lead-problem" name="problemStatement" maxLength={4000} placeholder="What they need and why now." />
        </Field>
        <Field label="Tech requirements" htmlFor="lead-tags" hint="Comma-separated, for example react, aws, sso.">
          <Input id="lead-tags" name="tags" />
        </Field>
        <Checkbox name="assignToMe" defaultChecked label="Assign to me" />
        <FormError message={create.error && Object.keys(create.error.fieldErrors).length === 0 ? create.error.message : null} />
        <div className="flex justify-end gap-2 border-t border-hairline pt-4">
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" pending={create.pending}>
            Capture lead
          </Button>
        </div>
      </form>
    </SlideOverDrawer>
  );
}
