"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import type { Company, StakeholderRole } from "@/db/schema";
import { STAKEHOLDER_ROLE_LABELS } from "@/domain/labels";
import { entriesOf, isKey, parseTags } from "@/lib/options";
import { useAction } from "@/lib/use-action";
import { createCompanyAction, createContactAction, updateCompanyAction } from "@/server/actions/companies";

export const EMPLOYEE_BAND_LABELS = {
  "1_10": "1–10",
  "11_50": "11–50",
  "51_200": "51–200",
  "201_1000": "201–1,000",
  "1001_5000": "1,001–5,000",
  "5001_plus": "5,001+",
} as const;

export const REVENUE_BAND_LABELS = {
  under_1m: "Under $1M",
  "1m_10m": "$1M–$10M",
  "10m_50m": "$10M–$50M",
  "50m_250m": "$50M–$250M",
  "250m_1b": "$250M–$1B",
  over_1b: "Over $1B",
} as const;

type EmployeeBandKey = keyof typeof EMPLOYEE_BAND_LABELS;
type RevenueBandKey = keyof typeof REVENUE_BAND_LABELS;

/** One form for create and edit. Editing sends the row version it was opened with. */
export function CompanyFormDialog({
  open,
  onClose,
  company,
}: {
  open: boolean;
  onClose: () => void;
  company?: Company;
}) {
  const router = useRouter();
  const [employeeBand, setEmployeeBand] = useState<EmployeeBandKey | "">(company?.employeeBand ?? "");
  const [revenueBand, setRevenueBand] = useState<RevenueBandKey | "">(company?.annualRevenueBand ?? "");
  const create = useAction(createCompanyAction, {
    toastErrors: false,
    successMessage: "Company created",
    onSuccess: (created) => {
      onClose();
      router.push(`/companies/${created.id}`);
    },
  });
  const update = useAction(updateCompanyAction, { toastErrors: false, successMessage: "Company updated", onSuccess: onClose });
  const active = company ? update : create;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const fields = {
      name: text("name"),
      domain: text("domain"),
      industry: text("industry"),
      employeeBand: employeeBand === "" ? null : employeeBand,
      annualRevenueBand: revenueBand === "" ? null : revenueBand,
      techStackTags: parseTags(text("tags")),
      websiteUrl: text("websiteUrl"),
      billingEmail: text("billingEmail"),
      notes: text("notes"),
    };
    if (company) void update.run({ id: company.id, version: company.version, ...fields });
    else void create.run(fields);
  };

  return (
    <Dialog open={open} onClose={onClose} title={company ? "Edit company" : "New company"} className="max-w-xl">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" htmlFor="company-name" error={active.fieldError("name")}>
            <Input id="company-name" name="name" defaultValue={company?.name ?? ""} required maxLength={200} autoFocus />
          </Field>
          <Field label="Domain" htmlFor="company-domain" error={active.fieldError("domain")} hint="One account per domain.">
            <Input id="company-domain" name="domain" defaultValue={company?.domain ?? ""} placeholder="acme.com" />
          </Field>
          <Field label="Industry" htmlFor="company-industry">
            <Input id="company-industry" name="industry" defaultValue={company?.industry ?? ""} maxLength={120} />
          </Field>
          <Field label="Website" htmlFor="company-website">
            <Input id="company-website" name="websiteUrl" defaultValue={company?.websiteUrl ?? ""} placeholder="https://acme.com" />
          </Field>
          <Field label="Employees" htmlFor="company-employees">
            <Select
              id="company-employees"
              value={employeeBand}
              onChange={(event) => setEmployeeBand(isKey(EMPLOYEE_BAND_LABELS, event.target.value) ? event.target.value : "")}
            >
              <option value="">Unknown</option>
              {entriesOf(EMPLOYEE_BAND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Annual revenue" htmlFor="company-revenue">
            <Select
              id="company-revenue"
              value={revenueBand}
              onChange={(event) => setRevenueBand(isKey(REVENUE_BAND_LABELS, event.target.value) ? event.target.value : "")}
            >
              <option value="">Unknown</option>
              {entriesOf(REVENUE_BAND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Billing email" htmlFor="company-billing" error={active.fieldError("billingEmail")}>
          <Input id="company-billing" name="billingEmail" type="email" defaultValue={company?.billingEmail ?? ""} />
        </Field>
        <Field label="Tech stack" htmlFor="company-tags" hint="Comma-separated.">
          <Input id="company-tags" name="tags" defaultValue={company?.techStackTags.join(", ") ?? ""} />
        </Field>
        <Field label="Notes" htmlFor="company-notes">
          <Textarea id="company-notes" name="notes" defaultValue={company?.notes ?? ""} maxLength={4000} />
        </Field>
        <FormError message={active.error && Object.keys(active.error.fieldErrors).length === 0 ? active.error.message : null} />
        <div className="flex justify-end gap-2 border-t border-hairline pt-4">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" pending={active.pending}>
            {company ? "Save changes" : "Create company"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function EditCompanyButton({ company }: { company: Company }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Edit</Button>
      <CompanyFormDialog key={company.version} open={open} onClose={() => setOpen(false)} company={company} />
    </>
  );
}

export function AddContactButton({ companyId }: { companyId: string }) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<StakeholderRole | "">("");
  const create = useAction(createContactAction, { toastErrors: false, successMessage: "Contact added", onSuccess: () => setOpen(false) });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    void create.run({
      companyId,
      firstName: text("firstName"),
      lastName: text("lastName"),
      email: text("email"),
      phone: text("phone"),
      jobTitle: text("jobTitle"),
      stakeholderRole: role === "" ? null : role,
      isPrimary: form.get("isPrimary") === "on",
    });
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Add contact
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a stakeholder">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name" htmlFor="contact-first" error={create.fieldError("firstName")}>
              <Input id="contact-first" name="firstName" required maxLength={80} autoFocus />
            </Field>
            <Field label="Last name" htmlFor="contact-last">
              <Input id="contact-last" name="lastName" maxLength={80} />
            </Field>
            <Field label="Email" htmlFor="contact-email" error={create.fieldError("email")}>
              <Input id="contact-email" name="email" type="email" />
            </Field>
            <Field label="Phone" htmlFor="contact-phone">
              <Input id="contact-phone" name="phone" type="tel" className="num" />
            </Field>
            <Field label="Job title" htmlFor="contact-title">
              <Input id="contact-title" name="jobTitle" maxLength={160} />
            </Field>
            <Field label="Buying role" htmlFor="contact-role">
              <Select id="contact-role" value={role} onChange={(event) => setRole(isKey(STAKEHOLDER_ROLE_LABELS, event.target.value) ? event.target.value : "")}>
                <option value="">Not known yet</option>
                {entriesOf(STAKEHOLDER_ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Checkbox name="isPrimary" label="Primary contact for this company" />
          <FormError message={create.error && Object.keys(create.error.fieldErrors).length === 0 ? create.error.message : null} />
          <div className="flex justify-end gap-2 border-t border-hairline pt-4">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" pending={create.pending}>
              Add contact
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
