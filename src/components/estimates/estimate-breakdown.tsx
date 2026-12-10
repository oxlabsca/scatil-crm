import { Money } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import type { BillingUnit, ScopeCategory } from "@/db/schema";
import { BILLING_UNIT_LABELS, SCOPE_CATEGORY_LABELS } from "@/domain/labels";
import { formatBps, formatQuantity, type EstimateTotals } from "@/domain/money";

export interface BreakdownLine {
  id: string;
  category: ScopeCategory;
  title: string;
  description: string | null;
  billingUnit: BillingUnit;
  isRecurring: boolean;
  quantityHundredths: number;
  unitPriceCents: number;
  lineSubtotalCents: number;
  optionalItem: boolean;
  isSelected: boolean;
}

type ClientTotals = Omit<EstimateTotals, "estimatedInternalCostCents" | "grossMarginBps">;

/**
 * The priced scope as the client reads it: lines grouped by category, then
 * one-time and monthly totals side by side. Shared by the internal estimate
 * page and the public portal, so both always show the same document. It takes
 * no cost or margin props at all, which is what keeps them off the portal.
 */
export function EstimateBreakdown({
  lines,
  totals,
  currency,
  discountBps,
  taxBps,
  contractMonths,
  onToggleOptional,
}: {
  lines: readonly BreakdownLine[];
  totals: ClientTotals;
  currency: string;
  discountBps: number;
  taxBps: number;
  contractMonths: number;
  /** When set, optional add-ons render a checkbox the reader can toggle. */
  onToggleOptional?: (lineId: string, selected: boolean) => void;
}) {
  const categories = [...new Set(lines.map((line) => line.category))];
  const hasRecurring = totals.mrrSubtotalCents > 0;
  const hasOneTime = totals.oneTimeSubtotalCents > 0 || !hasRecurring;

  return (
    <div className="flex flex-col gap-6">
      <div className="overflow-x-auto rounded-lg border border-hairline">
        <table className="w-full border-collapse text-dense">
          <caption className="sr-only">Scope and pricing</caption>
          <thead>
            <tr className="border-b border-hairline bg-sunken text-micro font-medium text-fg-3 uppercase">
              <th scope="col" className="h-9 px-3 text-left">Scope</th>
              <th scope="col" className="h-9 px-3 text-right">Qty</th>
              <th scope="col" className="h-9 px-3 text-left">Unit</th>
              <th scope="col" className="h-9 px-3 text-right">Rate</th>
              <th scope="col" className="h-9 px-3 text-right">Amount</th>
            </tr>
          </thead>
          {categories.map((category) => (
            <tbody key={category}>
              <tr className="border-b border-hairline">
                <th scope="colgroup" colSpan={5} className="bg-surface px-3 pt-3 pb-1 text-left text-micro font-medium text-fg-3 uppercase">
                  {SCOPE_CATEGORY_LABELS[category]}
                </th>
              </tr>
              {lines
                .filter((line) => line.category === category)
                .map((line) => {
                  const excluded = line.optionalItem && !line.isSelected;
                  return (
                    <tr key={line.id} className="border-b border-hairline align-top last:border-b-0">
                      <td className="px-3 py-2">
                        <p className="font-medium text-fg">
                          {line.title}
                          {line.optionalItem && !onToggleOptional ? (
                            <Badge tone="neutral" dot={false} className="ml-2 align-middle">
                              {excluded ? "Optional, not included" : "Optional, included"}
                            </Badge>
                          ) : null}
                        </p>
                        {line.optionalItem && onToggleOptional ? (
                          <label className="mt-1 inline-flex min-h-6 cursor-pointer items-center gap-2 text-caption text-fg-2">
                            <input
                              type="checkbox"
                              className="size-4 accent-(--accent)"
                              checked={line.isSelected}
                              onChange={(event) => onToggleOptional(line.id, event.target.checked)}
                            />
                            Optional add-on: include in the totals
                          </label>
                        ) : null}
                        {line.description ? <p className="mt-0.5 max-w-prose whitespace-pre-line text-fg-2">{line.description}</p> : null}
                      </td>
                      <td className="num px-3 py-2 text-right text-fg-2">{formatQuantity(line.quantityHundredths)}</td>
                      <td className="px-3 py-2 text-fg-2">
                        {BILLING_UNIT_LABELS[line.billingUnit]}
                        {line.isRecurring ? ", recurring" : ""}
                      </td>
                      <td className="px-3 py-2 text-right text-fg-2">
                        <Money cents={line.unitPriceCents} currency={currency} format="exact" />
                      </td>
                      <td className={`px-3 py-2 text-right ${excluded ? "text-fg-3 line-through" : "text-fg"}`}>
                        <Money cents={line.lineSubtotalCents} currency={currency} format="exact" />
                        {line.isRecurring ? <span className="text-fg-3">/mo</span> : null}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          ))}
        </table>
      </div>

      <div className={`grid gap-4 ${hasOneTime && hasRecurring ? "sm:grid-cols-2" : ""}`}>
        {hasOneTime ? (
          <TotalsCard
            heading="One-time"
            subtotal={totals.oneTimeSubtotalCents}
            discount={totals.oneTimeDiscountCents}
            tax={totals.oneTimeTaxCents}
            total={totals.totalOneTimeCents}
            totalLabel="Total one-time"
            suffix=""
            currency={currency}
            discountBps={discountBps}
            taxBps={taxBps}
          />
        ) : null}
        {hasRecurring ? (
          <TotalsCard
            heading={`Monthly, for ${contractMonths} month${contractMonths === 1 ? "" : "s"}`}
            subtotal={totals.mrrSubtotalCents}
            discount={totals.mrrDiscountCents}
            tax={totals.mrrTaxCents}
            total={totals.totalMrrCents}
            totalLabel="Total per month"
            suffix="/mo"
            currency={currency}
            discountBps={discountBps}
            taxBps={taxBps}
          />
        ) : null}
      </div>

      <div className="flex items-baseline justify-between rounded-lg border border-strong bg-surface px-4 py-3">
        <p className="text-dense font-medium text-fg">Total contract value</p>
        <p className="text-display font-semibold text-fg">
          <Money cents={totals.totalContractValueCents} currency={currency} format="exact" />
        </p>
      </div>
    </div>
  );
}

function TotalsCard({
  heading,
  subtotal,
  discount,
  tax,
  total,
  totalLabel,
  suffix,
  currency,
  discountBps,
  taxBps,
}: {
  heading: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  totalLabel: string;
  suffix: string;
  currency: string;
  discountBps: number;
  taxBps: number;
}) {
  const row = "flex items-baseline justify-between gap-4 py-1 text-dense";
  return (
    <div className="rounded-lg border border-hairline bg-surface px-4 py-3">
      <p className="mb-1 text-micro font-medium text-fg-3 uppercase">{heading}</p>
      <dl>
        <div className={row}>
          <dt className="text-fg-2">Subtotal</dt>
          <dd><Money cents={subtotal} currency={currency} format="exact" /></dd>
        </div>
        {discount > 0 ? (
          <div className={row}>
            <dt className="text-fg-2">Discount <span className="num">({formatBps(discountBps, 2)})</span></dt>
            <dd className="num">−<Money cents={discount} currency={currency} format="exact" /></dd>
          </div>
        ) : null}
        {tax > 0 ? (
          <div className={row}>
            <dt className="text-fg-2">Tax <span className="num">({formatBps(taxBps, 2)})</span></dt>
            <dd><Money cents={tax} currency={currency} format="exact" /></dd>
          </div>
        ) : null}
        <div className={`${row} mt-1 border-t border-hairline pt-2 font-semibold text-fg`}>
          <dt>{totalLabel}</dt>
          <dd>
            <Money cents={total} currency={currency} format="exact" />
            {suffix}
          </dd>
        </div>
      </dl>
    </div>
  );
}
