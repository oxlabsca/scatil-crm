import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EstimateComposer } from "@/components/estimates/composer";
import { PdfLink, ReturnToDraftButton, ReviseEstimateButton, SendEstimateButton } from "@/components/estimates/estimate-actions";
import { EstimateBreakdown } from "@/components/estimates/estimate-breakdown";
import { AddFollowUpButton, NoteComposer } from "@/components/follow-ups/record-tools";
import { EstimateStatusBadge, Money } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { Facts, MicroLabel, PageHeader, Panel } from "@/components/ui/panel";
import { Prose } from "@/components/ui/prose";
import { PRICING_MODEL_LABELS } from "@/domain/labels";
import { formatBps, MARGIN_FLOOR_BPS } from "@/domain/money";
import { can } from "@/domain/permissions";
import { EDITABLE_ESTIMATE_STATUSES, REVISABLE_ESTIMATE_STATUSES } from "@/domain/state-machines";
import { formatDate, formatDateTime } from "@/lib/dates";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { getTimeline } from "@/server/repositories/activities";
import { getEstimateDetail } from "@/server/repositories/estimates";

export const metadata: Metadata = { title: "Estimate" };

export default async function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const context = await requireWorkspaceAccess();
  const { id } = await params;
  const detail = /^[0-9a-f-]{36}$/i.test(id) ? await getEstimateDetail(context, id) : null;
  if (!detail) notFound();

  const { estimate } = detail;
  const now = new Date();
  const timeline = await getTimeline(context, { entityType: "estimate", entityId: estimate.id }, 40);
  const label = `${estimate.estimateNumber} v${estimate.versionNumber}`;
  const canWrite = can(context.role, "estimates.write");
  const canSend = can(context.role, "estimates.send");
  const editable = EDITABLE_ESTIMATE_STATUSES.includes(estimate.status);
  const revisable = estimate.isLatestVersion && REVISABLE_ESTIMATE_STATUSES.includes(detail.effectiveStatus);
  const latest = detail.versions.find((version) => version.isLatestVersion);

  return (
    <div className="flex flex-col gap-5 p-6">
      <nav aria-label="Breadcrumb" className="text-caption text-fg-3">
        <Link href="/estimates" className="underline-offset-2 hover:text-fg hover:underline">
          Estimates
        </Link>
        <span aria-hidden> / </span>
        <span className="num">{label}</span>
      </nav>

      <PageHeader
        title={estimate.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-caption">{label}</span>
            <EstimateStatusBadge status={detail.effectiveStatus} />
            <Link href={`/deals?inspect=${estimate.dealId}`} className="underline-offset-2 hover:text-fg hover:underline">
              {detail.companyName}: {detail.dealTitle}
            </Link>
          </span>
        }
        actions={
          <>
            <PdfLink href={`/api/estimates/${estimate.id}/pdf`} />
            {can(context.role, "followups.write") ? <AddFollowUpButton target={{ estimateId: estimate.id }} defaultTitle={`Follow up on ${label}`} /> : null}
            {estimate.status === "internal_review" && canSend ? <ReturnToDraftButton id={estimate.id} version={estimate.version} /> : null}
            {/* Mounted for every sender regardless of status: sending revalidates this page, and the
                dialog holding the one-time share link has to survive that re-render. */}
            {canSend ? (
              <SendEstimateButton
                id={estimate.id}
                version={estimate.version}
                label={label}
                available={estimate.status === "internal_review"}
                recipientEmail={detail.recipient?.email ?? null}
                recipientName={detail.recipient?.name ?? null}
              />
            ) : null}
            {revisable && canWrite ? (
              <ReviseEstimateButton id={estimate.id} version={estimate.version} nextVersionNumber={estimate.versionNumber + 1} />
            ) : null}
          </>
        }
      />

      {!estimate.isLatestVersion && latest ? (
        <p className="rounded-sm border border-warning-border bg-warning-bg px-3 py-2 text-dense text-warning-fg">
          This is a historical version, kept exactly as it was sent.{" "}
          <Link href={`/estimates/${latest.id}`} className="font-medium underline underline-offset-2">
            Open the current version (v{latest.versionNumber})
          </Link>
          .
        </p>
      ) : null}
      {estimate.status === "internal_review" && !canSend ? (
        <p className="rounded-sm border border-info-border bg-info-bg px-3 py-2 text-dense text-info-fg">
          Waiting for an owner or sales lead to approve and send. You can keep editing until then.
        </p>
      ) : null}
      {estimate.clientDecisionNote ? (
        <Panel title={detail.effectiveStatus === "declined" ? "Client declined" : "Client response"}>
          <p className="text-dense whitespace-pre-line text-fg">{estimate.clientDecisionNote}</p>
          {estimate.decidedAt ? <p className="num mt-1 text-caption text-fg-3">{formatDateTime(estimate.decidedAt)}</p> : null}
        </Panel>
      ) : null}

      {editable && canWrite ? (
        <EstimateComposer
          // Remount when the row version changes, so the form always carries
          // the version it will be checked against on save.
          key={estimate.version}
          mode={{ kind: "edit", id: estimate.id, version: estimate.version, estimateNumber: estimate.estimateNumber, versionNumber: estimate.versionNumber }}
          deals={[]}
          defaultDealId={estimate.dealId}
          currency={estimate.currency}
          canViewCost={detail.canViewCost}
          marginFloorBps={MARGIN_FLOOR_BPS}
          initial={{
            title: estimate.title,
            executiveSummary: estimate.executiveSummary ?? "",
            assumptionsAndExclusions: estimate.assumptionsAndExclusions ?? "",
            pricingModel: estimate.pricingModel,
            discountBps: estimate.discountBps,
            taxBps: estimate.taxBps,
            contractMonths: estimate.contractMonths,
            validUntil: estimate.validUntil ?? "",
            lines: detail.lines,
          }}
        />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-6">
            {estimate.executiveSummary ? (
              <Panel title="Executive summary">
                <Prose text={estimate.executiveSummary} />
              </Panel>
            ) : null}
            <EstimateBreakdown
              lines={detail.lines}
              totals={detail.totals}
              currency={estimate.currency}
              discountBps={estimate.discountBps}
              taxBps={estimate.taxBps}
              contractMonths={estimate.contractMonths}
            />
            {estimate.assumptionsAndExclusions ? (
              <Panel title="Assumptions and exclusions">
                <Prose text={estimate.assumptionsAndExclusions} />
              </Panel>
            ) : null}
          </div>

          <aside className="flex flex-col gap-4">
            <Panel title="Status">
              <Facts
                columns={1}
                items={[
                  { label: "Pricing model", value: PRICING_MODEL_LABELS[estimate.pricingModel] },
                  { label: "Prepared by", value: detail.createdByName },
                  { label: "Sent", value: estimate.sentAt ? formatDateTime(estimate.sentAt) : "Not sent" },
                  { label: "Valid until", value: estimate.validUntil ? formatDate(estimate.validUntil, now) : "–" },
                  {
                    label: "Client views",
                    value: estimate.sentAt ? `${estimate.viewCount}${estimate.lastViewedAt ? `, last ${formatDateTime(estimate.lastViewedAt)}` : ""}` : "–",
                  },
                  ...(estimate.publicTokenHint ? [{ label: "Share link", value: `ends in ${estimate.publicTokenHint}` }] : []),
                  ...(estimate.clientSignerName
                    ? [{ label: "Accepted by", value: `${estimate.clientSignerName} (${estimate.clientSignerEmail ?? "no email"})` }]
                    : []),
                ]}
              />
            </Panel>
            {detail.canViewCost ? (
              <Panel title="Internal margin">
                <Facts
                  columns={1}
                  items={[
                    { label: "Net revenue (pre-tax)", value: <Money cents={detail.totals.netContractValueCents} currency={estimate.currency} format="exact" /> },
                    { label: "Delivery cost", value: <Money cents={detail.totals.estimatedInternalCostCents} currency={estimate.currency} format="exact" /> },
                    { label: "Gross margin", value: detail.grossMarginBps === null ? "–" : formatBps(detail.grossMarginBps, 1) },
                  ]}
                />
              </Panel>
            ) : null}
            <Panel title="Versions">
              <ul className="flex flex-col gap-1">
                {detail.versions.map((version) => (
                  <li key={version.id}>
                    <Link
                      href={`/estimates/${version.id}`}
                      aria-current={version.id === estimate.id ? "page" : undefined}
                      className={`transition-ui flex items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-dense hover:bg-hover ${
                        version.id === estimate.id ? "bg-selected" : ""
                      }`}
                    >
                      <span className="num font-medium text-fg">v{version.versionNumber}</span>
                      <span className="num text-fg-2">
                        <Money cents={version.totalContractValueCents} currency={estimate.currency} />
                      </span>
                      <EstimateStatusBadge status={version.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          </aside>
        </div>
      )}

      <Panel title="Timeline">
        {can(context.role, "activity.write") ? (
          <div className="mb-4 max-w-2xl">
            <NoteComposer entityType="estimate" entityId={estimate.id} />
          </div>
        ) : null}
        <MicroLabel className="sr-only">Events</MicroLabel>
        <Timeline items={timeline} currency={estimate.currency} now={now} />
      </Panel>
    </div>
  );
}
