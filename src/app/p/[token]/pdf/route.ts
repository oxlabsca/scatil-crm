import { portalTokenInput } from "@/domain/schemas";
import { pdfResponse, streamEstimatePdf } from "@/server/pdf/estimate-pdf";
import { getPublicEstimate } from "@/server/repositories/estimates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The client's copy of the proposal. The share token in the path is the only credential. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const parsed = portalTokenInput.safeParse(await params);
  const estimate = parsed.success ? await getPublicEstimate(parsed.data.token) : null;
  if (!estimate) return new Response("Not found", { status: 404 });

  const stream = await streamEstimatePdf(estimate);
  return pdfResponse(stream, `${estimate.estimateNumber}-v${estimate.versionNumber}.pdf`, false);
}
