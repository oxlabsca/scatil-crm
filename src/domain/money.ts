// All arithmetic here is integer arithmetic. Money is cents, rates are basis
// points (1250 = 12.50%), quantities are hundredths (150 = 1.50). Products are
// computed in BigInt because cents x hundredths can exceed 2^53 before the
// final division, then narrowed back to a checked safe integer.

export const MAX_SAFE_CENTS = Number.MAX_SAFE_INTEGER;
export const BPS_SCALE = 10_000;
export const QUANTITY_SCALE = 100;

/** Estimates priced below this gross margin are flagged for the reviewer. */
export const MARGIN_FLOOR_BPS = 3000;

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer, received ${value}`);
  }
}

function toSafeNumber(value: bigint, label: string): number {
  if (value > BigInt(MAX_SAFE_CENTS) || value < -BigInt(MAX_SAFE_CENTS)) {
    throw new RangeError(`${label} exceeds the safe integer range`);
  }
  return Number(value);
}

/** Rounds half up. Operands are non-negative, so adding half the divisor then flooring is exact. */
function divideRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

/**
 * quantity (hundredths) x unit price (cents), rounded half up to a whole cent.
 * Must stay identical to the SQL identity
 * `(quantity_hundredths * unit_price_cents + 50) / 100` on estimate_line_items,
 * which rejects any row computed differently.
 */
export function lineSubtotalCents(quantityHundredths: number, unitPriceCents: number): number {
  assertNonNegativeInteger(quantityHundredths, "quantityHundredths");
  assertNonNegativeInteger(unitPriceCents, "unitPriceCents");
  return toSafeNumber(
    divideRoundHalfUp(BigInt(quantityHundredths) * BigInt(unitPriceCents), BigInt(QUANTITY_SCALE)),
    "line subtotal",
  );
}

export function applyBps(amountCents: number, bps: number): number {
  assertNonNegativeInteger(amountCents, "amountCents");
  assertNonNegativeInteger(bps, "bps");
  return toSafeNumber(
    divideRoundHalfUp(BigInt(amountCents) * BigInt(bps), BigInt(BPS_SCALE)),
    "basis-point product",
  );
}

/** (net - cost) / net in basis points, truncated toward zero. Null when there is no revenue to divide by. */
export function grossMarginBps(netRevenueCents: number, costCents: number): number | null {
  assertNonNegativeInteger(netRevenueCents, "netRevenueCents");
  assertNonNegativeInteger(costCents, "costCents");
  if (netRevenueCents === 0) return null;
  const margin = (BigInt(netRevenueCents) - BigInt(costCents)) * BigInt(BPS_SCALE);
  return toSafeNumber(margin / BigInt(netRevenueCents), "gross margin");
}

export interface EstimateLineInput {
  quantityHundredths: number;
  unitPriceCents: number;
  internalUnitCostCents: number;
  isRecurring: boolean;
  optionalItem: boolean;
  isSelected: boolean;
}

export interface EstimateTerms {
  discountBps: number;
  taxBps: number;
  contractMonths: number;
}

export interface EstimateTotals {
  oneTimeSubtotalCents: number;
  mrrSubtotalCents: number;
  oneTimeDiscountCents: number;
  mrrDiscountCents: number;
  oneTimeTaxCents: number;
  mrrTaxCents: number;
  totalOneTimeCents: number;
  totalMrrCents: number;
  totalContractValueCents: number;
  /** Pre-tax revenue over the contract: tax is pass-through and never counts toward margin. */
  netContractValueCents: number;
  estimatedInternalCostCents: number;
  grossMarginBps: number | null;
}

/**
 * The single source of truth for estimate totals. Runs in the browser for the
 * live composer preview and on the server before every write, so the figures a
 * rep sees while typing are the figures that get stored.
 *
 * Order of operations: sum selected lines, apply the discount to each
 * subtotal, tax the discounted amount, each rounded once per subtotal (never
 * per line, which would accumulate rounding drift).
 */
export function computeEstimateTotals(
  lines: readonly EstimateLineInput[],
  terms: EstimateTerms,
): EstimateTotals {
  assertNonNegativeInteger(terms.contractMonths, "contractMonths");
  let oneTimeSubtotal = 0n;
  let mrrSubtotal = 0n;
  let oneTimeCost = 0n;
  let monthlyCost = 0n;

  for (const line of lines) {
    // A deselected optional add-on is shown to the client but priced at zero.
    if (line.optionalItem && !line.isSelected) continue;
    const subtotal = BigInt(lineSubtotalCents(line.quantityHundredths, line.unitPriceCents));
    const cost = BigInt(lineSubtotalCents(line.quantityHundredths, line.internalUnitCostCents));
    if (line.isRecurring) {
      mrrSubtotal += subtotal;
      monthlyCost += cost;
    } else {
      oneTimeSubtotal += subtotal;
      oneTimeCost += cost;
    }
  }

  const oneTimeSubtotalCents = toSafeNumber(oneTimeSubtotal, "one-time subtotal");
  const mrrSubtotalCents = toSafeNumber(mrrSubtotal, "MRR subtotal");
  const oneTimeDiscountCents = applyBps(oneTimeSubtotalCents, terms.discountBps);
  const mrrDiscountCents = applyBps(mrrSubtotalCents, terms.discountBps);
  const oneTimeNet = oneTimeSubtotalCents - oneTimeDiscountCents;
  const mrrNet = mrrSubtotalCents - mrrDiscountCents;
  const oneTimeTaxCents = applyBps(oneTimeNet, terms.taxBps);
  const mrrTaxCents = applyBps(mrrNet, terms.taxBps);
  const totalOneTimeCents = oneTimeNet + oneTimeTaxCents;
  const totalMrrCents = mrrNet + mrrTaxCents;
  const months = BigInt(terms.contractMonths);

  const totalContractValueCents = toSafeNumber(
    BigInt(totalOneTimeCents) + BigInt(totalMrrCents) * months,
    "total contract value",
  );
  const netContractValueCents = toSafeNumber(
    BigInt(oneTimeNet) + BigInt(mrrNet) * months,
    "net contract value",
  );
  const estimatedInternalCostCents = toSafeNumber(
    oneTimeCost + monthlyCost * months,
    "internal cost",
  );

  return {
    oneTimeSubtotalCents,
    mrrSubtotalCents,
    oneTimeDiscountCents,
    mrrDiscountCents,
    oneTimeTaxCents,
    mrrTaxCents,
    totalOneTimeCents,
    totalMrrCents,
    totalContractValueCents,
    netContractValueCents,
    estimatedInternalCostCents,
    grossMarginBps: grossMarginBps(netContractValueCents, estimatedInternalCostCents),
  };
}

// --- Parsing: decimal text to integers without passing through a float ------

function parseScaled(input: string, fractionDigits: number): number | null {
  const cleaned = input.replace(/[\s,$€£%]/g, "");
  const match = /^(\d{1,13})(?:\.(\d*))?$/.exec(cleaned);
  if (!match) return null;
  const whole = match[1] ?? "0";
  const fraction = (match[2] ?? "").padEnd(fractionDigits + 1, "0");
  const kept = fraction.slice(0, fractionDigits);
  const roundUp = (fraction.charCodeAt(fractionDigits) || 48) >= 53;
  const value = BigInt(whole + kept) + (roundUp ? 1n : 0n);
  return value > BigInt(MAX_SAFE_CENTS) ? null : Number(value);
}

/** "1,250.5" -> 125050 */
export const parseMoneyToCents = (input: string): number | null => parseScaled(input, 2);

/** "1.5" -> 150 */
export const parseQuantityToHundredths = (input: string): number | null => parseScaled(input, 2);

/** "12.5" (percent) -> 1250 */
export function parsePercentToBps(input: string): number | null {
  const bps = parseScaled(input, 2);
  return bps === null || bps > BPS_SCALE ? null : bps;
}

// --- Formatting. Render the output inside an element with `tabular-nums`. ---

const currencyFormatters = new Map<string, Intl.NumberFormat>();

function currencyFormatter(currency: string, fractionDigits: number, compact: boolean) {
  const key = `${currency}:${fractionDigits}:${compact}`;
  let formatter = currencyFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: compact ? 0 : fractionDigits,
      maximumFractionDigits: compact ? 1 : fractionDigits,
      ...(compact ? { notation: "compact" as const } : {}),
    });
    currencyFormatters.set(key, formatter);
  }
  return formatter;
}

/** Whole currency units for lists and KPIs: 11200000 -> "$112,000". */
export function formatCents(cents: number, currency = "USD"): string {
  return currencyFormatter(currency, 0, false).format(Math.round(cents / 100));
}

/** Exact to the cent, for estimates and anything a client signs: 125050 -> "$1,250.50". */
export function formatCentsExact(cents: number, currency = "USD"): string {
  return currencyFormatter(currency, 2, false).format(cents / 100);
}

/** Chart axes and Kanban column totals: 11200000 -> "$112K". */
export function formatCentsCompact(cents: number, currency = "USD"): string {
  return currencyFormatter(currency, 0, true).format(cents / 100);
}

export function formatBps(bps: number, fractionDigits = 0): string {
  return `${(bps / 100).toFixed(fractionDigits)}%`;
}

export function formatQuantity(hundredths: number): string {
  const whole = Math.trunc(hundredths / QUANTITY_SCALE);
  const fraction = hundredths % QUANTITY_SCALE;
  if (fraction === 0) return whole.toLocaleString("en-US");
  return `${whole.toLocaleString("en-US")}.${String(fraction).padStart(2, "0").replace(/0$/, "")}`;
}

/** Signed change between two periods in basis points; null when the base period is zero. */
export function deltaBps(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) * BPS_SCALE) / previous);
}

export const centsToInputValue = (cents: number): string => (cents / 100).toFixed(2);
export const hundredthsToInputValue = (hundredths: number): string =>
  (hundredths / QUANTITY_SCALE).toFixed(2).replace(/\.?0+$/, "");
export const bpsToInputValue = (bps: number): string => (bps / 100).toFixed(2).replace(/\.?0+$/, "");
