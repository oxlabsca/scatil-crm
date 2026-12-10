import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PortalProposal } from "@/components/portal/portal-client";
import { Prose } from "@/components/ui/prose";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { PRICING_MODEL_LABELS, type StatusTone } from "@/domain/labels";
import { portalTokenInput } from "@/domain/schemas";
import { CLIENT_ACTIONABLE_ESTIMATE_STATUSES } from "@/domain/state-machines";
import { formatDateLong } from "@/lib/dates";
import { getPublicEstimate, type PublicEstimate } from "@/server/repositories/estimates";

export const metadata: Metadata = {
  title: "Proposal",
  robots: { index: false, follow: false },
};

const TONE_CLASS: Record<StatusTone, string> = {
  neutral: "border-hairline bg-sunken text-fg-2",
  info: "border-info-border bg-info-bg text-info-fg",
  warning: "border-warning-border bg-warning-bg text-warning-fg",
  success: "border-success-border bg-success-bg text-success-fg",
  danger: "border-danger-border bg-danger-bg text-danger-fg",
};

function banner(estimate: PublicEstimate): { tone: StatusTone; text: string } | null {
  switch (estimate.status) {
    case "accepted_signed":
      return {
        tone: "success",
        text: `Accepted${estimate.clientSignerName ? ` by ${estimate.clientSignerName}` : ""}${estimate.decidedAt ? ` on ${formatDateLong(estimate.decidedAt)}` : ""}. Thank you. ${estimate.agencyName} will be in touch about next steps.`,
      };
    case "revision_requested":
      return { tone: "info", text: "Your change request has been received. An updated version will be sent to you." };
    case "declined":
      return { tone: "neutral", text: "This proposal was declined. Contact us if you would like to reopen it." };
    case "expired":
      return {
        tone: "warning",
        text: `This proposal expired${estimate.validUntil ? ` on ${formatDateLong(estimate.validUntil)}` : ""}. Contact ${estimate.agencyName} for an updated version.`,
      };
    case "superseded":
      return { tone: "warning", text: "A newer version of this proposal has replaced this one. Please use the link in the most recent email." };
    default:
      return null;
  }
}

export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  // A malformed token is rejected before it reaches the database, and an
  // unknown one gets the same 404: the page never confirms what exists.
  const parsed = portalTokenInput.safeParse(await params);
  const estimate = parsed.success ? await getPublicEstimate(parsed.data.token) : null;
  if (!parsed.success || !estimate) notFound();

  const notice = banner(estimate);
  const actionable = CLIENT_ACTIONABLE_ESTIMATE_STATUSES.includes(estimate.status);

  return (
    <div className="min-h-dvh bg-canvas">
      <div className="mx-auto flex max-w-3xl flex-col px-6 pt-10">
        <header className="flex items-start justify-between gap-4 border-b border-hairline pb-6">
          <div>
            <p className="text-title-sm font-semibold text-fg">{estimate.agencyName}</p>
            <p className="num mt-0.5 font-mono text-caption text-fg-3">
              {estimate.estimateNumber} v{estimate.versionNumber}
            </p>
          </div>
          <div className="flex items-start gap-3">
            <dl className="num text-right text-caption text-fg-3">
              {estimate.sentAt ? (
                <div>
                  <dt className="inline">Issued </dt>
                  <dd className="inline text-fg-2">{formatDateLong(estimate.sentAt)}</dd>
                </div>
              ) : null}
              {estimate.validUntil ? (
                <div>
                  <dt className="inline">Valid until </dt>
                  <dd className="inline text-fg-2">{formatDateLong(estimate.validUntil)}</dd>
                </div>
              ) : null}
            </dl>
            <ThemeToggle />
          </div>
        </header>

        <main className="flex flex-col gap-8 pt-8">
          {notice ? (
            <p role="status" className={`rounded-sm border px-3 py-2 text-dense ${TONE_CLASS[notice.tone]}`}>
              {notice.text}
            </p>
          ) : null}

          <div>
            <p className="text-micro font-medium text-fg-3 uppercase">Proposal for {estimate.companyName}</p>
            <h1 className="mt-1 text-display font-semibold text-fg">{estimate.title}</h1>
            <p className="mt-1 text-dense text-fg-2">{PRICING_MODEL_LABELS[estimate.pricingModel]}</p>
          </div>

          {estimate.executiveSummary ? (
            <section aria-labelledby="summary-heading">
              <h2 id="summary-heading" className="mb-2 text-micro font-medium text-fg-3 uppercase">
                Summary
              </h2>
              <Prose text={estimate.executiveSummary} />
            </section>
          ) : null}

          <section aria-labelledby="scope-heading">
            <h2 id="scope-heading" className="mb-3 text-micro font-medium text-fg-3 uppercase">
              Scope and pricing
            </h2>
            <PortalProposal token={parsed.data.token} estimate={estimate} actionable={actionable}>
              {estimate.assumptionsAndExclusions ? (
                <section aria-labelledby="assumptions-heading" className="mt-8">
                  <h2 id="assumptions-heading" className="mb-2 text-micro font-medium text-fg-3 uppercase">
                    Assumptions and exclusions
                  </h2>
                  <Prose text={estimate.assumptionsAndExclusions} />
                </section>
              ) : null}
            </PortalProposal>
          </section>
        </main>
      </div>
    </div>
  );
}
