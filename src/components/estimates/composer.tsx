"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Money } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { MicroLabel } from "@/components/ui/panel";
import type { BillingUnit, PricingModel, ScopeCategory } from "@/db/schema";
import { BILLING_UNIT_LABELS, PRICING_MODEL_LABELS, SCOPE_CATEGORY_LABELS } from "@/domain/labels";
import {
  bpsToInputValue,
  centsToInputValue,
  computeEstimateTotals,
  formatBps,
  hundredthsToInputValue,
  lineSubtotalCents,
  parseMoneyToCents,
  parsePercentToBps,
  parseQuantityToHundredths,
} from "@/domain/money";
import type { EstimatePayload } from "@/domain/schemas";
import { cn } from "@/lib/cn";
import { entriesOf, isKey } from "@/lib/options";
import { useAction } from "@/lib/use-action";
import {
  createEstimateAction,
  saveEstimateDraftAction,
  submitEstimateForReviewAction,
} from "@/server/actions/estimates";

interface DraftLine {
  key: string;
  category: ScopeCategory;
  title: string;
  description: string;
  billingUnit: BillingUnit;
  isRecurring: boolean;
  quantity: string;
  rate: string;
  cost: string;
  optionalItem: boolean;
  isSelected: boolean;
}

export interface ComposerInitial {
  title: string;
  executiveSummary: string;
  assumptionsAndExclusions: string;
  pricingModel: PricingModel;
  discountBps: number;
  taxBps: number;
  contractMonths: number;
  validUntil: string;
  lines: {
    category: ScopeCategory;
    title: string;
    description: string | null;
    billingUnit: BillingUnit;
    isRecurring: boolean;
    quantityHundredths: number;
    unitPriceCents: number;
    internalUnitCostCents: number | null;
    optionalItem: boolean;
    isSelected: boolean;
  }[];
}

// Typical building blocks of a software engagement, each with the unit it is
// normally sold in. A starting point: every field stays editable.
const PRESETS: readonly { label: string; category: ScopeCategory; unit: BillingUnit; recurring: boolean; title: string }[] = [
  { label: "Discovery sprint", category: "discovery_architecture", unit: "sprint", recurring: false, title: "Discovery sprint" },
  { label: "UI/UX design", category: "ui_ux_design", unit: "sprint", recurring: false, title: "Product design" },
  { label: "Frontend engineering", category: "frontend_engineering", unit: "sprint", recurring: false, title: "Frontend engineering" },
  { label: "Backend and platform", category: "backend_platform", unit: "sprint", recurring: false, title: "Backend and platform engineering" },
  { label: "AI and data engineering", category: "ai_data_engineering", unit: "sprint", recurring: false, title: "AI and data engineering" },
  { label: "Cloud and DevOps", category: "cloud_devops", unit: "sprint", recurring: false, title: "Cloud infrastructure and CI/CD" },
  { label: "QA and security", category: "qa_security", unit: "day", recurring: false, title: "QA automation and security review" },
  { label: "Milestone (fixed fee)", category: "backend_platform", unit: "milestone", recurring: false, title: "Milestone" },
  { label: "Time and materials (hours)", category: "backend_platform", unit: "hour", recurring: false, title: "Senior engineer" },
  { label: "Managed retainer / SLA", category: "managed_retainer", unit: "month", recurring: true, title: "Managed operations and SLA" },
  { label: "Project management", category: "project_management", unit: "month", recurring: false, title: "Delivery management" },
];

let lineSequence = 0;
const nextKey = () => `line-${Date.now()}-${lineSequence++}`;

function toDraftLines(initial: ComposerInitial): DraftLine[] {
  return initial.lines.map((line) => ({
    key: nextKey(),
    category: line.category,
    title: line.title,
    description: line.description ?? "",
    billingUnit: line.billingUnit,
    isRecurring: line.isRecurring,
    quantity: hundredthsToInputValue(line.quantityHundredths),
    rate: centsToInputValue(line.unitPriceCents),
    cost: line.internalUnitCostCents === null ? "" : centsToInputValue(line.internalUnitCostCents),
    optionalItem: line.optionalItem,
    isSelected: line.isSelected,
  }));
}

interface ParsedLine {
  quantityHundredths: number | null;
  unitPriceCents: number | null;
  internalUnitCostCents: number | null;
}

const parseLine = (line: DraftLine): ParsedLine => ({
  quantityHundredths: parseQuantityToHundredths(line.quantity),
  unitPriceCents: parseMoneyToCents(line.rate),
  internalUnitCostCents: line.cost.trim() === "" ? 0 : parseMoneyToCents(line.cost),
});

export function EstimateComposer({
  mode,
  deals,
  defaultDealId,
  initial,
  currency,
  canViewCost,
  marginFloorBps,
}: {
  mode: { kind: "create" } | { kind: "edit"; id: string; version: number; estimateNumber: string; versionNumber: number };
  deals: readonly { id: string; title: string; companyName: string }[];
  defaultDealId: string | null;
  initial: ComposerInitial;
  currency: string;
  canViewCost: boolean;
  marginFloorBps: number;
}) {
  const router = useRouter();
  // One key for the life of this form: a double-clicked Save, or a retry after
  // a dropped response, resolves to the estimate the first request created.
  const idempotencyKey = useRef(crypto.randomUUID());
  const [dealId, setDealId] = useState(defaultDealId ?? deals[0]?.id ?? "");
  const [title, setTitle] = useState(initial.title);
  const [summary, setSummary] = useState(initial.executiveSummary);
  const [assumptions, setAssumptions] = useState(initial.assumptionsAndExclusions);
  const [pricingModel, setPricingModel] = useState<PricingModel>(initial.pricingModel);
  const [discount, setDiscount] = useState(bpsToInputValue(initial.discountBps));
  const [tax, setTax] = useState(bpsToInputValue(initial.taxBps));
  const [months, setMonths] = useState(String(initial.contractMonths));
  const [validUntil, setValidUntil] = useState(initial.validUntil);
  const [lines, setLines] = useState<DraftLine[]>(() => toDraftLines(initial));
  const [preset, setPreset] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const create = useAction(createEstimateAction, { toastErrors: false, successMessage: "Draft saved" });
  const save = useAction(saveEstimateDraftAction, { toastErrors: false, successMessage: "Draft saved" });
  const submit = useAction(submitEstimateForReviewAction, { successMessage: "Submitted for internal review" });
  const pending = create.pending || save.pending || submit.pending;

  const discountBps = parsePercentToBps(discount || "0");
  const taxBps = parsePercentToBps(tax || "0");
  const contractMonths = /^\d{1,3}$/.test(months) ? Number(months) : null;
  const parsed = lines.map(parseLine);

  // The preview is computed by the same function the server runs before it
  // writes, so the totals on screen are the totals that will be stored.
  const totals = computeEstimateTotals(
    lines.map((line, index) => ({
      quantityHundredths: parsed[index]?.quantityHundredths ?? 0,
      unitPriceCents: parsed[index]?.unitPriceCents ?? 0,
      internalUnitCostCents: parsed[index]?.internalUnitCostCents ?? 0,
      isRecurring: line.isRecurring,
      optionalItem: line.optionalItem,
      isSelected: line.isSelected,
    })),
    { discountBps: discountBps ?? 0, taxBps: taxBps ?? 0, contractMonths: contractMonths ?? 0 },
  );

  const hasRecurring = lines.some((line) => line.isRecurring);
  const problems: string[] = [];
  if (mode.kind === "create" && dealId === "") problems.push("Choose a deal");
  if (title.trim() === "") problems.push("Add a title");
  if (lines.length === 0) problems.push("Add at least one line item");
  if (lines.some((line) => line.title.trim() === "")) problems.push("Every line needs a title");
  if (parsed.some((line) => line.quantityHundredths === null || line.quantityHundredths === 0)) problems.push("Every quantity must be a number above zero");
  if (parsed.some((line) => line.unitPriceCents === null || line.internalUnitCostCents === null)) problems.push("Rates and costs must be numbers");
  if (discountBps === null || taxBps === null) problems.push("Discount and tax are percentages from 0 to 100");
  if (contractMonths === null || contractMonths > 120) problems.push("Contract months must be 0 to 120");
  if (hasRecurring && contractMonths === 0) problems.push("Recurring lines need a contract length in months");

  const update = (key: string, patch: Partial<DraftLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const move = (index: number, delta: number) =>
    setLines((current) => {
      const target = index + delta;
      const a = current[index];
      const b = current[target];
      if (!a || !b) return current;
      const next = [...current];
      next[index] = b;
      next[target] = a;
      return next;
    });

  const addPreset = (label: string) => {
    const found = PRESETS.find((option) => option.label === label);
    if (!found) return;
    setLines((current) => [
      ...current,
      {
        key: nextKey(),
        category: found.category,
        title: found.title,
        description: "",
        billingUnit: found.unit,
        isRecurring: found.recurring,
        quantity: "1",
        rate: "",
        cost: "",
        optionalItem: false,
        isSelected: true,
      },
    ]);
    setPreset("");
  };

  const buildPayload = (): EstimatePayload | null => {
    if (problems.length > 0 || discountBps === null || taxBps === null || contractMonths === null) {
      setLocalError(problems[0] ?? "Check the form");
      return null;
    }
    setLocalError(null);
    return {
      title,
      executiveSummary: summary,
      assumptionsAndExclusions: assumptions,
      pricingModel,
      discountBps,
      taxBps,
      contractMonths,
      validUntil: validUntil === "" ? null : validUntil,
      lines: lines.map((line, index) => ({
        category: line.category,
        title: line.title,
        description: line.description,
        billingUnit: line.billingUnit,
        isRecurring: line.isRecurring,
        quantityHundredths: parsed[index]?.quantityHundredths ?? 0,
        unitPriceCents: parsed[index]?.unitPriceCents ?? 0,
        internalUnitCostCents: parsed[index]?.internalUnitCostCents ?? 0,
        optionalItem: line.optionalItem,
        isSelected: line.isSelected,
      })),
    };
  };

  const onSave = async (thenSubmit: boolean) => {
    const payload = buildPayload();
    if (!payload) return;
    if (mode.kind === "create") {
      const created = await create.run({ dealId, idempotencyKey: idempotencyKey.current, payload });
      if (created.ok) router.replace(`/estimates/${created.data.id}`);
      return;
    }
    const saved = await save.run({ id: mode.id, version: mode.version, payload });
    if (saved.ok && thenSubmit) await submit.run({ id: mode.id, version: saved.data.version });
  };

  const serverError = create.error ?? save.error;
  const marginBelowFloor = totals.grossMarginBps !== null && totals.grossMarginBps < marginFloorBps;
  const numeric = "num text-right";

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-6">
        <section className="rounded-lg border border-hairline bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {mode.kind === "create" ? (
              <Field label="Deal" htmlFor="estimate-deal" className="sm:col-span-2">
                <Select id="estimate-deal" value={dealId} onChange={(event) => setDealId(event.target.value)}>
                  {deals.length === 0 ? <option value="">No open deals</option> : null}
                  {deals.map((deal) => (
                    <option key={deal.id} value={deal.id}>
                      {deal.companyName}: {deal.title}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label="Title" htmlFor="estimate-title" className="sm:col-span-2" error={serverError?.fieldErrors["payload.title"]?.[0]}>
              <Input id="estimate-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Dispatch platform rebuild: statement of work" />
            </Field>
            <Field label="Pricing model" htmlFor="estimate-pricing">
              <Select
                id="estimate-pricing"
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
            <Field label="Valid until" htmlFor="estimate-valid" hint="Defaults to 30 days from sending.">
              <Input id="estimate-valid" type="date" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} className="num" />
            </Field>
            <Field label="Executive summary" htmlFor="estimate-summary" className="sm:col-span-2">
              <Textarea id="estimate-summary" value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={8000} className="min-h-24" />
            </Field>
          </div>
        </section>

        <section className="rounded-lg border border-hairline bg-surface">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-3">
            <h2 className="text-dense font-semibold text-fg">Scope and pricing</h2>
            <label className="flex items-center gap-2">
              <span className="sr-only">Add a line item</span>
              <Plus aria-hidden className="size-3.5 text-fg-3" />
              <Select value={preset} onChange={(event) => addPreset(event.target.value)} className="h-7 w-56 text-caption">
                <option value="">Add line item…</option>
                {PRESETS.map((option) => (
                  <option key={option.label} value={option.label}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </label>
          </header>

          {lines.length === 0 ? (
            <p className="px-5 py-8 text-center text-dense text-fg-3">Add a line item to start pricing the scope.</p>
          ) : (
            <ol className="divide-y divide-hairline">
              {lines.map((line, index) => {
                const values = parsed[index];
                const amount =
                  values && values.quantityHundredths !== null && values.unitPriceCents !== null
                    ? lineSubtotalCents(values.quantityHundredths, values.unitPriceCents)
                    : null;
                const id = (suffix: string) => `${line.key}-${suffix}`;
                return (
                  <li key={line.key} className={cn("flex flex-col gap-3 px-5 py-4", line.optionalItem && !line.isSelected && "bg-sunken")}>
                    <div className="grid gap-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                      <Field label="Line item" htmlFor={id("title")}>
                        <Input id={id("title")} value={line.title} onChange={(event) => update(line.key, { title: event.target.value })} maxLength={200} />
                      </Field>
                      <Field label="Category" htmlFor={id("category")}>
                        <Select
                          id={id("category")}
                          value={line.category}
                          onChange={(event) => {
                            if (isKey(SCOPE_CATEGORY_LABELS, event.target.value)) update(line.key, { category: event.target.value });
                          }}
                        >
                          {entriesOf(SCOPE_CATEGORY_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                    <Field label="Deliverables and acceptance criteria" htmlFor={id("description")}>
                      <Textarea
                        id={id("description")}
                        value={line.description}
                        onChange={(event) => update(line.key, { description: event.target.value })}
                        maxLength={4000}
                        className="min-h-14"
                      />
                    </Field>
                    <div className={cn("grid items-end gap-3", canViewCost ? "grid-cols-2 md:grid-cols-5" : "grid-cols-2 md:grid-cols-4")}>
                      <Field label="Unit" htmlFor={id("unit")}>
                        <Select
                          id={id("unit")}
                          value={line.billingUnit}
                          onChange={(event) => {
                            if (!isKey(BILLING_UNIT_LABELS, event.target.value)) return;
                            // MRR is monthly by definition: leaving "month" also ends recurrence.
                            update(line.key, { billingUnit: event.target.value, isRecurring: event.target.value === "month" && line.isRecurring });
                          }}
                        >
                          {entriesOf(BILLING_UNIT_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Quantity" htmlFor={id("quantity")}>
                        <Input
                          id={id("quantity")}
                          inputMode="decimal"
                          value={line.quantity}
                          onChange={(event) => update(line.key, { quantity: event.target.value })}
                          aria-invalid={values?.quantityHundredths === null || values?.quantityHundredths === 0}
                          className={numeric}
                        />
                      </Field>
                      <Field label={`Client rate (${currency})`} htmlFor={id("rate")}>
                        <Input
                          id={id("rate")}
                          inputMode="decimal"
                          value={line.rate}
                          onChange={(event) => update(line.key, { rate: event.target.value })}
                          aria-invalid={values?.unitPriceCents === null}
                          placeholder="0.00"
                          className={numeric}
                        />
                      </Field>
                      {canViewCost ? (
                        <Field label="Internal cost rate" htmlFor={id("cost")}>
                          <Input
                            id={id("cost")}
                            inputMode="decimal"
                            value={line.cost}
                            onChange={(event) => update(line.key, { cost: event.target.value })}
                            aria-invalid={values?.internalUnitCostCents === null}
                            placeholder="0.00"
                            className={numeric}
                          />
                        </Field>
                      ) : null}
                      <div className="flex flex-col gap-1">
                        <span className="text-caption font-medium text-fg-2">Amount</span>
                        <span className="num flex h-8 items-center justify-end text-body font-medium text-fg">
                          {amount === null ? "–" : <Money cents={amount} currency={currency} format="exact" />}
                          {line.isRecurring ? <span className="text-fg-3">/mo</span> : null}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-dense">
                        <label className="inline-flex min-h-6 items-center gap-2">
                          <input
                            type="checkbox"
                            className="size-4 accent-(--accent)"
                            checked={line.isRecurring}
                            onChange={(event) =>
                              update(line.key, { isRecurring: event.target.checked, billingUnit: event.target.checked ? "month" : line.billingUnit })
                            }
                          />
                          Recurring monthly
                        </label>
                        <label className="inline-flex min-h-6 items-center gap-2">
                          <input
                            type="checkbox"
                            className="size-4 accent-(--accent)"
                            checked={line.optionalItem}
                            onChange={(event) => update(line.key, { optionalItem: event.target.checked, isSelected: event.target.checked ? line.isSelected : true })}
                          />
                          Optional add-on
                        </label>
                        {line.optionalItem ? (
                          <label className="inline-flex min-h-6 items-center gap-2">
                            <input
                              type="checkbox"
                              className="size-4 accent-(--accent)"
                              checked={line.isSelected}
                              onChange={(event) => update(line.key, { isSelected: event.target.checked })}
                            />
                            Include in totals
                          </label>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="sm" variant="ghost" aria-label={`Move ${line.title || "line"} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                          <ArrowUp aria-hidden className="size-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Move ${line.title || "line"} down`}
                          disabled={index === lines.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          <ArrowDown aria-hidden className="size-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${line.title || "line"}`}
                          onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}
                        >
                          <Trash2 aria-hidden className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="rounded-lg border border-hairline bg-surface p-5">
          <Field label="Assumptions and exclusions" htmlFor="estimate-assumptions" hint="Markdown lists are kept as written and shown to the client.">
            <Textarea
              id="estimate-assumptions"
              value={assumptions}
              onChange={(event) => setAssumptions(event.target.value)}
              maxLength={8000}
              className="min-h-32 font-mono text-dense"
            />
          </Field>
        </section>
      </div>

      <aside className="flex flex-col gap-4 xl:sticky xl:top-16 xl:self-start">
        <section className="rounded-lg border border-hairline bg-surface p-4">
          <MicroLabel>Commercial terms</MicroLabel>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Field label="Discount %" htmlFor="estimate-discount">
              <Input id="estimate-discount" inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} aria-invalid={discountBps === null} className={numeric} />
            </Field>
            <Field label="Tax %" htmlFor="estimate-tax">
              <Input id="estimate-tax" inputMode="decimal" value={tax} onChange={(event) => setTax(event.target.value)} aria-invalid={taxBps === null} className={numeric} />
            </Field>
            <Field label="Months" htmlFor="estimate-months">
              <Input id="estimate-months" inputMode="numeric" value={months} onChange={(event) => setMonths(event.target.value)} aria-invalid={contractMonths === null} className={numeric} />
            </Field>
          </div>
        </section>

        <section className="rounded-lg border border-hairline bg-surface p-4" aria-live="polite">
          <MicroLabel>Totals</MicroLabel>
          <dl className="mt-2 flex flex-col text-dense">
            <SummaryRow label="One-time subtotal" cents={totals.oneTimeSubtotalCents} currency={currency} />
            <SummaryRow label="Monthly subtotal" cents={totals.mrrSubtotalCents} currency={currency} suffix="/mo" />
            {totals.oneTimeDiscountCents + totals.mrrDiscountCents > 0 ? (
              <SummaryRow label="Discount" cents={totals.oneTimeDiscountCents + totals.mrrDiscountCents * (contractMonths ?? 0)} currency={currency} negative />
            ) : null}
            {totals.oneTimeTaxCents + totals.mrrTaxCents > 0 ? (
              <SummaryRow label="Tax" cents={totals.oneTimeTaxCents + totals.mrrTaxCents * (contractMonths ?? 0)} currency={currency} />
            ) : null}
            <div className="mt-2 border-t border-hairline pt-2">
              <SummaryRow label="Total one-time" cents={totals.totalOneTimeCents} currency={currency} strong />
              <SummaryRow label="Total per month" cents={totals.totalMrrCents} currency={currency} suffix="/mo" strong />
            </div>
          </dl>
          <div className="mt-3 border-t border-hairline pt-3">
            <p className="text-micro font-medium text-fg-3 uppercase">Total contract value</p>
            <p className="mt-0.5 text-hero font-semibold text-fg">
              <Money cents={totals.totalContractValueCents} currency={currency} format="exact" />
            </p>
          </div>
        </section>

        {canViewCost ? (
          <section className="rounded-lg border border-hairline bg-surface p-4" aria-live="polite">
            <MicroLabel>Internal: never shown to the client</MicroLabel>
            <dl className="mt-2 flex flex-col text-dense">
              <SummaryRow label="Net revenue (pre-tax)" cents={totals.netContractValueCents} currency={currency} />
              <SummaryRow label="Delivery cost" cents={totals.estimatedInternalCostCents} currency={currency} />
              <SummaryRow
                label="Gross margin"
                cents={Math.max(0, totals.netContractValueCents - totals.estimatedInternalCostCents)}
                currency={currency}
                strong
              />
            </dl>
            <p className={cn("num mt-2 text-display font-semibold", marginBelowFloor ? "text-warning-fg" : "text-fg")}>
              {totals.grossMarginBps === null ? "–" : formatBps(totals.grossMarginBps, 1)}
            </p>
            <div className="relative mt-2 h-1.5 rounded-full bg-hover" role="img" aria-label={`Gross margin ${totals.grossMarginBps === null ? "not available" : formatBps(totals.grossMarginBps, 1)}, floor ${formatBps(marginFloorBps)}`}>
              <div
                className={cn("h-full rounded-full", marginBelowFloor ? "bg-warning-fg" : "bg-success-fg")}
                style={{ width: `${Math.min(100, Math.max(0, (totals.grossMarginBps ?? 0) / 100))}%` }}
              />
              <span aria-hidden className="absolute top-[-3px] h-3 w-px bg-fg" style={{ left: `${marginFloorBps / 100}%` }} />
            </div>
            <p className="num mt-1.5 text-caption text-fg-3">
              {marginBelowFloor ? `Below the ${formatBps(marginFloorBps)} margin floor.` : `Floor ${formatBps(marginFloorBps)}.`}
            </p>
          </section>
        ) : null}

        <section className="flex flex-col gap-2 rounded-lg border border-hairline bg-surface p-4">
          {problems.length > 0 ? (
            <ul className="flex flex-col gap-1 text-caption text-fg-2">
              {problems.map((problem) => (
                <li key={problem} className="flex gap-1.5">
                  <span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-warning-fg" />
                  {problem}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-caption text-fg-3">Ready to save.</p>
          )}
          <FormError message={localError ?? (serverError ? serverError.message : null)} />
          <Button variant={mode.kind === "create" ? "primary" : "secondary"} pending={pending} onClick={() => void onSave(false)}>
            {mode.kind === "create" ? "Save draft" : "Save changes"}
          </Button>
          {mode.kind === "edit" ? (
            <Button variant="primary" pending={pending} onClick={() => void onSave(true)}>
              Save and submit for review
            </Button>
          ) : null}
        </section>
      </aside>
    </div>
  );
}

function SummaryRow({
  label,
  cents,
  currency,
  suffix = "",
  strong = false,
  negative = false,
}: {
  label: string;
  cents: number;
  currency: string;
  suffix?: string;
  strong?: boolean;
  negative?: boolean;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 py-0.5", strong ? "font-medium text-fg" : "text-fg-2")}>
      <dt>{label}</dt>
      <dd className="num text-fg">
        {negative ? "−" : ""}
        <Money cents={cents} currency={currency} format="exact" />
        {suffix}
      </dd>
    </div>
  );
}
