import { authorizeWorkspace } from "@/lib/tenant-guard";
import { EDITABLE_ESTIMATE_STATUSES } from "@/domain/state-machines";
import { pdfResponse, streamEstimatePdf } from "@/server/pdf/estimate-pdf";
import { getEstimateDetail } from "@/server/repositories/estimates";

// The PDF layout engine depends on Node.js streams and Buffer; this route
// must stay on the Node.js runtime and never be moved to the edge.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS_BY_CODE = { UNAUTHORIZED: 401, FORBIDDEN_ROLE: 403 } as const;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const access = await authorizeWorkspace("records.read");
  if (!access.ok) {
    const status = access.error.code === "FORBIDDEN_ROLE" ? STATUS_BY_CODE.FORBIDDEN_ROLE : STATUS_BY_CODE.UNAUTHORIZED;
    return Response.json({ error: access.error.message }, { status });
  }

  const { id } = await params;
  const detail = /^[0-9a-f-]{36}$/i.test(id) ? await getEstimateDetail(access.data, id) : null;
  // Same 404 for "no such estimate" and "another workspace's estimate".
  if (!detail) return Response.json({ error: "Estimate not found." }, { status: 404 });

  const { estimate, totals } = detail;
  const stream = await streamEstimatePdf({
    agencyName: access.data.workspace.name,
    companyName: detail.companyName,
    estimateNumber: estimate.estimateNumber,
    versionNumber: estimate.versionNumber,
    title: estimate.title,
    executiveSummary: estimate.executiveSummary,
    assumptionsAndExclusions: estimate.assumptionsAndExclusions,
    status: detail.effectiveStatus,
    pricingModel: estimate.pricingModel,
    currency: estimate.currency,
    discountBps: estimate.discountBps,
    taxBps: estimate.taxBps,
    contractMonths: estimate.contractMonths,
    validUntil: estimate.validUntil,
    sentAt: estimate.sentAt,
    // Mapped field by field: the internal cost on each line is dropped here
    // and can never reach the document, whatever the viewer's role.
    lines: detail.lines.map((line) => ({
      id: line.id,
      category: line.category,
      title: line.title,
      description: line.description,
      billingUnit: line.billingUnit,
      isRecurring: line.isRecurring,
      quantityHundredths: line.quantityHundredths,
      unitPriceCents: line.unitPriceCents,
      lineSubtotalCents: line.lineSubtotalCents,
      optionalItem: line.optionalItem,
      isSelected: line.isSelected,
    })),
    totals: {
      oneTimeSubtotalCents: totals.oneTimeSubtotalCents,
      mrrSubtotalCents: totals.mrrSubtotalCents,
      oneTimeDiscountCents: totals.oneTimeDiscountCents,
      mrrDiscountCents: totals.mrrDiscountCents,
      oneTimeTaxCents: totals.oneTimeTaxCents,
      mrrTaxCents: totals.mrrTaxCents,
      totalOneTimeCents: totals.totalOneTimeCents,
      totalMrrCents: totals.totalMrrCents,
      totalContractValueCents: totals.totalContractValueCents,
      netContractValueCents: totals.netContractValueCents,
    },
  });

  return pdfResponse(
    stream,
    `${estimate.estimateNumber}-v${estimate.versionNumber}.pdf`,
    !EDITABLE_ESTIMATE_STATUSES.includes(estimate.status),
  );
}
