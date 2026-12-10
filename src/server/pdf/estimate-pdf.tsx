import "server-only";

import { Document, Page, renderToStream, StyleSheet, Text, View } from "@react-pdf/renderer";

import { BILLING_UNIT_LABELS, PRICING_MODEL_LABELS, SCOPE_CATEGORY_LABELS } from "@/domain/labels";
import { formatBps, formatCentsExact, formatQuantity } from "@/domain/money";
import { formatDateLong } from "@/lib/dates";
import type { PublicEstimate } from "@/server/repositories/estimates";

// Rendered with @react-pdf/renderer: a pure JavaScript layout engine with the
// standard Helvetica faces built in. No headless browser, no font download,
// nothing that would not fit in a serverless function bundle.

/** The client-safe estimate shape. It has no cost or margin fields to leak. */
export type PdfEstimate = Omit<PublicEstimate, "id" | "workspaceId" | "decidedAt" | "clientSignerName">;

const INK = "#15191d";
const MUTED = "#51565c";
const FAINT = "#646970";
const HAIRLINE = "#e3e5e8";

const styles = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 56, paddingHorizontal: 48, fontFamily: "Helvetica", fontSize: 9.5, color: INK, lineHeight: 1.45 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 28 },
  agency: { fontFamily: "Helvetica-Bold", fontSize: 12 },
  meta: { fontSize: 8.5, color: FAINT, textAlign: "right" },
  micro: { fontSize: 7.5, color: FAINT, letterSpacing: 0.6, textTransform: "uppercase", marginBottom: 4 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 18, lineHeight: 1.25, marginBottom: 4 },
  subtitle: { color: MUTED, marginBottom: 20 },
  section: { marginBottom: 18 },
  paragraph: { color: MUTED, marginBottom: 6 },
  bullet: { flexDirection: "row", marginBottom: 3 },
  bulletMark: { width: 10, color: FAINT },
  bulletText: { flex: 1, color: MUTED },
  tableHead: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: INK, paddingBottom: 4, marginBottom: 2 },
  headCell: { fontSize: 7.5, color: FAINT, letterSpacing: 0.6, textTransform: "uppercase" },
  category: { fontSize: 7.5, color: FAINT, letterSpacing: 0.6, textTransform: "uppercase", marginTop: 10, marginBottom: 2 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: HAIRLINE, paddingVertical: 5 },
  colScope: { flex: 1, paddingRight: 10 },
  colQty: { width: 46, textAlign: "right" },
  colUnit: { width: 62, paddingLeft: 8, color: MUTED },
  colRate: { width: 72, textAlign: "right", color: MUTED },
  colAmount: { width: 84, textAlign: "right" },
  lineTitle: { fontFamily: "Helvetica-Bold" },
  lineDescription: { color: MUTED, fontSize: 8.5, marginTop: 1 },
  struck: { textDecoration: "line-through", color: FAINT },
  totals: { marginTop: 14, alignSelf: "flex-end", width: 250 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  totalLabel: { color: MUTED },
  totalStrong: { fontFamily: "Helvetica-Bold" },
  grand: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: INK, marginTop: 6, paddingTop: 6 },
  grandValue: { fontFamily: "Helvetica-Bold", fontSize: 13 },
  footer: { position: "absolute", left: 48, right: 48, bottom: 28, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: FAINT },
});

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .map((line, index) => {
          const bullet = /^[-*]\s+(.*)$/.exec(line);
          return bullet ? (
            <View key={index} style={styles.bullet}>
              <Text style={styles.bulletMark}>•</Text>
              <Text style={styles.bulletText}>{bullet[1]}</Text>
            </View>
          ) : (
            <Text key={index} style={styles.paragraph}>
              {line}
            </Text>
          );
        })}
    </>
  );
}

function EstimateDocument({ estimate }: { estimate: PdfEstimate }) {
  const money = (cents: number) => formatCentsExact(cents, estimate.currency);
  const categories = [...new Set(estimate.lines.map((line) => line.category))];
  const { totals } = estimate;
  const reference = `${estimate.estimateNumber} v${estimate.versionNumber}`;

  return (
    <Document title={`${estimate.title} (${reference})`} author={estimate.agencyName} subject={`Proposal for ${estimate.companyName}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header} fixed>
          <Text style={styles.agency}>{estimate.agencyName}</Text>
          <View>
            <Text style={styles.meta}>{reference}</Text>
            {estimate.sentAt ? <Text style={styles.meta}>Issued {formatDateLong(estimate.sentAt)}</Text> : <Text style={styles.meta}>DRAFT: not yet issued</Text>}
            {estimate.validUntil ? <Text style={styles.meta}>Valid until {formatDateLong(estimate.validUntil)}</Text> : null}
          </View>
        </View>

        <Text style={styles.micro}>Proposal for {estimate.companyName}</Text>
        <Text style={styles.title}>{estimate.title}</Text>
        <Text style={styles.subtitle}>{PRICING_MODEL_LABELS[estimate.pricingModel]}</Text>

        {estimate.executiveSummary ? (
          <View style={styles.section}>
            <Text style={styles.micro}>Summary</Text>
            <Paragraphs text={estimate.executiveSummary} />
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.tableHead}>
            <Text style={[styles.headCell, styles.colScope]}>Scope</Text>
            <Text style={[styles.headCell, styles.colQty]}>Qty</Text>
            <Text style={[styles.headCell, styles.colUnit]}>Unit</Text>
            <Text style={[styles.headCell, styles.colRate]}>Rate</Text>
            <Text style={[styles.headCell, styles.colAmount]}>Amount</Text>
          </View>
          {categories.map((category) => (
            <View key={category}>
              <Text style={styles.category}>{SCOPE_CATEGORY_LABELS[category]}</Text>
              {estimate.lines
                .filter((line) => line.category === category)
                .map((line) => {
                  const excluded = line.optionalItem && !line.isSelected;
                  return (
                    // wrap={false}: a line item is never split across two pages.
                    <View key={line.id} style={styles.row} wrap={false}>
                      <View style={styles.colScope}>
                        <Text style={styles.lineTitle}>
                          {line.title}
                          {line.optionalItem ? (excluded ? "  (optional, not included)" : "  (optional, included)") : ""}
                        </Text>
                        {line.description ? <Text style={styles.lineDescription}>{line.description}</Text> : null}
                      </View>
                      <Text style={styles.colQty}>{formatQuantity(line.quantityHundredths)}</Text>
                      <Text style={styles.colUnit}>{BILLING_UNIT_LABELS[line.billingUnit]}</Text>
                      <Text style={styles.colRate}>{money(line.unitPriceCents)}</Text>
                      <Text style={excluded ? [styles.colAmount, styles.struck] : styles.colAmount}>
                        {money(line.lineSubtotalCents)}
                        {line.isRecurring ? "/mo" : ""}
                      </Text>
                    </View>
                  );
                })}
            </View>
          ))}

          <View style={styles.totals} wrap={false}>
            {totals.oneTimeSubtotalCents > 0 ? (
              <>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>One-time subtotal</Text>
                  <Text>{money(totals.oneTimeSubtotalCents)}</Text>
                </View>
                {totals.oneTimeDiscountCents > 0 ? (
                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Discount ({formatBps(estimate.discountBps, 2)})</Text>
                    <Text>-{money(totals.oneTimeDiscountCents)}</Text>
                  </View>
                ) : null}
                {totals.oneTimeTaxCents > 0 ? (
                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Tax ({formatBps(estimate.taxBps, 2)})</Text>
                    <Text>{money(totals.oneTimeTaxCents)}</Text>
                  </View>
                ) : null}
                <View style={styles.totalRow}>
                  <Text style={styles.totalStrong}>Total one-time</Text>
                  <Text style={styles.totalStrong}>{money(totals.totalOneTimeCents)}</Text>
                </View>
              </>
            ) : null}
            {totals.mrrSubtotalCents > 0 ? (
              <>
                <View style={[styles.totalRow, { marginTop: 6 }]}>
                  <Text style={styles.totalLabel}>Monthly subtotal</Text>
                  <Text>{money(totals.mrrSubtotalCents)}/mo</Text>
                </View>
                {totals.mrrDiscountCents > 0 ? (
                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Discount ({formatBps(estimate.discountBps, 2)})</Text>
                    <Text>-{money(totals.mrrDiscountCents)}/mo</Text>
                  </View>
                ) : null}
                {totals.mrrTaxCents > 0 ? (
                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Tax ({formatBps(estimate.taxBps, 2)})</Text>
                    <Text>{money(totals.mrrTaxCents)}/mo</Text>
                  </View>
                ) : null}
                <View style={styles.totalRow}>
                  <Text style={styles.totalStrong}>
                    Total per month, for {estimate.contractMonths} month{estimate.contractMonths === 1 ? "" : "s"}
                  </Text>
                  <Text style={styles.totalStrong}>{money(totals.totalMrrCents)}/mo</Text>
                </View>
              </>
            ) : null}
            <View style={styles.grand}>
              <Text style={styles.totalStrong}>Total contract value</Text>
              <Text style={styles.grandValue}>{money(totals.totalContractValueCents)}</Text>
            </View>
          </View>
        </View>

        {estimate.assumptionsAndExclusions ? (
          <View style={styles.section}>
            <Text style={styles.micro}>Assumptions and exclusions</Text>
            <Paragraphs text={estimate.assumptionsAndExclusions} />
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>
            {estimate.agencyName} · {reference} · Amounts in {estimate.currency}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

/**
 * Renders the estimate and returns it as a web ReadableStream, so the route
 * handler starts sending bytes while later pages are still being laid out and
 * never holds the whole file in memory.
 */
export async function streamEstimatePdf(estimate: PdfEstimate): Promise<ReadableStream<Uint8Array>> {
  const nodeStream = await renderToStream(<EstimateDocument estimate={estimate} />);
  const iterator = nodeStream[Symbol.asyncIterator]();
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await iterator.next();
      if (done) {
        controller.close();
        return;
      }
      controller.enqueue(typeof value === "string" ? encoder.encode(value) : new Uint8Array(value));
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

export function pdfResponse(stream: ReadableStream<Uint8Array>, filename: string, immutable: boolean): Response {
  return new Response(stream, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      // A sent version can never change, so its PDF may be cached privately.
      // A draft changes on every save and must always be regenerated.
      "Cache-Control": immutable ? "private, max-age=3600" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
