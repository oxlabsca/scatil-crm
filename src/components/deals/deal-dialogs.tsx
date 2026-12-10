"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import type { Deal, DealStage, PricingModel, ServiceModel } from "@/db/schema";
import { PRICING_MODEL_LABELS, SERVICE_MODEL_LABELS } from "@/domain/labels";
import { bpsToInputValue, centsToInputValue, parseMoneyToCents, parsePercentToBps } from "@/domain/money";
import { entriesOf, isKey } from "@/lib/options";
import { useAction } from "@/lib/use-action";
import { createDealAction, listContactOptionsAction, updateDealAction } from "@/server/actions/deals";

const LOSS_REASONS = ["Price", "Timing", "Lost to competitor", "No decision", "Scope mismatch", "Built in-house", "Unresponsive"] as const;
const WIN_REASONS = ["Best technical fit", "Existing relationship", "Speed to start", "Price", "Referral trust"] as const;

export interface CloseRequest {
  dealId: string;
  title: string;
  to: Extract<DealStage, "closed_won" | "closed_lost">;
}

/**
 * Closing a deal always captures why. The reason is a fixed list so win/loss
 * reporting can group it; the free-text note carries the nuance.
 */
export function CloseDealDialog({
  request,
  pending,
  onCancel,
  onConfirm,
}: {
  request: CloseRequest | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (details: { winLossReason: string; winLossNotes: string; competitorName: string }) => void;
}) {
  const won = request?.to === "closed_won";
  const reasons: readonly string[] = won ? WIN_REASONS : LOSS_REASONS;
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [competitor, setCompetitor] = useState("");

  useEffect(() => {
    setReason("");
    setNotes("");
    setCompetitor("");
  }, [request?.dealId, request?.to]);

  return (
    <Dialog
      open={request !== null}
      onClose={onCancel}
      title={won ? "Close as won" : "Close as lost"}
      description={request?.title}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant={won ? "primary" : "danger"}
            pending={pending}
            disabled={reason === ""}
            onClick={() => onConfirm({ winLossReason: reason, winLossNotes: notes, competitorName: competitor })}
          >
            {won ? "Mark won" : "Mark lost"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={won ? "Why did we win?" : "Why did we lose?"} htmlFor="close-reason">
          <Select id="close-reason" value={reason} onChange={(event) => setReason(event.target.value)} autoFocus>
            <option value="" disabled>
              Choose a reason
            </option>
            {reasons.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>
        {won ? null : (
          <Field label="Competitor" htmlFor="close-competitor" hint="If we lost to someone.">
            <Input id="close-competitor" value={competitor} onChange={(event) => setCompetitor(event.target.value)} maxLength={160} />
          </Field>
        )}
        <Field label="Notes" htmlFor="close-notes">
          <Textarea id="close-notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} />
        </Field>
      </div>
    </Dialog>
  );
}

export function NewDealDialog({
  open,
  onClose,
  onCreated,
  companies,
  defaultCompanyId,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (dealId: string) => void;
  companies: readonly { id: string; name: string }[];
  defaultCompanyId: string | null;
}) {
  const [companyId, setCompanyId] = useState(defaultCompanyId ?? companies[0]?.id ?? "");
  const [contacts, setContacts] = useState<{ id: string; name: string; email: string | null }[]>([]);
  const [contactId, setContactId] = useState("");
  const [serviceModel, setServiceModel] = useState<ServiceModel>("custom_build");
  const [pricingModel, setPricingModel] = useState<PricingModel>("fixed_milestone");
  const [moneyError, setMoneyError] = useState<string | undefined>();
  const create = useAction(createDealAction, {
    toastErrors: false,
    successMessage: "Deal created",
    onSuccess: (deal) => onCreated(deal.id),
  });

  // Contacts depend on the chosen company. `cancelled` drops a response for a
  // company the person has already moved away from.
  useEffect(() => {
    if (!open || companyId === "") return;
    let cancelled = false;
    void listContactOptionsAction({ companyId }).then((result) => {
      if (cancelled) return;
      const options = result.ok ? result.data : [];
      setContacts(options);
      setContactId(options[0]?.id ?? "");
    });
    return () => {
      cancelled = true;
    };
  }, [companyId, open]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const oneTime = parseMoneyToCents(text("oneTime") || "0");
    const mrr = parseMoneyToCents(text("mrr") || "0");
    if (oneTime === null || mrr === null) {
      setMoneyError("Enter amounts as numbers, for example 120000");
      return;
    }
    setMoneyError(undefined);
    void create.run({
      companyId,
      primaryContactId: contactId === "" ? null : contactId,
      title: text("title"),
      serviceModel,
      pricingModel,
      oneTimeValueCents: oneTime,
      monthlyRetainerCents: mrr,
      retainerMonths: Number(text("months") || "0"),
      expectedCloseDate: text("expectedCloseDate") || null,
    });
  };

  return (
    <Dialog open={open} onClose={onClose} title="New deal" description="Starts in Discovery at the default 10% probability." className="max-w-xl">
      {companies.length === 0 ? (
        <p className="text-dense text-fg-2">Create a company first: a deal always belongs to an account.</p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Company" htmlFor="deal-company" error={create.fieldError("companyId")}>
              <Select id="deal-company" value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Primary contact" htmlFor="deal-contact">
              <Select id="deal-contact" value={contactId} onChange={(event) => setContactId(event.target.value)}>
                <option value="">None yet</option>
                {contacts.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Title" htmlFor="deal-title" error={create.fieldError("title")}>
            <Input id="deal-title" name="title" required maxLength={200} placeholder="Dispatch platform rebuild" autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Service model" htmlFor="deal-service">
              <Select
                id="deal-service"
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
            <Field label="Pricing model" htmlFor="deal-pricing">
              <Select
                id="deal-pricing"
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
            <Field label="One-time value" htmlFor="deal-one-time" error={moneyError}>
              <Input id="deal-one-time" name="oneTime" inputMode="decimal" placeholder="0" className="num" />
            </Field>
            <Field label="Monthly retainer" htmlFor="deal-mrr">
              <Input id="deal-mrr" name="mrr" inputMode="decimal" placeholder="0" className="num" />
            </Field>
            <Field label="Retainer months" htmlFor="deal-months" error={create.fieldError("retainerMonths")}>
              <Input id="deal-months" name="months" type="number" min={0} max={120} defaultValue={0} className="num" />
            </Field>
            <Field label="Expected close" htmlFor="deal-close">
              <Input id="deal-close" name="expectedCloseDate" type="date" className="num" />
            </Field>
          </div>
          <FormError message={create.error && Object.keys(create.error.fieldErrors).length === 0 ? create.error.message : null} />
          <div className="flex justify-end gap-2 border-t border-hairline pt-4">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" pending={create.pending}>
              Create deal
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function EditDealButton({ deal }: { deal: Deal }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const update = useAction(updateDealAction, { toastErrors: false, successMessage: "Deal updated", onSuccess: () => setOpen(false) });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const oneTime = parseMoneyToCents(text("oneTime") || "0");
    const mrr = parseMoneyToCents(text("mrr") || "0");
    const probability = parsePercentToBps(text("probability") || "0");
    if (oneTime === null || mrr === null || probability === null) {
      setError("Check the amounts and the probability (0 to 100).");
      return;
    }
    setError(undefined);
    void update.run({
      id: deal.id,
      // The version this form was opened with. If a colleague saved in the
      // meantime the server rejects the write instead of overwriting theirs.
      version: deal.version,
      title: text("title"),
      oneTimeValueCents: oneTime,
      monthlyRetainerCents: mrr,
      retainerMonths: Number(text("months") || "0"),
      probabilityBps: probability,
      expectedCloseDate: text("expectedCloseDate") || null,
    });
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Edit
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Edit deal" className="max-w-xl">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field label="Title" htmlFor="edit-deal-title" error={update.fieldError("title")}>
            <Input id="edit-deal-title" name="title" defaultValue={deal.title} required maxLength={200} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="One-time value" htmlFor="edit-deal-one-time">
              <Input id="edit-deal-one-time" name="oneTime" inputMode="decimal" defaultValue={centsToInputValue(deal.oneTimeValueCents)} className="num" />
            </Field>
            <Field label="Monthly retainer" htmlFor="edit-deal-mrr">
              <Input id="edit-deal-mrr" name="mrr" inputMode="decimal" defaultValue={centsToInputValue(deal.monthlyRetainerCents)} className="num" />
            </Field>
            <Field label="Retainer months" htmlFor="edit-deal-months">
              <Input id="edit-deal-months" name="months" type="number" min={0} max={120} defaultValue={deal.retainerMonths} className="num" />
            </Field>
            <Field label="Probability %" htmlFor="edit-deal-probability" hint="Resets to the stage default when the deal moves.">
              <Input id="edit-deal-probability" name="probability" inputMode="decimal" defaultValue={bpsToInputValue(deal.probabilityBps)} className="num" />
            </Field>
            <Field label="Expected close" htmlFor="edit-deal-close">
              <Input id="edit-deal-close" name="expectedCloseDate" type="date" defaultValue={deal.expectedCloseDate ?? ""} className="num" />
            </Field>
          </div>
          <FormError message={error ?? (update.error ? update.error.message : null)} />
          <div className="flex justify-end gap-2 border-t border-hairline pt-4">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" pending={update.pending}>
              Save changes
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
